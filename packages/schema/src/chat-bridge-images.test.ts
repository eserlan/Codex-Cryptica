import { describe, expect, it } from "bun:test";
import {
  ACCEPTED_IMAGE_TRANSFER_MIME_TYPES,
  IMAGE_TRANSFER_TTL_MS,
  MAX_CONCURRENT_IMAGE_TRANSFERS,
  MAX_IMAGE_TRANSFER_EDGE_PX,
  MAX_IMAGE_TRANSFER_INPUT_BYTES,
  MAX_IMAGE_TRANSFER_PIXELS,
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  imageTransferReadTools,
  imageTransferTools,
  imageTransferWriteTools,
  parseImageTransferCommand,
  parseImageTransferRequest,
  parseImageTransferRequestWithFile,
  parseImageTransferStatusQuery,
  parseRelayImageTransferPayload,
  RELAY_TRANSFER_ID_RE,
  RELAY_TRANSFER_TOKEN_RE,
  requestImageTransferTool,
} from "./chat-bridge-images";

describe("chat-bridge-images schema & parsers (#6593)", () => {
  it("exposes bounded security constants and tool metadata", () => {
    expect(IMAGE_TRANSFER_TTL_MS).toBe(600_000);
    expect(MAX_IMAGE_TRANSFER_INPUT_BYTES).toBe(10 * 1024 * 1024);
    expect(MAX_IMAGE_TRANSFER_STORED_BYTES).toBe(5 * 1024 * 1024);
    expect(MAX_IMAGE_TRANSFER_PIXELS).toBe(25_000_000);
    expect(MAX_IMAGE_TRANSFER_EDGE_PX).toBe(8_192);
    expect(MAX_CONCURRENT_IMAGE_TRANSFERS).toBe(8);
    expect(ACCEPTED_IMAGE_TRANSFER_MIME_TYPES).toEqual([
      "image/png",
      "image/jpeg",
      "image/webp",
    ]);
    expect(imageTransferReadTools.map((t) => t.name)).toEqual([
      "get_image_transfer_status",
    ]);
    expect(imageTransferWriteTools.map((t) => t.name)).toEqual([
      "request_image_transfer",
    ]);
    expect(imageTransferTools).toHaveLength(2);
  });

  it("parses valid add and replace transfer requests", () => {
    const addReq = parseImageTransferRequest({
      requestId: "req-1",
      entityId: "crooked-copper",
      intent: "add",
      roleHint: "floorplan",
      labelHint: "Ground floor",
    });
    expect(addReq).toEqual({
      requestId: "req-1",
      entityId: "crooked-copper",
      intent: "add",
      roleHint: "floorplan",
      labelHint: "Ground floor",
    });

    const replaceReq = parseImageTransferCommand("request_image_transfer", {
      requestId: "req-2",
      entityId: "crooked-copper",
      intent: "replace",
      targetImageId: "img_abc123",
    });
    expect(replaceReq).toEqual({
      name: "request_image_transfer",
      requestId: "req-2",
      entityId: "crooked-copper",
      intent: "replace",
      targetImageId: "img_abc123",
    });
  });

  it("enforces targetImageId rules for add vs replace and rejects invalid inputs", () => {
    expect(
      parseImageTransferRequest({
        requestId: "r1",
        entityId: "tavern",
        intent: "add",
        targetImageId: "img_1",
      }),
    ).toBeNull();
    expect(
      parseImageTransferRequest({
        requestId: "r2",
        entityId: "tavern",
        intent: "replace",
      }),
    ).toBeNull();

    const invalidRequests: unknown[] = [
      null,
      [],
      "bad",
      { requestId: "r1", entityId: "tavern", intent: "delete" },
      {
        requestId: "r1",
        entityId: "tavern",
        intent: "add",
        extra: true,
      },
      { requestId: " ", entityId: "tavern", intent: "add" },
      { requestId: "r1", entityId: "tavern\n", intent: "add" },
      {
        requestId: "r1",
        entityId: "tavern",
        intent: "replace",
        targetImageId: "../bad",
      },
      {
        requestId: "r1",
        entityId: "tavern",
        intent: "add",
        roleHint: "banner",
      },
      {
        requestId: "r1",
        entityId: "tavern",
        intent: "add",
        labelHint: "x".repeat(121),
      },
    ];

    for (const bad of invalidRequests) {
      expect(parseImageTransferRequest(bad)).toBeNull();
    }
  });

  it("parses get_image_transfer_status strictly", () => {
    expect(
      parseImageTransferCommand("get_image_transfer_status", {
        transferId: "tr_0123456789abcdef",
      }),
    ).toEqual({
      name: "get_image_transfer_status",
      transferId: "tr_0123456789abcdef",
    });

    for (const bad of [
      null,
      {},
      { transferId: "" },
      { transferId: " tr_1 " },
      { transferId: "tr_1\0" },
      { transferId: "x".repeat(129) },
      { transferId: "tr_1", extra: 1 },
    ]) {
      expect(parseImageTransferStatusQuery(bad)).toBeNull();
    }
    expect(
      parseImageTransferCommand("unknown_tool", { transferId: "tr_1" }),
    ).toBeNull();
  });

  it("advertises _meta['openai/fileParams'], hydrates valid file objects, and falls back on malformed file params", () => {
    expect(requestImageTransferTool._meta).toEqual({
      "openai/fileParams": ["file"],
    });
    expect(requestImageTransferTool.inputSchema.required).toEqual([
      "requestId",
      "entityId",
      "intent",
    ]);
    expect(requestImageTransferTool.inputSchema.properties.file).toMatchObject({
      type: "object",
      required: ["download_url", "file_id"],
    });

    // Omitted file -> handoff without fallbackReason
    expect(
      parseImageTransferRequestWithFile({
        requestId: "req-1",
        entityId: "crooked-copper",
        intent: "add",
      }),
    ).toEqual({
      kind: "handoff",
      request: {
        requestId: "req-1",
        entityId: "crooked-copper",
        intent: "add",
      },
    });

    // Hydrated file with extra host-added key -> direct_file stripping extra keys
    expect(
      parseImageTransferRequestWithFile({
        requestId: "req-2",
        entityId: "crooked-copper",
        intent: "replace",
        targetImageId: "img_1",
        file: {
          download_url: "https://files.oaiusercontent.com/file-abc?sig=1",
          file_id: "file_123",
          mime_type: "image/png",
          file_name: "map.png",
          name: "ignored-host-field.png",
        },
      }),
    ).toEqual({
      kind: "direct_file",
      request: {
        requestId: "req-2",
        entityId: "crooked-copper",
        intent: "replace",
        targetImageId: "img_1",
      },
      file: {
        download_url: "https://files.oaiusercontent.com/file-abc?sig=1",
        file_id: "file_123",
        mime_type: "image/png",
        file_name: "map.png",
      },
    });

    // Malformed file placeholders -> clean Path B fallback with fallbackReason
    for (const malformed of [
      "chat_upload",
      "chat_upload://image_0",
      null,
      {},
      { download_url: "https://files.oaiusercontent.com/a" },
      { file_id: "f1" },
      { download_url: "   ", file_id: "f1" },
    ]) {
      expect(
        parseImageTransferRequestWithFile({
          requestId: "req-3",
          entityId: "crooked-copper",
          intent: "add",
          file: malformed,
        }),
      ).toEqual({
        kind: "handoff",
        request: {
          requestId: "req-3",
          entityId: "crooked-copper",
          intent: "add",
        },
        fallbackReason: "file_param_not_hydrated",
      });
    }

    // Invalid base args still fail strictly (-32602) even with file
    expect(
      parseImageTransferRequestWithFile({
        requestId: " ",
        entityId: "crooked-copper",
        intent: "add",
        file: "chat_upload",
      }),
    ).toBeNull();
    expect(
      parseImageTransferRequestWithFile({
        requestId: "r1",
        entityId: "crooked-copper",
        intent: "add",
        unknownTopLevel: true,
        file: {
          download_url: "https://files.oaiusercontent.com/a",
          file_id: "f1",
        },
      }),
    ).toBeNull();
  });

  it("validates parseRelayImageTransferPayload strictly and rejects leaked URLs or bad tokens", () => {
    const validId = `tr_${"a".repeat(32)}`;
    const validToken = "b".repeat(64);
    expect(RELAY_TRANSFER_ID_RE.test(validId)).toBe(true);
    expect(RELAY_TRANSFER_TOKEN_RE.test(validToken)).toBe(true);

    expect(
      parseRelayImageTransferPayload({
        requestId: "req-1",
        entityId: "crooked-copper",
        intent: "add",
        transferId: validId,
        relayTransferToken: validToken,
        byteLength: 1024,
        mimeType: "image/png",
        fileName: "tavern.png",
      }),
    ).toEqual({
      requestId: "req-1",
      entityId: "crooked-copper",
      intent: "add",
      transferId: validId,
      relayTransferToken: validToken,
      byteLength: 1024,
      mimeType: "image/png",
      fileName: "tavern.png",
    });

    for (const bad of [
      null,
      {
        requestId: "req-1",
        entityId: "crooked-copper",
        intent: "add",
        transferId: "tr_short",
        relayTransferToken: validToken,
        byteLength: 1024,
        mimeType: "image/png",
      },
      {
        requestId: "req-1",
        entityId: "crooked-copper",
        intent: "add",
        transferId: validId,
        relayTransferToken: "bad",
        byteLength: 1024,
        mimeType: "image/png",
      },
      {
        requestId: "req-1",
        entityId: "crooked-copper",
        intent: "add",
        transferId: validId,
        relayTransferToken: validToken,
        byteLength: 0,
        mimeType: "image/png",
      },
      {
        requestId: "req-1",
        entityId: "crooked-copper",
        intent: "add",
        transferId: validId,
        relayTransferToken: validToken,
        byteLength: MAX_IMAGE_TRANSFER_INPUT_BYTES + 1,
        mimeType: "image/png",
      },
      {
        requestId: "req-1",
        entityId: "crooked-copper",
        intent: "add",
        transferId: validId,
        relayTransferToken: validToken,
        byteLength: 1024,
        mimeType: "image/svg+xml",
      },
      {
        requestId: "req-1",
        entityId: "crooked-copper",
        intent: "add",
        transferId: validId,
        relayTransferToken: validToken,
        byteLength: 1024,
        mimeType: "image/png",
        fileName: "../evil.png",
      },
      {
        requestId: "req-1",
        entityId: "crooked-copper",
        intent: "add",
        transferId: validId,
        relayTransferToken: validToken,
        byteLength: 1024,
        mimeType: "image/png",
        download_url: "https://files.oaiusercontent.com/leak",
      },
    ]) {
      expect(parseRelayImageTransferPayload(bad)).toBeNull();
    }
  });
});
