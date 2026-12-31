// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_IMAGE_PREVIEW_EDGE_PX,
  MAX_IMAGE_PREVIEW_RAW_BYTES,
  MAX_OUTBOUND_EXPORT_RAW_BYTES,
} from "schema";
import type { ValidatedImageMeta } from "chat-bridge-engine";
import {
  createVaultOutboundImageReader,
  encodeOutboundPreviewImage,
  resolveVaultLocalImageSegments,
} from "./chat-bridge-outbound-images";

function makePngBytes(width = 1600, height = 1000, extra = 32): Uint8Array {
  const buf = new Uint8Array(24 + extra);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(8, 13, false);
  buf.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

describe("resolveVaultLocalImageSegments", () => {
  it("accepts clean vault-local relative paths and rejects external URLs, traversal, and control chars", () => {
    expect(resolveVaultLocalImageSegments("images/tavern.webp")).toEqual([
      "images",
      "tavern.webp",
    ]);
    expect(resolveVaultLocalImageSegments("./images/sub/floor_1.png")).toEqual([
      "images",
      "sub",
      "floor_1.png",
    ]);

    for (const bad of [
      "",
      "   ",
      "https://example.com/img.png",
      "http://127.0.0.1/img.png",
      "data:image/png;base64,AAAA",
      "blob:https://codexcryptica.com/abc",
      "file:///etc/passwd",
      "/images/absolute.png",
      "images/../secret.md",
      "images//double.png",
      "images/./dot.png",
      "images\\back.png",
      "images/bad\0name.png",
      "images/bad\nname.png",
      ".codex/internal.png",
      null,
      undefined,
    ]) {
      expect(resolveVaultLocalImageSegments(bad)).toBeNull();
    }
  });
});

describe("createVaultOutboundImageReader", () => {
  const validPng = makePngBytes();

  function setupReader(options?: {
    entity?: Record<string, unknown> | null;
    blob?: Blob;
    readError?: Error;
    defaultVisibility?: "visible" | "hidden";
    activeVaultId?: string | null;
    isGuest?: boolean;
    aiDisabled?: boolean;
  }) {
    const readBlob = vi.fn(async () => {
      if (options?.readError) throw options.readError;
      return options?.blob ?? new Blob([new Uint8Array(validPng)]);
    });
    const entity =
      options && "entity" in options
        ? options.entity
        : {
            id: "tavern",
            title: "The Crooked Copper",
            type: "location",
            image: "images/tavern.png",
            images: [
              {
                id: "img_pub",
                image: "images/tavern.png",
                role: "exterior",
                visibility: "visible",
                createdAt: 1,
                updatedAt: 2,
              },
              {
                id: "img_hidden",
                image: "images/cellar.png",
                role: "floorplan",
                visibility: "hidden",
                createdAt: 1,
                updatedAt: 2,
              },
              {
                id: "img_private",
                image: "images/artwork_secret123.png",
                role: "portrait",
                visibility: "visible",
                createdAt: 1,
                updatedAt: 2,
              },
              {
                id: "img_ext",
                image: "https://evil.example/pic.png",
                role: "other",
                visibility: "visible",
                createdAt: 1,
                updatedAt: 2,
              },
              {
                id: "img_trav",
                image: "images/../secrets/vault.png",
                role: "other",
                visibility: "visible",
                createdAt: 1,
                updatedAt: 2,
              },
            ],
          };

    const reader = createVaultOutboundImageReader({
      vault: {
        activeVaultId:
          options && "activeVaultId" in options
            ? options.activeVaultId!
            : "vault-a",
        defaultVisibility: options?.defaultVisibility ?? "visible",
        isGuest: options?.isGuest ?? false,
        isInitialized: true,
        readFullEntity: vi.fn(async () => entity as never),
        getActiveVaultHandle: vi.fn(
          async () => ({ name: "vault-a" }) as FileSystemDirectoryHandle,
        ),
      },
      isAiDisabled: () => options?.aiDisabled ?? false,
      readBlob,
    });
    return { reader, readBlob };
  }

  it("reads a vault-local OPFS image and preserves hiddenFromPlayers for hidden entities, hidden attachments, and private snapshot paths", async () => {
    const { reader, readBlob } = setupReader();
    const visibleRes = await reader("tavern", "img_pub");
    expect(visibleRes.ok).toBe(true);
    if (visibleRes.ok) {
      expect(visibleRes.asset.mimeType).toBe("image/png");
      expect(visibleRes.asset.width).toBe(1600);
      expect(visibleRes.asset.height).toBe(1000);
      expect(visibleRes.asset.fileName).toBe("tavern.png");
      expect(visibleRes.asset.hiddenFromPlayers).toBeUndefined();
      expect(visibleRes.asset.sourceSha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(readBlob).toHaveBeenCalledWith(
      ["images", "tavern.png"],
      expect.objectContaining({ name: "vault-a" }),
    );

    const hiddenAttachRes = await reader("tavern", "img_hidden");
    expect(hiddenAttachRes.ok).toBe(true);
    if (hiddenAttachRes.ok) {
      expect(hiddenAttachRes.asset.hiddenFromPlayers).toBe(true);
    }

    const privateSnapRes = await reader("tavern", "img_private");
    expect(privateSnapRes.ok).toBe(true);
    if (privateSnapRes.ok) {
      expect(privateSnapRes.asset.hiddenFromPlayers).toBe(true);
    }

    const secretVault = setupReader({ defaultVisibility: "hidden" });
    const secretEntityRes = await secretVault.reader("tavern", "img_pub");
    expect(secretEntityRes.ok).toBe(true);
    if (secretEntityRes.ok) {
      expect(secretEntityRes.asset.hiddenFromPlayers).toBe(true);
    }
  });

  it("rejects external URLs, traversal paths, SVG payloads, missing entries, and > 10 MiB blobs without reading disallowed files", async () => {
    const { reader, readBlob } = setupReader();

    const extRes = await reader("tavern", "img_ext");
    expect(extRes).toMatchObject({
      ok: false,
      errorCode: "invalid_image_source",
    });

    const travRes = await reader("tavern", "img_trav");
    expect(travRes).toMatchObject({
      ok: false,
      errorCode: "invalid_image_source",
    });
    expect(readBlob).not.toHaveBeenCalled();

    const missingAttachment = await reader("tavern", "img_missing");
    expect(missingAttachment).toMatchObject({
      ok: false,
      errorCode: "not_found",
    });

    const svgReader = setupReader({
      blob: new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], {
        type: "image/svg+xml",
      }),
    });
    expect(await svgReader.reader("tavern", "img_pub")).toMatchObject({
      ok: false,
      errorCode: "unsupported_mime",
    });

    const notFoundErr = Object.assign(new Error("Missing"), {
      name: "NotFoundError",
    });
    const missingBlobReader = setupReader({ readError: notFoundErr });
    expect(await missingBlobReader.reader("tavern", "img_pub")).toMatchObject({
      ok: false,
      errorCode: "not_found",
    });

    const oversizedBlob = {
      size: MAX_OUTBOUND_EXPORT_RAW_BYTES + 1,
      arrayBuffer: vi.fn(async () => new ArrayBuffer(0)),
    } as unknown as Blob;
    const oversizedReader = setupReader({ blob: oversizedBlob });
    expect(await oversizedReader.reader("tavern", "img_pub")).toMatchObject({
      ok: false,
      errorCode: "too_large",
    });
    expect(oversizedBlob.arrayBuffer).not.toHaveBeenCalled();

    const aiOff = setupReader({ aiDisabled: true });
    expect(await aiOff.reader("tavern", "img_pub")).toMatchObject({
      ok: false,
      errorCode: "unavailable",
    });
  });
});

describe("encodeOutboundPreviewImage", () => {
  const sourceMeta: ValidatedImageMeta = {
    mimeType: "image/png",
    bytes: 128,
    width: 1600,
    height: 1000,
    sourceSha256: "a".repeat(64),
  };

  let drawnSizes: Array<{ width: number; height: number }>;
  let encodeCalls: Array<{
    width: number;
    height: number;
    type: string;
    quality: number;
  }>;

  beforeEach(() => {
    vi.restoreAllMocks();
    drawnSizes = [];
    encodeCalls = [];

    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:mock-preview"),
      revokeObjectURL: vi.fn(),
    });

    vi.stubGlobal(
      "Image",
      class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        naturalWidth = 1600;
        naturalHeight = 1000;
        width = 1600;
        height = 1000;
        set src(_value: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubCanvas(
    encodeFn: (opts: {
      width: number;
      height: number;
      type: string;
      quality: number;
    }) => Blob | null,
  ) {
    const ctx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
    };
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        width: number;
        height: number;
        constructor(width: number, height: number) {
          this.width = width;
          this.height = height;
        }
        getContext() {
          return ctx;
        }
        async convertToBlob(opts: { type: string; quality: number }) {
          if (
            drawnSizes.length === 0 ||
            drawnSizes[drawnSizes.length - 1].width !== this.width ||
            drawnSizes[drawnSizes.length - 1].height !== this.height
          ) {
            drawnSizes.push({ width: this.width, height: this.height });
          }
          encodeCalls.push({
            width: this.width,
            height: this.height,
            type: opts.type,
            quality: opts.quality,
          });
          return encodeFn({
            width: this.width,
            height: this.height,
            type: opts.type,
            quality: opts.quality,
          });
        }
      },
    );
  }

  it("resizes to <= 512 px and steps down quality/edge until <= 32 KiB", async () => {
    stubCanvas(({ width, type, quality }) => {
      if (type !== "image/jpeg") return null;
      // Only fit once edge drops to 384 and quality <= 0.6
      const size =
        width > 384 || quality > 0.6
          ? MAX_IMAGE_PREVIEW_RAW_BYTES + 500
          : 18_000;
      return new Blob([new Uint8Array(size)], { type: "image/jpeg" });
    });

    const result = await encodeOutboundPreviewImage(
      makePngBytes(1600, 1000),
      sourceMeta,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.preview.mimeType).toBe("image/jpeg");
      expect(
        Math.max(result.preview.width, result.preview.height),
      ).toBeLessThanOrEqual(MAX_IMAGE_PREVIEW_EDGE_PX);
      expect(result.preview.width).toBe(384);
      expect(result.preview.height).toBe(240);
      expect(result.preview.bytes.byteLength).toBe(18_000);
      expect(result.preview.bytes.byteLength).toBeLessThanOrEqual(
        MAX_IMAGE_PREVIEW_RAW_BYTES,
      );
    }
    expect(drawnSizes).toEqual([
      { width: 512, height: 320 },
      { width: 384, height: 240 },
    ]);
  });

  it("falls back to image/webp when image/jpeg is unavailable and never accepts image/png", async () => {
    stubCanvas(({ type }) => {
      if (type === "image/jpeg") {
        // Simulates a canvas returning PNG fallback for an unsupported mime
        return new Blob([new Uint8Array(4_000)], { type: "image/png" });
      }
      if (type === "image/webp") {
        return new Blob([new Uint8Array(12_000)], { type: "image/webp" });
      }
      return null;
    });

    const result = await encodeOutboundPreviewImage(
      makePngBytes(1600, 1000),
      sourceMeta,
    );
    expect(result).toMatchObject({
      ok: true,
      preview: {
        mimeType: "image/webp",
        width: 512,
        height: 320,
      },
    });
  });

  it("rejects PNG-only encoders and reports preview_too_large if no ladder step fits in 32 KiB", async () => {
    stubCanvas(({ type }) =>
      type === "image/jpeg" || type === "image/webp"
        ? new Blob([new Uint8Array(MAX_IMAGE_PREVIEW_RAW_BYTES + 1)], { type })
        : null,
    );

    const tooLarge = await encodeOutboundPreviewImage(
      makePngBytes(1600, 1000),
      sourceMeta,
    );
    expect(tooLarge).toMatchObject({
      ok: false,
      errorCode: "preview_too_large",
    });

    stubCanvas(() => new Blob([new Uint8Array(2_000)], { type: "image/png" }));
    const pngOnly = await encodeOutboundPreviewImage(
      makePngBytes(1600, 1000),
      sourceMeta,
    );
    expect(pngOnly).toMatchObject({
      ok: false,
      errorCode: "unsupported_mime",
    });
  });

  it("prefers createImageBitmap, closes it on success, error, and abort, and falls back to Image", async () => {
    const close = vi.fn();
    const createBitmap = vi.fn(async () => ({
      width: 1024,
      height: 512,
      close,
    }));
    vi.stubGlobal("createImageBitmap", createBitmap);
    stubCanvas(({ type }) => new Blob([new Uint8Array(4_000)], { type }));

    const okResult = await encodeOutboundPreviewImage(
      makePngBytes(1024, 512),
      sourceMeta,
    );
    expect(okResult).toMatchObject({
      ok: true,
      preview: { mimeType: "image/jpeg", width: 512, height: 256 },
    });
    expect(createBitmap).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);

    // Encode failure still closes the bitmap.
    stubCanvas(() => new Blob([new Uint8Array(2_000)], { type: "image/png" }));
    const failResult = await encodeOutboundPreviewImage(
      makePngBytes(1024, 512),
      sourceMeta,
    );
    expect(failResult).toMatchObject({
      ok: false,
      errorCode: "unsupported_mime",
    });
    expect(close).toHaveBeenCalledTimes(2);

    // Abort after createImageBitmap resolves still closes the bitmap.
    const abortCtrl = new AbortController();
    createBitmap.mockImplementationOnce(async () => {
      abortCtrl.abort();
      return { width: 1024, height: 512, close };
    });
    const abortedResult = await encodeOutboundPreviewImage(
      makePngBytes(1024, 512),
      sourceMeta,
      abortCtrl.signal,
    );
    expect(abortedResult).toMatchObject({
      ok: false,
      errorCode: "unavailable",
    });
    expect(close).toHaveBeenCalledTimes(3);

    // Rejection falls back to HTMLImageElement.
    createBitmap.mockRejectedValueOnce(new Error("decode unsupported"));
    stubCanvas(({ type }) => new Blob([new Uint8Array(4_000)], { type }));
    const fallbackResult = await encodeOutboundPreviewImage(
      makePngBytes(1600, 1000),
      sourceMeta,
    );
    expect(fallbackResult).toMatchObject({
      ok: true,
      preview: { mimeType: "image/jpeg", width: 512, height: 320 },
    });

    // Abort while createImageBitmap rejects does not start the Image fallback.
    const rejectAbortCtrl = new AbortController();
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockClear();
    createBitmap.mockImplementationOnce(async () => {
      rejectAbortCtrl.abort();
      throw new Error("decode aborted");
    });
    const abortedFallback = await encodeOutboundPreviewImage(
      makePngBytes(1600, 1000),
      sourceMeta,
      rejectAbortCtrl.signal,
    );
    expect(abortedFallback).toMatchObject({
      ok: false,
      errorCode: "unavailable",
    });
    expect(createObjectUrlSpy).not.toHaveBeenCalled();
    createObjectUrlSpy.mockRestore();
    vi.unstubAllGlobals();
  });
});
