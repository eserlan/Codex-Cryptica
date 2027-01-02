import { describe, expect, it } from "bun:test";
import { parseExportMapImage, parseStageMapImageExport } from "./index";

const VALID_EXPORT_ID = `ex_${"a".repeat(32)}_${"b".repeat(32)}`;
const VALID_UPLOAD_TOKEN = "c".repeat(64);

describe("parseExportMapImage", () => {
  it("parses valid arguments and defaults mode to url", () => {
    expect(parseExportMapImage({ mapId: "map-city" })).toEqual({
      mapId: "map-city",
      mode: "url",
    });
    expect(
      parseExportMapImage({
        mapId: "map-city",
        expectedRevision: "v2:vault-1:abcd",
        mode: "resource",
      }),
    ).toEqual({
      mapId: "map-city",
      expectedRevision: "v2:vault-1:abcd",
      mode: "resource",
    });
  });

  it("rejects malformed, missing, oversized, or extra arguments", () => {
    const badInputs: unknown[] = [
      null,
      undefined,
      [],
      "map-city",
      {},
      { mapId: "" },
      { mapId: "   " },
      { mapId: "a".repeat(101) },
      { mapId: "map\ncity" },
      { mapId: "map\0city" },
      { mapId: "map-city", expectedRevision: "" },
      { mapId: "map-city", expectedRevision: "   " },
      { mapId: "map-city", expectedRevision: "r".repeat(201) },
      { mapId: "map-city", expectedRevision: "rev\r1" },
      { mapId: "map-city", mode: "base64" },
      { mapId: "map-city", mode: 123 },
      { mapId: "map-city", extra: true },
    ];
    for (const input of badInputs) {
      expect(parseExportMapImage(input)).toBeNull();
    }
  });
});

describe("parseStageMapImageExport", () => {
  const baseStage = {
    mapId: "map-city",
    exportId: VALID_EXPORT_ID,
    uploadToken: VALID_UPLOAD_TOKEN,
    mode: "url" as const,
  };

  it("parses valid relay staging payloads with optional revision and scope fields", () => {
    expect(parseStageMapImageExport(baseStage)).toEqual(baseStage);
    expect(
      parseStageMapImageExport({
        ...baseStage,
        expectedRevision: "rev-1",
        mode: "resource",
        vaultId: "vault-1",
        grantId: "grant-1",
      }),
    ).toEqual({
      ...baseStage,
      expectedRevision: "rev-1",
      mode: "resource",
      vaultId: "vault-1",
      grantId: "grant-1",
    });
  });

  it("rejects malformed export tokens, bad scope IDs, oversized strings, and unknown keys", () => {
    const badInputs: unknown[] = [
      null,
      [],
      {},
      { ...baseStage, mapId: "" },
      { ...baseStage, mapId: "m".repeat(101) },
      { ...baseStage, expectedRevision: "" },
      { ...baseStage, expectedRevision: "r".repeat(201) },
      { ...baseStage, exportId: "ex_short" },
      { ...baseStage, exportId: `ex_${"A".repeat(32)}_${"b".repeat(32)}` },
      { ...baseStage, uploadToken: "short" },
      { ...baseStage, uploadToken: "Z".repeat(64) },
      { ...baseStage, mode: "inline" },
      { ...baseStage, vaultId: "" },
      { ...baseStage, vaultId: "bad\nvault" },
      { ...baseStage, grantId: "" },
      { ...baseStage, grantId: "bad\0grant" },
      { ...baseStage, unknownKey: "x" },
    ];
    for (const input of badInputs) {
      expect(parseStageMapImageExport(input)).toBeNull();
    }
  });
});
