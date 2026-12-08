import { describe, expect, it, vi } from "vitest";
import { PUBLISH_LIMITS } from "../../../../../packages/schema/src/publishing";
import { handleDeleteAsset, handleUploadAsset } from "../publish-assets";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function request(
  type = "image/png",
  body: Uint8Array<ArrayBuffer> = png,
  token = "secret",
) {
  return new Request("https://proxy.local", {
    method: "POST",
    body,
    headers: {
      "Content-Type": type,
      Authorization: token ? `Bearer ${token}` : "",
      Origin: "https://reader.example",
    },
  });
}
function bucket() {
  return {
    head: vi
      .fn()
      .mockResolvedValue({ customMetadata: { writeToken: "secret" } }),
    list: vi.fn().mockResolvedValue({ objects: [], truncated: false }),
    put: vi.fn(),
    delete: vi.fn(),
  };
}

describe("published asset mutations", () => {
  it("uploads a matching image and preserves its storage metadata", async () => {
    const storage = bucket();
    const response = await handleUploadAsset(
      request("IMAGE/PNG;charset=binary"),
      { BUCKET: storage },
      "world",
      "image.png",
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://reader.example",
    );
    expect(storage.put).toHaveBeenCalledWith(
      "published/world/assets/image.png",
      png.buffer,
      {
        contentType: "image/png",
        customMetadata: { mimeType: "image/png", filename: "image.png" },
      },
    );
  });

  it.each([
    ["../image", "image/png", png, 400, "Invalid asset identifier"],
    ["image", "image/svg+xml", png, 415, "Unsupported asset type"],
    ["image", "", png, 415, "Unsupported asset type"],
    [
      "image",
      "image/jpeg",
      png,
      415,
      "Asset content does not match its declared type",
    ],
    [
      "image",
      "image/png",
      new Uint8Array(),
      415,
      "Asset content does not match its declared type",
    ],
  ])(
    "rejects invalid upload input",
    async (id, type, body, status, message) => {
      const storage = bucket();
      const req = request(type, body);
      const response = await handleUploadAsset(
        req,
        { BUCKET: storage },
        "world",
        id,
      );
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: { message } });
      expect(storage.put).not.toHaveBeenCalled();
      expect(storage.list).not.toHaveBeenCalled();
      if (status === 400 || message === "Unsupported asset type")
        expect(req.bodyUsed).toBe(false);
    },
  );

  it("authorizes before validating or reading an upload", async () => {
    const storage = bucket();
    const req = request("image/svg+xml", png, "wrong");
    const response = await handleUploadAsset(
      req,
      { BUCKET: storage },
      "world",
      "../image",
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { message: "Unauthorized asset upload" },
    });
    expect(req.bodyUsed).toBe(false);
  });

  it("accepts the maximum asset size and rejects a byte more", async () => {
    for (const extra of [0, 1]) {
      const storage = bucket();
      const bytes = new Uint8Array(PUBLISH_LIMITS.maxAssetBytes + extra);
      bytes.set(png);
      const response = await handleUploadAsset(
        request("image/png", bytes),
        { BUCKET: storage },
        "world",
        "image",
      );
      expect(response.status).toBe(extra ? 413 : 200);
      if (extra) {
        expect(await response.json()).toEqual({
          error: {
            message: "Payload too large. Maximum size for an asset is 5MB.",
          },
        });
        expect(storage.put).not.toHaveBeenCalled();
      }
    }
  });

  it("refuses an upload that exceeds the snapshot quota", async () => {
    const storage = bucket();
    storage.head
      .mockResolvedValueOnce({ customMetadata: { writeToken: "secret" } })
      .mockResolvedValueOnce(null);
    storage.list.mockResolvedValue({
      objects: [{ size: PUBLISH_LIMITS.maxSnapshotAssetBytes }],
      truncated: false,
    });
    const response = await handleUploadAsset(
      request(),
      { BUCKET: storage },
      "world",
      "image",
    );
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({
      error: { message: "Snapshot asset quota exceeded" },
    });
    expect(storage.put).not.toHaveBeenCalled();
  });

  it.each([handleUploadAsset, handleDeleteAsset])(
    "refuses missing tokens and snapshots before mutating assets",
    async (handler) => {
      const storage = bucket();
      let response = await handler(
        request("image/png", png, ""),
        { BUCKET: storage },
        "world",
        "image",
      );
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: { message: "Unauthorized: Missing token" },
      });
      expect(storage.head).not.toHaveBeenCalled();
      storage.head.mockResolvedValue(null);
      response = await handler(
        request(),
        { BUCKET: storage },
        "world",
        "image",
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: { message: "Bundle snapshot not found" },
      });
      expect(storage.delete).not.toHaveBeenCalled();
      expect(storage.put).not.toHaveBeenCalled();
    },
  );

  it("deletes only the requested asset and keeps deletion idempotent", async () => {
    const storage = bucket();
    const response = await handleDeleteAsset(
      request(),
      { BUCKET: storage },
      "world",
      "missing.png",
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(storage.delete).toHaveBeenCalledExactlyOnceWith(
      "published/world/assets/missing.png",
    );
    expect(storage.list).not.toHaveBeenCalled();
  });

  it("preserves the asset deletion authorization error", async () => {
    const storage = bucket();
    const response = await handleDeleteAsset(
      request("image/png", png, "wrong"),
      { BUCKET: storage },
      "world",
      "image",
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { message: "Unauthorized asset deletion" },
    });
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it.each([
    [handleUploadAsset, "put", "Failed to upload asset"],
    [handleDeleteAsset, "delete", "Failed to delete asset"],
  ] as const)(
    "preserves storage error messages and fallbacks",
    async (handler, operation, fallback) => {
      for (const [error, message] of [
        [new Error("storage failed"), "storage failed"],
        [{}, fallback],
      ]) {
        const storage = bucket();
        storage[operation].mockRejectedValue(error);
        const response = await handler(
          request(),
          { BUCKET: storage },
          "world",
          "image",
        );
        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ error: { message } });
      }
    },
  );

  it.each([handleUploadAsset, handleDeleteAsset])(
    "keeps the plain response for a missing bucket",
    async (handler) => {
      const response = await handler(request(), {}, "world", "image");
      expect(response.status).toBe(500);
      expect(await response.text()).toBe("Internal Server Error");
    },
  );
});
