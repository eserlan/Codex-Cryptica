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
  parseImageTransferStatusQuery,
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
});
