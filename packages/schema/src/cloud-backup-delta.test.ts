import { describe, expect, it } from "vitest";
import { CloudBackupDeltaSchema } from "./cloud-backup-delta";

describe("cloud backup delta contracts", () => {
  const base = {
    vaultTitle: "Vault",
    baseLastPushedAt: "t",
    upserts: [],
    deletes: [],
  };

  it("accepts legacy lists and per-item updates independently", () => {
    const legacy = { ...base, maps: [], canvases: [] };
    expect(CloudBackupDeltaSchema.parse(legacy)).toEqual(legacy);
    const incremental = {
      ...base,
      upserts: [{ id: "e", title: "Entity" }],
      mapUpserts: [
        {
          item: { id: "m", name: "Map" },
          assets: [
            {
              path: "images/map.webp",
              assetId: "asset",
              mimeType: "image/webp",
            },
          ],
        },
      ],
      canvasDeletes: ["c"],
    };
    expect(CloudBackupDeltaSchema.parse(incremental)).toEqual(incremental);
    expect(
      CloudBackupDeltaSchema.safeParse({ ...base, maps: [], canvasUpserts: [] })
        .success,
    ).toBe(true);
  });

  it.each([
    { maps: [], mapUpserts: [] },
    { maps: [], mapDeletes: [] },
    { canvases: [], canvasUpserts: [] },
    { canvases: [], canvasDeletes: [] },
  ])("rejects mixed representations even for empty arrays: %j", (conflict) => {
    const result = CloudBackupDeltaSchema.safeParse({ ...base, ...conflict });
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues).toMatchObject([
        {
          path: [],
          message: "A delta sends maps and canvases in one form only",
        },
      ]);
  });

  it("rejects invalid item IDs and strips unknown delta fields", () => {
    expect(
      CloudBackupDeltaSchema.safeParse({
        ...base,
        mapUpserts: [{ item: { name: "Map" } }],
      }).success,
    ).toBe(false);
    expect(
      CloudBackupDeltaSchema.safeParse({ ...base, canvasDeletes: [""] })
        .success,
    ).toBe(false);
    expect(CloudBackupDeltaSchema.parse({ ...base, extra: "ignored" })).toEqual(
      base,
    );
  });
});
