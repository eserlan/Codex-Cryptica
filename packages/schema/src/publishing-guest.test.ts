import { describe, expect, it } from "vitest";
import {
  GuestBundleSchema,
  GuestHistorySchema,
  GuestRelationshipSchema,
  PublishRegistrySchema,
  PUBLISH_LIMITS,
} from "./publishing-guest";

describe("guest publishing contracts", () => {
  const bundle = {
    schemaVersion: 1,
    publishId: "p",
    vaultTitle: "Vault",
    publishedAt: "t",
    publisherVersion: "1",
    entities: [],
    relationships: [],
  };

  it("defaults assets and accepts optional maps and canvases", () => {
    expect(GuestBundleSchema.parse(bundle).assetManifest).toEqual([]);
    expect(
      GuestBundleSchema.parse({ ...bundle, maps: [], canvases: [] }),
    ).toMatchObject(bundle);
    expect(
      GuestRelationshipSchema.parse({ id: "r", sourceId: "a", targetId: "b" }),
    ).toEqual({ id: "r", sourceId: "a", targetId: "b" });
  });

  it("rejects oversized titles and unsafe asset identifiers", () => {
    expect(
      GuestBundleSchema.safeParse({
        ...bundle,
        vaultTitle: "x".repeat(PUBLISH_LIMITS.maxTitleLength + 1),
      }).success,
    ).toBe(false);
    expect(
      GuestBundleSchema.safeParse({
        ...bundle,
        assetManifest: [
          { assetId: "../cover", mimeType: "image/webp", hash: "a".repeat(64) },
        ],
      }).success,
    ).toBe(false);
  });

  it("validates local registry and guest history records", () => {
    const registry = {
      vaultId: "v",
      publishId: "p",
      writeToken: "secret",
      publishedAt: "t",
      stats: { entityCount: 1, relationshipCount: 0, assetCount: 0 },
    };
    expect(PublishRegistrySchema.parse(registry)).toEqual(registry);
    expect(
      PublishRegistrySchema.safeParse({ ...registry, writeToken: "" }).success,
    ).toBe(false);
    const history = { publishId: "p", vaultTitle: "Vault", lastAccessed: "t" };
    expect(GuestHistorySchema.parse(history)).toEqual(history);
    expect(
      GuestHistorySchema.safeParse({ ...history, publishId: "" }).success,
    ).toBe(false);
  });
});
