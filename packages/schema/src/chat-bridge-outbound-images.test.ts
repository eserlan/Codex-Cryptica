import { describe, expect, it } from "bun:test";
import {
  exportEntityImageTool,
  getEntityImagePreviewTool,
  MAX_IMAGE_PREVIEW_BASE64_CHARS,
  MAX_IMAGE_PREVIEW_EDGE_PX,
  MAX_IMAGE_PREVIEW_RAW_BYTES,
  MAX_OUTBOUND_EXPORT_RAW_BYTES,
  MAX_RESOURCE_EXPORT_RAW_BYTES,
  outboundImageReadTools,
  parseExportEntityImage,
  parseGetEntityImagePreview,
  parseStageEntityImageExport,
  RELAY_EXPORT_ID_RE,
  RELAY_EXPORT_TOKEN_RE,
} from "./chat-bridge-outbound-images";

describe("chat-bridge-outbound-images schema", () => {
  it("exposes expected bounds, regexes, and readOnly tool annotations", () => {
    expect(MAX_IMAGE_PREVIEW_EDGE_PX).toBe(512);
    expect(MAX_IMAGE_PREVIEW_RAW_BYTES).toBe(32_768);
    expect(MAX_IMAGE_PREVIEW_BASE64_CHARS).toBe(44_000);
    expect(MAX_RESOURCE_EXPORT_RAW_BYTES).toBe(49_152);
    expect(MAX_OUTBOUND_EXPORT_RAW_BYTES).toBe(10 * 1024 * 1024);

    expect(
      RELAY_EXPORT_ID_RE.test(`ex_${"a".repeat(32)}_${"0".repeat(32)}`),
    ).toBe(true);
    expect(RELAY_EXPORT_ID_RE.test(`tr_${"a".repeat(32)}`)).toBe(false);
    expect(RELAY_EXPORT_TOKEN_RE.test("f".repeat(64))).toBe(true);
    expect(RELAY_EXPORT_TOKEN_RE.test("f".repeat(63))).toBe(false);

    expect(outboundImageReadTools).toEqual([
      getEntityImagePreviewTool,
      exportEntityImageTool,
    ]);
    for (const tool of outboundImageReadTools) {
      expect(tool.annotations).toEqual({
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      });
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }
  });

  it("parses get_entity_image_preview and supports legacy-primary", () => {
    expect(
      parseGetEntityImagePreview({
        entityId: "crooked-copper",
        imageId: "img_123_ab-c",
      }),
    ).toEqual({
      entityId: "crooked-copper",
      imageId: "img_123_ab-c",
    });

    expect(
      parseGetEntityImagePreview({
        entityId: "legacy-entity",
        imageId: "legacy-primary",
      }),
    ).toEqual({
      entityId: "legacy-entity",
      imageId: "legacy-primary",
    });
  });

  it("parses export_entity_image and defaults mode to 'url'", () => {
    expect(
      parseExportEntityImage({
        entityId: "crooked-copper",
        imageId: "legacy-primary",
      }),
    ).toEqual({
      entityId: "crooked-copper",
      imageId: "legacy-primary",
      mode: "url",
    });

    expect(
      parseExportEntityImage({
        entityId: "crooked-copper",
        imageId: "img_1",
        mode: "resource",
      }),
    ).toEqual({
      entityId: "crooked-copper",
      imageId: "img_1",
      mode: "resource",
    });
  });

  it("rejects unknown keys, invalid IDs, invalid mode, and control characters", () => {
    expect(
      parseGetEntityImagePreview({
        entityId: "tavern",
        imageId: "img_1",
        extra: true,
      }),
    ).toBeNull();
    expect(
      parseExportEntityImage({
        entityId: "tavern",
        imageId: "img_1",
        mode: "base64",
      }),
    ).toBeNull();
    expect(
      parseExportEntityImage({
        entityId: "tavern",
        imageId: "../secret",
      }),
    ).toBeNull();
    expect(
      parseGetEntityImagePreview({
        entityId: "tavern\nline2",
        imageId: "img_1",
      }),
    ).toBeNull();
    expect(
      parseGetEntityImagePreview({
        entityId: "   ",
        imageId: "img_1",
      }),
    ).toBeNull();
    expect(
      parseExportEntityImage({
        entityId: "tavern",
        imageId: "_leading_underscore",
      }),
    ).toBeNull();
    expect(parseGetEntityImagePreview(null)).toBeNull();
    expect(parseExportEntityImage(["tavern", "img_1"])).toBeNull();
  });

  it("validates stage_entity_image_export relay payloads", () => {
    const valid = {
      entityId: "tavern",
      imageId: "img_1",
      exportId: `ex_${"a".repeat(32)}_${"b".repeat(32)}`,
      uploadToken: "c".repeat(64),
      mode: "url",
    };
    expect(parseStageEntityImageExport(valid)).toEqual(valid);
    expect(
      parseStageEntityImageExport({ ...valid, exportId: "ex_short" }),
    ).toBeNull();
    expect(
      parseStageEntityImageExport({ ...valid, uploadToken: "bad" }),
    ).toBeNull();
    expect(parseStageEntityImageExport({ ...valid, extra: "nope" })).toBeNull();
  });
});
