import { describe, expect, it } from "vitest";
import * as publishing from "./publishing";
import * as schema from "./index";
import * as guest from "./publishing-guest";
import * as directory from "./publishing-directory";
import * as moderation from "./publishing-moderation";
import * as templates from "./publishing-templates";
import * as records from "./cloud-backup-records";
import * as content from "./cloud-backup-content";
import * as delta from "./cloud-backup-delta";

// Runtime exports from publishing.ts before its decomposition.
const originalExports = [
  "PUBLISH_LIMITS",
  "PublishRegistrySchema",
  "GuestHistorySchema",
  "GuestRelationshipSchema",
  "GuestBundleSchema",
  "ListingDraftSchema",
  "PublicListingSchema",
  "DirectoryQuerySchema",
  "DirectoryResultSchema",
  "DirectoryPageSchema",
  "PublishedNoticeSchema",
  "CopyrightReportSchema",
  "SuspensionMarkerSchema",
  "PublicTemplatePackageSchema",
  "CommunityTemplateListingSchema",
  "TemplateDirectoryQuerySchema",
  "TemplateDirectoryResultSchema",
  "TemplateDirectoryPageSchema",
  "CLOUD_BACKUP_LIMITS",
  "CloudBackupManifestSchema",
  "cloudBackupRevisionOf",
  "CloudBackupEntitySyncMetaSchema",
  "CloudBackupWholeItemAssetSchema",
  "CloudBackupWholeItemMetaSchema",
  "CloudBackupTombstoneSchema",
  "CloudBackupTrashEvictionSchema",
  "CLOUD_BACKUP_OWNER_EDITOR",
  "CLOUD_BACKUP_MEMBER_EDITOR",
  "CLOUD_BACKUP_SCHEMA_V1",
  "CLOUD_BACKUP_SCHEMA_V2",
  "CLOUD_BACKUP_SHARD_COUNT",
  "cloudBackupShardOf",
  "canonicalJson",
  "hashCloudBackupEntity",
  "CloudBackupDeltaSchema",
  "LocalCloudBackupRecordSchema",
  "SupportLookupResultSchema",
] as const;

describe("publishing import compatibility", () => {
  it("preserves exactly the original runtime exports", () => {
    expect(Object.keys(publishing).sort()).toEqual([...originalExports].sort());
  });

  it("re-exports the same schema and helper instances through both public paths", () => {
    const extracted = {
      ...guest,
      ...directory,
      ...moderation,
      ...templates,
      ...records,
      ...content,
      ...delta,
    };
    for (const name of originalExports) {
      expect(publishing[name], name).toBe(extracted[name]);
      expect(schema[name], name).toBe(extracted[name]);
    }
  });

  it("retains validation failures at the original import path", () => {
    expect(publishing.ListingDraftSchema.safeParse({}).success).toBe(false);
    expect(publishing.CloudBackupDeltaSchema.safeParse(null).success).toBe(
      false,
    );
    expect(publishing.DirectoryQuerySchema.parse({})).toEqual({ limit: 24 });
  });
});
