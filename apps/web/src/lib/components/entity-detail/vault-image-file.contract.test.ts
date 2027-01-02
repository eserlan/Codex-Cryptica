import { AssetManager } from "@codex/vault-engine";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveUploadedImage, type ImageVault } from "./vault-image-file.js";

/** The files of each vault, as the storage adapter would keep them. */
const { files, io } = vi.hoisted(() => {
  const files = new Map<string, Blob>();
  const key = (path: string[], root: { name: string }) =>
    [root.name, ...path].join("/");
  return {
    files,
    io: {
      writeOpfsFile: async (
        path: string[],
        content: unknown,
        root: { name: string },
      ) => void files.set(key(path, root), content as Blob),
      deleteFile: async (path: string[], root: { name: string }) =>
        void files.delete(key(path, root)),
      readOpfsBlob: async () => new Blob(),
      getDirectoryHandle: async () => ({}) as FileSystemDirectoryHandle,
      isNotFoundError: () => false,
    },
  };
});
vi.mock("#lib/stores/vault/adapters.svelte.js", () => ({ assetIOAdapter: io }));
vi.mock("#lib/stores/debug.svelte.js", () => ({
  debugStore: { error: vi.fn() },
}));

const handle = (name: string) => ({ name }) as FileSystemDirectoryHandle;

/** The real storage code, on the files above. */
function setup(onWritten = () => {}) {
  let active = "first";
  const assets = new AssetManager(io, {
    convertToWebP: async (blob) => blob,
    generateThumbnail: async (blob) => blob,
  });
  const vault: ImageVault = {
    getActiveVaultHandle: async () => handle(active),
    saveImageToVault: async (file, ownerId, name, options) => {
      const { vaultHandle, ...rest } = options;
      const saved = await assets.saveImageToVault(
        vaultHandle,
        file,
        ownerId,
        name,
        rest,
      );
      onWritten();
      return saved;
    },
  };
  return { vault, open: (name: string) => (active = name) };
}

const picture = (content: string) =>
  new File([content], "dragon.png", { type: "image/png" });

describe("saving an uploaded picture with the real storage", () => {
  beforeEach(() => files.clear());

  it("keeps two pictures with the same name apart", async () => {
    const { vault } = setup();
    const one = await saveUploadedImage(
      picture("one"),
      "a",
      () => false,
      vault,
    );
    const two = await saveUploadedImage(
      picture("two"),
      "b",
      () => false,
      vault,
    );
    expect(await files.get(`first/${one!.image}`)!.text()).toBe("one");
    expect(await files.get(`first/${two!.image}`)!.text()).toBe("two");

    await two!.discard();
    expect(files.size).toBe(2);
    expect(files.has(`first/${one!.image}`)).toBe(true);
  });

  it("removes an abandoned picture from the vault it was saved in, and nothing else", async () => {
    let stale = false;
    const made = setup(() => {
      if (files.size < 4) return;
      stale = true;
      made.open("second");
    });
    const kept = await saveUploadedImage(
      picture("kept"),
      "a",
      () => stale,
      made.vault,
    );
    files.set("second/images/dragon.webp", new Blob());

    const before = [...files.keys()];
    expect(
      await saveUploadedImage(picture("dropped"), "b", () => stale, made.vault),
    ).toBeUndefined();
    expect(stale).toBe(true);
    expect([...files.keys()]).toEqual(before);
    expect(files.has(`first/${kept!.image}`)).toBe(true);
  });

  it("tries again with the next upload when a file could not be removed", async () => {
    const made = setup();
    const locked = vi
      .spyOn(io, "deleteFile")
      .mockRejectedValueOnce(new Error("locked"));
    const dropped = await saveUploadedImage(
      picture("dropped"),
      "a",
      () => false,
      made.vault,
    );
    await dropped!.discard();
    // The thumbnail was locked. The picture itself is gone.
    expect(files.size).toBe(1);

    // Also when another vault is open by then.
    made.open("second");
    const kept = await saveUploadedImage(
      picture("kept"),
      "b",
      () => false,
      made.vault,
    );
    await vi.waitFor(() =>
      expect([...files.keys()].every((key) => key.startsWith("second/"))).toBe(
        true,
      ),
    );
    expect(files.size).toBe(2);
    expect(files.has(`second/${kept!.image}`)).toBe(true);
    locked.mockRestore();
  });

  it("gives up on a file after three attempts", async () => {
    const { vault } = setup();
    const locked = vi
      .spyOn(io, "deleteFile")
      .mockRejectedValue(new Error("locked"));
    const upload = () =>
      saveUploadedImage(picture("x"), "a", () => false, vault);
    const settled = () => new Promise((resolve) => setTimeout(resolve));
    await (await upload())!.discard();
    for (let i = 0; i < 4; i++) {
      await upload();
      await settled();
    }
    // Three for the picture and three for its thumbnail.
    expect(locked).toHaveBeenCalledTimes(6);
    locked.mockRestore();
  });

  it("writes nothing when it is already unwanted", async () => {
    const { vault } = setup();
    expect(
      await saveUploadedImage(picture("x"), "a", () => true, vault),
    ).toBeUndefined();
    expect(files.size).toBe(0);
  });
});
