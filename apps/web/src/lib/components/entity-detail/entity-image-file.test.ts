import { describe, expect, it, vi } from "vitest";
import {
  saveEntityImageFile,
  saveEntityImageFromInput,
} from "./entity-image-file.js";
import {
  MAX_ENTITY_IMAGE_BYTES,
  MAX_ENTITY_IMAGE_PIXELS,
} from "./entity-image-limits.js";

const { vaultMock } = vi.hoisted(() => ({
  vaultMock: { activeVaultId: "v1" as string | null },
}));
vi.mock("#lib/stores/vault.svelte.js", () => ({ vault: vaultMock }));
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { notify: vi.fn() },
}));
vi.mock("#lib/stores/map-session.svelte.js", () => ({ mapSession: {} }));
vi.mock("#lib/stores/debug.svelte.js", () => ({
  debugStore: { error: vi.fn() },
}));

const makeDeps = () => ({
  saveImageToVault: vi.fn(async () => ({ image: "img/a.png", thumbnail: "t" })),
  updateEntity: vi.fn(async () => undefined),
  notify: vi.fn(),
  readDimensions: vi.fn(
    async (): Promise<{ width: number; height: number } | undefined> => ({
      width: 1200,
      height: 800,
    }),
  ),
  getActiveVaultId: (): string | null => "v1",
});

const pngOfSize = (bytes: number) => {
  const file = new File(["x"], "a.png", { type: "image/png" });
  Object.defineProperty(file, "size", { value: bytes });
  return file;
};

describe("saveEntityImageFile", () => {
  it("refuses a file over 25 MB before opening it", async () => {
    const deps = makeDeps();
    const error = "This image is too large. The limit is 25 MB.";
    await expect(
      saveEntityImageFile("e1", pngOfSize(MAX_ENTITY_IMAGE_BYTES + 1), deps),
    ).resolves.toEqual({ ok: false, error });
    expect(deps.notify).toHaveBeenCalledExactlyOnceWith(error, "error");
    expect(deps.readDimensions).not.toHaveBeenCalled();
    expect(deps.saveImageToVault).not.toHaveBeenCalled();
  });

  it.each([
    [
      "This image has too many pixels. The limit is 52 megapixels.",
      async () => ({ width: 20_000, height: 20_000 }),
    ],
    [
      "This image could not be read. Try a different file.",
      async () => undefined,
    ],
  ])("refuses before saving: %s", async (error, readDimensions) => {
    const deps = { ...makeDeps(), readDimensions };
    await expect(
      saveEntityImageFile("e1", pngOfSize(1000), deps),
    ).resolves.toEqual({ ok: false, error });
    expect(deps.notify).toHaveBeenCalledExactlyOnceWith(error, "error");
    expect(deps.saveImageToVault).not.toHaveBeenCalled();
    expect(deps.updateEntity).not.toHaveBeenCalled();
  });

  it("accepts an image exactly at both limits", async () => {
    const deps = {
      ...makeDeps(),
      readDimensions: async () => ({
        width: 8000,
        height: MAX_ENTITY_IMAGE_PIXELS / 8000,
      }),
    };
    const result = await saveEntityImageFile(
      "e1",
      pngOfSize(MAX_ENTITY_IMAGE_BYTES),
      deps,
    );
    expect(result.ok).toBe(true);
  });

  it("saves nothing in another vault opened during the size check", async () => {
    vaultMock.activeVaultId = "v1";
    // Without an override, so that this covers the real default.
    const { getActiveVaultId: _default, ...rest } = makeDeps();
    const deps = {
      ...rest,
      readDimensions: async () => {
        vaultMock.activeVaultId = "v2";
        return { width: 10, height: 10 };
      },
    };
    const result = await saveEntityImageFile("e1", pngOfSize(1000), deps);
    expect(result.ok).toBe(false);
    expect(deps.saveImageToVault).not.toHaveBeenCalled();
    expect(deps.updateEntity).not.toHaveBeenCalled();
  });

  it("saves an image and sets it on the entity", async () => {
    const deps = makeDeps();
    const file = new File(["x"], "a.png", { type: "image/png" });
    const result = await saveEntityImageFile("e1", file, deps);
    expect(result).toEqual({ ok: true, image: "img/a.png" });
    expect(deps.saveImageToVault).toHaveBeenCalledWith(file, "e1");
    expect(deps.updateEntity).toHaveBeenCalledWith("e1", {
      image: "img/a.png",
      thumbnail: "t",
    });
  });

  it("rejects a non-image without touching the entity", async () => {
    const deps = makeDeps();
    const file = new File(["x"], "a.txt", { type: "text/plain" });
    const result = await saveEntityImageFile("e1", file, deps);
    expect(result).toEqual({
      ok: false,
      error: "Choose an image file to upload.",
    });
    expect(deps.notify).toHaveBeenCalledWith(
      "Choose an image file to upload.",
      "error",
    );
    expect(deps.updateEntity).not.toHaveBeenCalled();
  });

  it("reports a failed save", async () => {
    const deps = makeDeps();
    deps.saveImageToVault.mockRejectedValue(new Error("disk full"));
    const file = new File(["x"], "a.png", { type: "image/png" });
    const result = await saveEntityImageFile("e1", file, deps);
    expect(result).toEqual({
      ok: false,
      error: "Failed to save image. Please try again.",
    });
    expect(deps.updateEntity).not.toHaveBeenCalled();
  });

  it("does not update after the Vault changes while the image is being saved", async () => {
    let canUpdate = true;
    const deps = {
      ...makeDeps(),
      saveImageToVault: vi.fn(async () => {
        canUpdate = false;
        return { image: "img/a.png", thumbnail: "t" };
      }),
      canUpdate: () => canUpdate,
    };
    const result = await saveEntityImageFile(
      "e1",
      new File(["x"], "a.png", { type: "image/png" }),
      deps,
    );
    expect(result.ok).toBe(false);
    expect(deps.updateEntity).not.toHaveBeenCalled();
  });

  it("reports a missing entity when the update returns false", async () => {
    const deps = { ...makeDeps(), updateEntity: vi.fn(async () => false) };
    const result = await saveEntityImageFile(
      "e1",
      new File(["x"], "a.png", { type: "image/png" }),
      deps,
    );
    expect(result.ok).toBe(false);
  });
});

describe("saveEntityImageFromInput", () => {
  const fakeInput = (files: File[]) =>
    ({ files, value: "C:\\fakepath\\a" }) as unknown as HTMLInputElement;

  it("checks the chosen file and clears the input so it can be chosen again", async () => {
    const input = fakeInput([new File(["x"], "a.txt", { type: "text/plain" })]);
    await expect(saveEntityImageFromInput("e1", input)).resolves.toEqual({
      ok: false,
      error: "Choose an image file to upload.",
    });
    expect(input.value).toBe("");
  });

  it("does nothing when the picker was cancelled", async () => {
    const input = fakeInput([]);
    await expect(saveEntityImageFromInput("e1", input)).resolves.toBeNull();
    expect(input.value).toBe("");
  });
});
