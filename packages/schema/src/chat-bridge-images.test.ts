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
  addEntityImageTool,
  addImageWriteTools,
  detachEntityImageTool,
  imageManageWriteTools,
  parseAddEntityImage,
  parseDetachEntityImage,
  parseImageTransferCommand,
  parseImageTransferRequest,
  parseImageTransferRequestWithFile,
  parseImageTransferStatusQuery,
  parseRelayImageTransferPayload,
  parseUpdateEntityImage,
  RELAY_TRANSFER_ID_RE,
  RELAY_TRANSFER_TOKEN_RE,
  requestImageTransferTool,
  updateEntityImageTool,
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

  it("exposes addEntityImageTool without content or internalNotes in schema", () => {
    expect(addEntityImageTool.name).toBe("add_entity_image");
    expect(addEntityImageTool.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    });
    expect(addImageWriteTools.map((t) => t.name)).toEqual(["add_entity_image"]);
    expect(addEntityImageTool.inputSchema.additionalProperties).toBe(false);
    expect(addEntityImageTool.inputSchema.required).toEqual([
      "entityId",
      "transferId",
      "expectedImageRevision",
      "requestId",
      "role",
    ]);
    const props = addEntityImageTool.inputSchema.properties;
    expect(Object.hasOwn(props, "content")).toBe(false);
    expect(Object.hasOwn(props.provenance.properties, "internalNotes")).toBe(
      false,
    );
    expect(Object.hasOwn(props.provenance.properties, "sourceSha256")).toBe(
      false,
    );
  });

  it("parses valid add_entity_image payloads with optional provenance", () => {
    const rev = "a1".repeat(32);
    const minimal = parseAddEntityImage({
      entityId: "crooked-copper",
      transferId: "tr_0123456789abcdef",
      expectedImageRevision: rev,
      requestId: "req-add-1",
      role: "floorplan",
    });
    expect(minimal).toEqual({
      entityId: "crooked-copper",
      transferId: "tr_0123456789abcdef",
      expectedImageRevision: rev,
      requestId: "req-add-1",
      role: "floorplan",
    });

    const full = parseAddEntityImage({
      entityId: "crooked-copper",
      transferId: "tr_0123456789abcdef",
      expectedImageRevision: rev.toUpperCase(),
      requestId: "req-add-2",
      role: "exterior",
      label: "Harbour Front",
      caption: "Rain-slicked sign above the door.",
      alt: "Wooden tavern exterior by a misty dock",
      visibility: "hidden",
      setAsPrimary: true,
      provenance: {
        kind: "external",
        sourceUrl: "https://example.com/art/tavern.png",
        sourceLabel: "Campaign Commission",
        creator: "Alex Artist",
        license: "CC-BY-4.0",
        attribution: "Art by Alex Artist",
        generator: "custom",
        generatorVersion: "1.0",
        seed: "42",
        modifications: "Cropped to 16:9",
      },
    });
    expect(full).toMatchObject({
      entityId: "crooked-copper",
      role: "exterior",
      visibility: "hidden",
      setAsPrimary: true,
      provenance: {
        kind: "external",
        sourceUrl: "https://example.com/art/tavern.png",
        creator: "Alex Artist",
      },
    });
  });

  it("rejects content, internalNotes, sourceSha256, bad URLs, bad revisions, unknown keys, and control chars", () => {
    const rev = "a1".repeat(32);
    const base = {
      entityId: "crooked-copper",
      transferId: "tr_0123456789abcdef",
      expectedImageRevision: rev,
      requestId: "req-1",
      role: "floorplan",
    };

    const invalidInputs: unknown[] = [
      null,
      [],
      "bad",
      { ...base, content: "never allowed" },
      { ...base, extra: true },
      { ...base, entityId: " crooked-copper " },
      { ...base, entityId: "bad\nid" },
      { ...base, transferId: "tr\0bad" },
      { ...base, requestId: "   " },
      { ...base, expectedImageRevision: "short" },
      { ...base, expectedImageRevision: "g".repeat(64) },
      { ...base, role: "avatar" },
      { ...base, label: "x".repeat(121) },
      { ...base, label: "line\nbreak" },
      { ...base, caption: "x".repeat(501) },
      { ...base, alt: "bad\nalt" },
      { ...base, visibility: "public" },
      { ...base, setAsPrimary: "true" },
      { ...base, provenance: { kind: "unknown", internalNotes: "secret" } },
      {
        ...base,
        provenance: { kind: "unknown", sourceSha256: "b".repeat(64) },
      },
      { ...base, provenance: { kind: "unknown", extra: "nope" } },
      { ...base, provenance: { kind: "stolen" } },
      {
        ...base,
        provenance: { kind: "external", sourceUrl: "javascript:alert(1)" },
      },
      {
        ...base,
        provenance: { kind: "external", sourceUrl: "file:///etc/passwd" },
      },
      {
        ...base,
        provenance: {
          kind: "external",
          sourceUrl: "https://user:pass@example.com/a.png",
        },
      },
      {
        ...base,
        provenance: { kind: "external", sourceUrl: "not a url" },
      },
    ];

    for (const bad of invalidInputs) {
      expect(parseAddEntityImage(bad)).toBeNull();
    }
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

  it("exposes updateEntityImageTool and detachEntityImageTool with safe schemas (#6596)", () => {
    expect(imageManageWriteTools.map((t) => t.name)).toEqual([
      "update_entity_image",
      "detach_entity_image",
    ]);
    expect(updateEntityImageTool.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
    expect(detachEntityImageTool.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    });
    expect(updateEntityImageTool.inputSchema.additionalProperties).toBe(false);
    expect(detachEntityImageTool.inputSchema.additionalProperties).toBe(false);
    expect(
      Object.hasOwn(updateEntityImageTool.inputSchema.properties, "content"),
    ).toBe(false);
    expect(
      Object.hasOwn(
        updateEntityImageTool.inputSchema.properties.provenance.properties,
        "internalNotes",
      ),
    ).toBe(false);
    expect(
      Object.hasOwn(
        updateEntityImageTool.inputSchema.properties.provenance.properties,
        "sourceSha256",
      ),
    ).toBe(false);
  });

  it("parses valid update_entity_image (metadata-only, null clears, clearProvenance, byte replace) and detach_entity_image", () => {
    const rev = "a1".repeat(32);

    expect(
      parseUpdateEntityImage({
        entityId: "crooked-copper",
        imageId: "legacy-primary",
        expectedImageRevision: rev,
        requestId: "req-upd-meta",
        role: "floorplan",
        label: null,
        caption: null,
        alt: null,
        visibility: "hidden",
        setAsPrimary: true,
        clearProvenance: true,
      }),
    ).toEqual({
      entityId: "crooked-copper",
      imageId: "legacy-primary",
      expectedImageRevision: rev,
      requestId: "req-upd-meta",
      role: "floorplan",
      label: null,
      caption: null,
      alt: null,
      visibility: "hidden",
      setAsPrimary: true,
      clearProvenance: true,
    });

    expect(
      parseUpdateEntityImage({
        entityId: "crooked-copper",
        imageId: "img_floor_1",
        expectedImageRevision: rev,
        requestId: "req-upd-bytes",
        transferId: "tr_0123456789abcdef",
        provenance: {
          kind: "commissioned",
          creator: "Aria",
          sourceUrl: "https://example.org/art.png",
        },
      }),
    ).toEqual({
      entityId: "crooked-copper",
      imageId: "img_floor_1",
      expectedImageRevision: rev,
      requestId: "req-upd-bytes",
      transferId: "tr_0123456789abcdef",
      provenance: {
        kind: "commissioned",
        creator: "Aria",
        sourceUrl: "https://example.org/art.png",
      },
    });

    expect(
      parseDetachEntityImage({
        entityId: "crooked-copper",
        imageId: "img_floor_1",
        expectedImageRevision: rev,
        requestId: "req-det-1",
      }),
    ).toEqual({
      entityId: "crooked-copper",
      imageId: "img_floor_1",
      expectedImageRevision: rev,
      requestId: "req-det-1",
    });
  });

  it("rejects unsafe or invalid update_entity_image and detach_entity_image payloads", () => {
    const rev = "a1".repeat(32);
    const baseUpdate = {
      entityId: "crooked-copper",
      imageId: "img_floor_1",
      expectedImageRevision: rev,
      requestId: "req-upd-bad",
    };

    const invalidUpdates: unknown[] = [
      null,
      [],
      "bad",
      // No-op (no mutation fields)
      baseUpdate,
      { ...baseUpdate, clearProvenance: false },
      // setAsPrimary: false forbidden
      { ...baseUpdate, setAsPrimary: false },
      { ...baseUpdate, role: "floorplan", setAsPrimary: false },
      // clearProvenance + provenance forbidden
      {
        ...baseUpdate,
        clearProvenance: true,
        provenance: { kind: "unknown" },
      },
      // Forbidden fields & unknown keys
      { ...baseUpdate, role: "other", content: "forbidden" },
      { ...baseUpdate, role: "other", extra: 1 },
      {
        ...baseUpdate,
        provenance: { kind: "unknown", internalNotes: "secret" },
      },
      {
        ...baseUpdate,
        provenance: { kind: "unknown", sourceSha256: "b".repeat(64) },
      },
      // Invalid identifiers / revisions / control chars / label empty string
      { ...baseUpdate, role: "other", imageId: "../bad" },
      { ...baseUpdate, role: "other", imageId: "bad\nid" },
      { ...baseUpdate, role: "other", expectedImageRevision: "xyz" },
      { ...baseUpdate, label: "" },
      { ...baseUpdate, label: "line\nbreak" },
      { ...baseUpdate, alt: "bad\nalt" },
      { ...baseUpdate, visibility: "public" },
      { ...baseUpdate, provenance: { kind: "external", sourceUrl: "ftp://x" } },
    ];
    for (const bad of invalidUpdates) {
      expect(parseUpdateEntityImage(bad)).toBeNull();
    }

    const baseDetach = {
      entityId: "crooked-copper",
      imageId: "img_floor_1",
      expectedImageRevision: rev,
      requestId: "req-det-bad",
    };
    for (const bad of [
      null,
      { ...baseDetach, extra: true },
      { ...baseDetach, imageId: "../escape" },
      { ...baseDetach, entityId: " " },
      { ...baseDetach, expectedImageRevision: "short" },
      { ...baseDetach, requestId: "bad\0id" },
    ]) {
      expect(parseDetachEntityImage(bad)).toBeNull();
    }
  });
});
