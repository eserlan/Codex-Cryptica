import { describe, expect, it, vi } from "vitest";
import {
  handleGetAsset,
  handleGetBundle,
  handleGetManifest,
} from "../publish-read";

const request = new Request("https://proxy.local", {
  headers: { Origin: "https://reader.example" },
});

describe("published content reads", () => {
  it("serves a bundle with the short cache and CORS headers", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ body: '{"entities":[]}' });
    const response = await handleGetBundle(
      request,
      { BUCKET: { get } },
      "world",
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://reader.example",
    );
    expect(await response.json()).toEqual({ entities: [] });
    expect(get).toHaveBeenLastCalledWith("published/world/bundle.json");
  });

  it.each([
    [
      {},
      {
        vaultTitle: "Untitled World",
        publishedAt: "",
        entityCount: 0,
        relationshipCount: 0,
        assetCount: 0,
      },
    ],
    [
      {
        customMetadata: {
          vaultTitle: "World",
          publishedAt: "today",
          entityCount: "2",
          relationshipCount: "3",
          assetCount: "4",
          writeToken: "private",
        },
      },
      {
        vaultTitle: "World",
        publishedAt: "today",
        entityCount: 2,
        relationshipCount: 3,
        assetCount: 4,
      },
    ],
  ])(
    "projects manifest metadata without exposing the write token",
    async (object, expected) => {
      const bucket = {
        get: vi.fn().mockResolvedValue(null),
        head: vi.fn().mockResolvedValue(object),
      };
      const response = await handleGetManifest(
        request,
        { BUCKET: bucket },
        "world",
      );
      expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
      expect(await response.json()).toEqual({
        publishId: "world",
        ...expected,
      });
    },
  );

  it("serves legacy underscored assets with immutable image headers", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        body: "image",
        customMetadata: { mimeType: "image/png" },
      });
    const response = await handleGetAsset(
      request,
      { BUCKET: { get } },
      "world",
      "image.png",
    );
    expect(get).toHaveBeenLastCalledWith("published/world/assets/image_png");
    expect(response.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Content-Disposition")).toBe(
      'inline; filename="image.png"',
    );
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await response.text()).toBe("image");
  });

  it("prefers HTTP metadata over the legacy asset type", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        body: "image",
        httpMetadata: { contentType: "text/html" },
        customMetadata: { mimeType: "image/png" },
      });
    const response = await handleGetAsset(
      request,
      { BUCKET: { get } },
      "world",
      "image",
    );
    expect(response.status).toBe(415);
    expect(await response.text()).toBe("Unsupported asset type");
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("does not attempt the legacy name when the exact asset exists", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        body: "image",
        httpMetadata: { contentType: "image/webp" },
      });
    expect(
      (
        await handleGetAsset(
          request,
          { BUCKET: { get } },
          "world",
          "image.webp",
        )
      ).status,
    ).toBe(200);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it.each([
    [handleGetBundle, "Snapshot not found"],
    [handleGetManifest, "Snapshot not found"],
    [handleGetAsset, "Asset not found"],
  ])(
    "preserves missing resource and bucket responses",
    async (handler, message) => {
      const bucket = {
        get: vi.fn().mockResolvedValue(null),
        head: vi.fn().mockResolvedValue(null),
      };
      const response = await handler(
        request,
        { BUCKET: bucket },
        "world",
        "image",
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: { message } });
      expect((await handler(request, {}, "world", "image")).status).toBe(500);
    },
  );

  it.each([handleGetBundle, handleGetManifest, handleGetAsset])(
    "checks suspension before reading content",
    async (handler) => {
      const get = vi.fn().mockResolvedValue({
        text: async () =>
          JSON.stringify({
            schemaVersion: 1,
            publishId: "world",
            mode: "disable",
            createdAt: "2026-06-22T22:00:00Z",
          }),
      });
      const head = vi.fn();
      const response = await handler(
        request,
        { BUCKET: { get, head } },
        "world",
        "image",
      );
      expect(response.status).toBe(451);
      expect(head).not.toHaveBeenCalled();
      expect(get).toHaveBeenCalledOnce();
    },
  );
});
