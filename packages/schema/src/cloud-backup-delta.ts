import { z } from "zod";
import {
  CLOUD_BACKUP_LIMITS,
  CloudBackupWholeItemAssetSchema,
} from "./cloud-backup-records";

const CloudBackupEntitySchema = z
  .object({ id: z.string().min(1).max(255) })
  .passthrough();

const CloudBackupMapUpsertSchema = z.object({
  item: CloudBackupEntitySchema,
  assets: z.array(CloudBackupWholeItemAssetSchema).optional(),
});

const CloudBackupCanvasUpsertSchema = z.object({
  item: CloudBackupEntitySchema,
});

function usesSingleWholeItemForm(delta: {
  maps?: unknown[];
  mapUpserts?: unknown[];
  mapDeletes?: string[];
  canvases?: unknown[];
  canvasUpserts?: unknown[];
  canvasDeletes?: string[];
}): boolean {
  return (
    !(delta.maps && (delta.mapUpserts || delta.mapDeletes)) &&
    !(delta.canvases && (delta.canvasUpserts || delta.canvasDeletes))
  );
}

/**
 * Body of `POST /api/cloud-backup/{backupId}/delta` (#3354): the entities,
 * maps and canvases changed since `baseLastPushedAt`. The whole-list `maps`
 * and `canvases` are the form older clients send; a delta never sends both
 * forms for one kind.
 */
export const CloudBackupDeltaSchema = z
  .object({
    vaultTitle: z.string().min(1).max(CLOUD_BACKUP_LIMITS.maxTitleLength),
    baseLastPushedAt: z.string().min(1),
    /** When present, must equal the backup's current revision. */
    baseRevision: z.number().int().nonnegative().optional(),
    upserts: z.array(CloudBackupEntitySchema),
    deletes: z.array(z.string().min(1).max(255)),
    /** A member's display name; the worker stamps it on an editor's commit. */
    editorName: z.string().max(40).optional(),
    maps: z.array(z.unknown()).optional(),
    canvases: z.array(z.unknown()).optional(),
    mapUpserts: z.array(CloudBackupMapUpsertSchema).optional(),
    mapDeletes: z.array(z.string().min(1).max(255)).optional(),
    canvasUpserts: z.array(CloudBackupCanvasUpsertSchema).optional(),
    canvasDeletes: z.array(z.string().min(1).max(255)).optional(),
    assetManifest: z.array(z.unknown()).optional(),
    assetIds: z
      .array(z.string())
      .max(CLOUD_BACKUP_LIMITS.maxAssetCount)
      .optional(),
  })
  .refine(usesSingleWholeItemForm, {
    message: "A delta sends maps and canvases in one form only",
  });

export type CloudBackupDelta = z.infer<typeof CloudBackupDeltaSchema>;
