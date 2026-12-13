/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import {
  applyEntityImageSource,
  canAcceptImageDrag,
  dataUrlToFile,
  imageUrlFromHtml,
  isEditableTarget,
  looksLikeImageUrl,
  NO_IMAGE_FOUND,
  readDroppedImage,
  readPastedImage,
  type ApplyEntityImageDeps,
} from "./entity-image-intake";

function fakeTransfer(
  data: Record<string, string> = {},
  files: File[] = [],
): DataTransfer {
  return {
    files,
    items: files.map((file) => ({
      kind: "file",
      type: file.type,
      getAsFile: () => file,
    })),
    types: [...Object.keys(data), ...(files.length ? ["Files"] : [])],
    getData: (type: string) => data[type] ?? "",
  } as unknown as DataTransfer;
}

const png = () => new File(["x"], "portrait.png", { type: "image/png" });

function deps(overrides: Partial<ApplyEntityImageDeps> = {}) {
  return {
    saveFile: vi.fn(async () => ({
      ok: true as const,
      image: "images/a.webp",
    })),
    linkUrl: vi.fn(async () => true),
    getInternalImage: vi.fn(() => undefined),
    notify: vi.fn(),
    ...overrides,
  } satisfies ApplyEntityImageDeps;
}

describe("canAcceptImageDrag", () => {
  it("accepts files, web links and Oracle images", () => {
    expect(canAcceptImageDrag(["Files"])).toBe(true);
    expect(canAcceptImageDrag(["text/uri-list", "text/html"])).toBe(true);
    expect(canAcceptImageDrag(["application/codex-image-id"])).toBe(true);
  });

  it("leaves entity and tile drags and plain text to their own handlers", () => {
    expect(
      canAcceptImageDrag(["application/x-codex-entity-id", "text/uri-list"]),
    ).toBe(false);
    expect(canAcceptImageDrag(["application/codex-entity"])).toBe(false);
    expect(canAcceptImageDrag(["text/plain", "text/html"])).toBe(false);
    expect(canAcceptImageDrag(undefined)).toBe(false);
  });
});

describe("readDroppedImage", () => {
  it("prefers a dropped file", () => {
    const file = png();
    expect(readDroppedImage(fakeTransfer({}, [file]))).toEqual({
      kind: "file",
      file,
    });
  });

  it("reads an Oracle image id", () => {
    expect(
      readDroppedImage(fakeTransfer({ "application/codex-image-id": "m1" })),
    ).toEqual({ kind: "internal", id: "m1" });
  });

  it("takes the image source over the link around it, as browsers send both", () => {
    const source = readDroppedImage(
      fakeTransfer({
        "text/uri-list": "https://example.com/gallery/page",
        "text/html":
          '<a href="https://example.com/gallery/page"><img src="https://cdn.example.com/dragon.jpg"></a>',
      }),
    );
    expect(source).toEqual({
      kind: "url",
      url: "https://cdn.example.com/dragon.jpg",
    });
  });

  it("uses a link only when it names an image", () => {
    expect(
      readDroppedImage(
        fakeTransfer({
          "text/uri-list": "# comment\r\nhttps://x.test/a/castle.webp?w=800",
        }),
      ),
    ).toEqual({ kind: "url", url: "https://x.test/a/castle.webp?w=800" });
    expect(
      readDroppedImage(
        fakeTransfer({ "text/uri-list": "https://x.test/wiki" }),
      ),
    ).toBeNull();
  });

  it("returns nothing for an empty drop", () => {
    expect(readDroppedImage(null)).toBeNull();
    expect(readDroppedImage(fakeTransfer())).toBeNull();
  });
});

describe("readPastedImage", () => {
  it("reads copied image bytes", () => {
    const file = png();
    expect(readPastedImage(fakeTransfer({}, [file]))).toEqual({
      kind: "file",
      file,
    });
  });

  it("reads an image copied with its page markup", () => {
    expect(
      readPastedImage(
        fakeTransfer({ "text/html": '<img src="https://x.test/a.png">' }),
      ),
    ).toEqual({ kind: "url", url: "https://x.test/a.png" });
  });

  it("reads a copied image address", () => {
    expect(
      readPastedImage(
        fakeTransfer({ "text/plain": " https://x.test/a.jpeg " }),
      ),
    ).toEqual({ kind: "url", url: "https://x.test/a.jpeg" });
  });

  it("ignores ordinary text and page links so they paste normally", () => {
    expect(
      readPastedImage(fakeTransfer({ "text/plain": "A dark forest" })),
    ).toBeNull();
    expect(
      readPastedImage(fakeTransfer({ "text/plain": "https://x.test/page" })),
    ).toBeNull();
    expect(
      readPastedImage(
        fakeTransfer({ "text/plain": "see https://x.test/a.png here" }),
      ),
    ).toBeNull();
    expect(
      readPastedImage(fakeTransfer({}, [new File(["x"], "a.txt")])),
    ).toBeNull();
  });
});

describe("helpers", () => {
  it("finds only web or data image sources in markup", () => {
    expect(imageUrlFromHtml('<img src="javascript:alert(1)">')).toBeNull();
    expect(imageUrlFromHtml('<img src="/relative.png">')).toBeNull();
    expect(imageUrlFromHtml("<p>no image</p>")).toBeNull();
    expect(imageUrlFromHtml("")).toBeNull();
  });

  it("recognises image addresses", () => {
    expect(looksLikeImageUrl("https://x.test/a.SVG")).toBe(true);
    expect(looksLikeImageUrl("data:image/png;base64,AAAA")).toBe(true);
    expect(looksLikeImageUrl("ftp://x.test/a.png")).toBe(false);
    expect(looksLikeImageUrl("https://x.test/png")).toBe(false);
  });

  it("decodes base64 and plain data URLs", () => {
    const file = dataUrlToFile("data:image/png;base64,aGk=");
    expect(file?.type).toBe("image/png");
    expect(file?.name).toBe("pasted-image.png");
    expect(file?.size).toBe(2);
    expect(dataUrlToFile("data:image/svg+xml,%3Csvg%2F%3E")?.name).toBe(
      "pasted-image.svg",
    );
    expect(dataUrlToFile("data:text/plain,hi")).toBeNull();
    expect(dataUrlToFile("data:image/png;base64,***")).toBeNull();
  });

  it("treats inputs and editable text as places to type", () => {
    const area = document.createElement("textarea");
    const div = document.createElement("div");
    expect(isEditableTarget(area)).toBe(true);
    expect(isEditableTarget(div)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});

describe("applyEntityImageSource", () => {
  it("saves a file and returns its vault path", async () => {
    const d = deps();
    const file = png();
    await expect(
      applyEntityImageSource("e1", { kind: "file", file }, d),
    ).resolves.toBe("images/a.webp");
    expect(d.saveFile).toHaveBeenCalledWith("e1", file);
  });

  it("returns nothing when the file cannot be saved", async () => {
    const d = deps({
      saveFile: vi.fn(async () => ({ ok: false as const, error: "nope" })),
    });
    await expect(
      applyEntityImageSource("e1", { kind: "file", file: png() }, d),
    ).resolves.toBeNull();
  });

  it("links a web image so the vault can copy it in", async () => {
    const d = deps();
    await expect(
      applyEntityImageSource(
        "e1",
        { kind: "url", url: "https://x.test/a.png" },
        d,
      ),
    ).resolves.toBe("https://x.test/a.png");
    expect(d.linkUrl).toHaveBeenCalledWith("e1", "https://x.test/a.png");
    expect(d.saveFile).not.toHaveBeenCalled();
  });

  it("reports a link that cannot be saved", async () => {
    for (const linkUrl of [
      vi.fn(async () => false),
      vi.fn(async () => {
        throw new Error("closed");
      }),
    ]) {
      const d = deps({ linkUrl });
      await expect(
        applyEntityImageSource(
          "e1",
          { kind: "url", url: "https://x.test/a.png" },
          d,
        ),
      ).resolves.toBeNull();
      expect(d.notify).toHaveBeenCalledWith(
        "Failed to save image. Please try again.",
        "error",
      );
    }
  });

  it("stores a data image as a file rather than a link", async () => {
    const d = deps();
    await applyEntityImageSource(
      "e1",
      { kind: "url", url: "data:image/gif;base64,aGk=" },
      d,
    );
    expect(d.linkUrl).not.toHaveBeenCalled();
    const [, file] = vi.mocked(d.saveFile).mock.calls[0] as unknown as [
      string,
      File,
    ];
    expect(file.type).toBe("image/gif");
  });

  it("reports an unreadable data image", async () => {
    const d = deps();
    await expect(
      applyEntityImageSource(
        "e1",
        { kind: "url", url: "data:image/png;base64,***" },
        d,
      ),
    ).resolves.toBeNull();
    expect(d.notify).toHaveBeenCalledWith(NO_IMAGE_FOUND, "error");
  });

  it("saves an Oracle image and reports one that is gone", async () => {
    const blob = new Blob(["x"], { type: "image/webp" });
    const d = deps({ getInternalImage: vi.fn(() => blob) });
    await applyEntityImageSource("e1", { kind: "internal", id: "m1" }, d);
    const [, file] = vi.mocked(d.saveFile).mock.calls[0] as unknown as [
      string,
      File,
    ];
    expect(file.type).toBe("image/webp");

    const missing = deps();
    await expect(
      applyEntityImageSource("e1", { kind: "internal", id: "gone" }, missing),
    ).resolves.toBeNull();
    expect(missing.notify).toHaveBeenCalledWith(
      "That image is no longer available.",
      "error",
    );
    expect(missing.saveFile).not.toHaveBeenCalled();
  });
});
