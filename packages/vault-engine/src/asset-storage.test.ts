import { describe, expect, it, vi } from "vitest";
import { AssetStorage } from "./asset-storage";
import type { IAssetIOAdapter, IImageProcessor } from "./asset-types";

function setup() {
  const root = { name: "vault" } as FileSystemDirectoryHandle;
  const io: IAssetIOAdapter = {
    readOpfsBlob: vi.fn().mockRejectedValue(new Error("missing")),
    writeOpfsFile: vi.fn().mockResolvedValue(undefined),
    getDirectoryHandle: vi.fn(),
    isNotFoundError: vi.fn(),
  };
  const processor: IImageProcessor = {
    convertToWebP: vi.fn().mockResolvedValue(new Blob(["webp"])),
    generateThumbnail: vi.fn().mockResolvedValue(new Blob(["thumb"])),
  };
  const fetcher = vi.fn<typeof fetch>();
  return {
    root,
    io,
    processor,
    fetcher,
    storage: new AssetStorage(io, processor, fetcher, { now: () => 42 }),
  };
}

describe("AssetStorage", () => {
  it("saves converted artwork and a thumbnail with the injected clock", async () => {
    const { root, io, processor, storage } = setup();
    const blob = new Blob(["original"]);
    expect(await storage.saveImageToVault(root, blob, "entity")).toEqual({
      image: "images/img_entity_42.webp",
      thumbnail: "images/img_entity_42_thumb.webp",
    });
    expect(processor.generateThumbnail).toHaveBeenCalledWith(blob, 200);
    expect(io.writeOpfsFile).toHaveBeenCalledTimes(2);
    await expect(
      storage.saveImageToVault(undefined, blob, "entity"),
    ).rejects.toThrow("Vault not open");
  });

  it("reads fallback storage after primary storage fails and normalises paths", async () => {
    const { root, io, storage } = setup();
    const fallback = { name: "fallback" } as FileSystemDirectoryHandle;
    const blob = new Blob(["fallback"]);
    vi.mocked(io.readOpfsBlob)
      .mockRejectedValueOnce(new Error("missing"))
      .mockResolvedValueOnce(blob);
    expect(await storage.readLocal("./images/./art.png", root, fallback)).toBe(
      blob,
    );
    expect(io.readOpfsBlob).toHaveBeenLastCalledWith(
      ["images", "art.png"],
      fallback,
    );
    vi.mocked(io.readOpfsBlob).mockRejectedValue(new Error("missing"));
    await expect(storage.readLocal("art.png", root)).rejects.toThrow("missing");
  });

  it("persists a missing relative source and skips existing or remote assets", async () => {
    const { root, io, storage } = setup();
    const blob = new Blob(["guest"]);
    const resolve = vi.fn().mockResolvedValue("images/guest.png");
    const fileFetcher = vi.fn().mockResolvedValue(blob);
    await storage.ensureAssetPersisted(
      "./images/guest.png",
      root,
      resolve,
      fileFetcher,
    );
    expect(io.writeOpfsFile).toHaveBeenCalledWith(
      ["images", "guest.png"],
      blob,
      root,
      "vault",
    );
    vi.mocked(io.readOpfsBlob).mockResolvedValue(blob);
    resolve.mockClear();
    await storage.ensureAssetPersisted("images/guest.png", root, resolve);
    await storage.ensureAssetPersisted(
      "https://example.com/a.png",
      root,
      resolve,
    );
    expect(resolve).not.toHaveBeenCalled();
  });

  it("does not write when a blob or relative source cannot be fetched", async () => {
    const { root, io, storage, fetcher } = setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      fetcher.mockRejectedValue(new Error("offline"));
      await storage.ensureAssetPersisted(
        "art.png",
        root,
        async () => "blob:broken",
      );
      await storage.ensureAssetPersisted(
        "art.png",
        root,
        async () => "art.png",
        async () => {
          throw new Error("offline");
        },
      );
      expect(io.writeOpfsFile).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
    }
  });

  it("avoids filename collisions with uniqueSuffix and optionally returns digest/dimension metadata", async () => {
    const { root, io, processor, storage } = setup();
    processor.getImageDimensions = vi
      .fn()
      .mockResolvedValue({ width: 1600, height: 1000 });
    const blob = new Blob(["floorplan-bytes"], { type: "image/png" });

    const first = await storage.saveImageToVault(
      root,
      blob,
      "tavern",
      "floorplan.png",
      { uniqueSuffix: "img_1" },
    );
    const second = await storage.saveImageToVault(
      root,
      blob,
      "tavern",
      "floorplan.png",
      { uniqueSuffix: "img_2", includeMetadata: true, quality: 0.92 },
    );

    expect(first).toEqual({
      image: "images/floorplan_img_1.webp",
      thumbnail: "images/floorplan_img_1_thumb.webp",
    });
    expect(first.image).not.toBe(second.image);
    expect(second.image).toBe("images/floorplan_img_2.webp");
    expect(second.thumbnail).toBe("images/floorplan_img_2_thumb.webp");
    expect(second.mimeType).toBe("image/webp");
    expect(second.width).toBe(1600);
    expect(second.height).toBe(1000);
    expect(second.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(processor.convertToWebP).toHaveBeenLastCalledWith(blob, 0.92);
    expect(io.writeOpfsFile).toHaveBeenCalledTimes(4);
  });

  it("cleans up the written main image if thumbnail generation or write fails", async () => {
    const deleteFile = vi.fn().mockResolvedValue(undefined);
    const thumbGen = setup();
    thumbGen.io.deleteFile = deleteFile;
    vi.mocked(thumbGen.processor.generateThumbnail).mockRejectedValueOnce(
      new Error("thumbnail decode failed"),
    );

    await expect(
      thumbGen.storage.saveImageToVault(
        thumbGen.root,
        new Blob(["orig"]),
        "tavern",
        "map.png",
        { uniqueSuffix: "img_fail_gen" },
      ),
    ).rejects.toThrow("thumbnail decode failed");
    expect(deleteFile).toHaveBeenCalledTimes(1);
    expect(deleteFile).toHaveBeenCalledWith(
      ["images", "map_img_fail_gen.webp"],
      thumbGen.root,
      "vault",
    );

    deleteFile.mockClear();
    const thumbWrite = setup();
    thumbWrite.io.deleteFile = deleteFile;
    vi.mocked(thumbWrite.io.writeOpfsFile)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("quota exceeded"));

    await expect(
      thumbWrite.storage.saveImageToVault(
        thumbWrite.root,
        new Blob(["orig"]),
        "tavern",
        "map.png",
        { uniqueSuffix: "img_fail_write" },
      ),
    ).rejects.toThrow("quota exceeded");
    expect(deleteFile).toHaveBeenCalledTimes(1);
    expect(deleteFile).toHaveBeenCalledWith(
      ["images", "map_img_fail_write.webp"],
      thumbWrite.root,
      "vault",
    );
  });

  it("cleans up both written files if post-write metadata computation fails", async () => {
    const deleteFile = vi.fn().mockRejectedValue(new Error("cleanup failed"));
    const { root, io, processor, storage } = setup();
    io.deleteFile = deleteFile;
    processor.getImageDimensions = vi
      .fn()
      .mockRejectedValueOnce(new Error("dimension read failed"));

    await expect(
      storage.saveImageToVault(root, new Blob(["orig"]), "tavern", "map.png", {
        uniqueSuffix: "img_fail_meta",
        includeMetadata: true,
      }),
    ).rejects.toThrow("dimension read failed");
    expect(deleteFile).toHaveBeenCalledTimes(2);
    expect(deleteFile).toHaveBeenNthCalledWith(
      1,
      ["images", "map_img_fail_meta_thumb.webp"],
      root,
      "vault",
    );
    expect(deleteFile).toHaveBeenNthCalledWith(
      2,
      ["images", "map_img_fail_meta.webp"],
      root,
      "vault",
    );
  });
});
