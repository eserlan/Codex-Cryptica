import { describe, expect, it } from "vitest";
import {
  CLOUD_BACKUP_LIMITS,
  CloudBackupManifestSchema,
  cloudBackupRevisionOf,
  CloudBackupEntitySyncMetaSchema,
  CloudBackupWholeItemAssetSchema,
  CloudBackupWholeItemMetaSchema,
  CloudBackupTombstoneSchema,
  CloudBackupTrashEvictionSchema,
  LocalCloudBackupRecordSchema,
  SupportLookupResultSchema,
} from "./cloud-backup-records";

describe("cloud backup record contracts", () => {
  const manifest = {
    schemaVersion: 1,
    backupId: "b",
    vaultTitle: "Vault",
    sizeBytes: 0,
    createdAt: "t",
    lastPushedAt: "t",
  };
  const stamp = { rev: 0, editedBy: "owner", editedAt: "t" };
  const asset = {
    path: "images/map.webp",
    assetId: "map",
    mimeType: "image/webp",
  };

  it("loads legacy manifests and validates optional revision metadata", () => {
    expect(CloudBackupManifestSchema.parse(manifest)).toEqual(manifest);
    expect(cloudBackupRevisionOf({})).toBe(0);
    expect(cloudBackupRevisionOf({ revision: 3 })).toBe(3);
    expect(
      CloudBackupManifestSchema.safeParse({ ...manifest, shardCount: 0 })
        .success,
    ).toBe(false);
    expect(
      CloudBackupManifestSchema.safeParse({ ...manifest, feedHorizon: -1 })
        .success,
    ).toBe(false);
    expect(
      CloudBackupManifestSchema.safeParse({
        ...manifest,
        vaultTitle: "x".repeat(CLOUD_BACKUP_LIMITS.maxTitleLength + 1),
      }).success,
    ).toBe(false);
  });

  it("validates sync stamps, whole-item assets and metadata", () => {
    expect(CloudBackupEntitySyncMetaSchema.parse(stamp)).toEqual(stamp);
    expect(CloudBackupWholeItemAssetSchema.parse(asset)).toEqual(asset);
    const wholeItem = { ...stamp, hash: "content", assets: [asset] };
    expect(CloudBackupWholeItemMetaSchema.parse(wholeItem)).toEqual(wholeItem);
    expect(
      CloudBackupEntitySyncMetaSchema.safeParse({ ...stamp, rev: -1 }).success,
    ).toBe(false);
    expect(
      CloudBackupWholeItemAssetSchema.safeParse({ ...asset, path: "" }).success,
    ).toBe(false);
    expect(
      CloudBackupWholeItemMetaSchema.safeParse({
        ...wholeItem,
        assets: [{ ...asset, assetId: "" }],
      }).success,
    ).toBe(false);
  });

  it("preserves tombstones with no kind and requires positive eviction counts", () => {
    const tombstone = {
      id: "e",
      rev: 1,
      deletedBy: "owner",
      deletedAt: "t",
      title: "Removed",
    };
    expect(CloudBackupTombstoneSchema.parse(tombstone)).toEqual(tombstone);
    expect(
      CloudBackupTombstoneSchema.safeParse({ ...tombstone, kind: "entity" })
        .success,
    ).toBe(false);
    const eviction = { evictedCount: 1, usedBytes: 0, maxBytes: 1 };
    expect(CloudBackupTrashEvictionSchema.parse(eviction)).toEqual(eviction);
    expect(
      CloudBackupTrashEvictionSchema.safeParse({ ...eviction, evictedCount: 0 })
        .success,
    ).toBe(false);
  });

  it("retains consent and editor sharing state while disabled", () => {
    const record = {
      vaultId: "v",
      backupId: "b",
      ownerCode: "token",
      role: "editor",
      enabled: false,
      status: "idle",
      lastPushedAt: null,
      consentedAt: "t",
      sharing: { linkVersion: 1, enabledAt: "t" },
      foreignCommitSeen: true,
    };
    expect(LocalCloudBackupRecordSchema.parse(record)).toEqual(record);
    expect(
      LocalCloudBackupRecordSchema.safeParse({
        ...record,
        sharing: { linkVersion: 0, enabledAt: "t" },
      }).success,
    ).toBe(false);
    expect(SupportLookupResultSchema.parse({ matched: false })).toEqual({
      matched: false,
    });
    expect(
      SupportLookupResultSchema.safeParse({ matched: "false" }).success,
    ).toBe(false);
  });
});
