import {
  EXPORT_ENTITY_IMAGE_MODES,
  RELAY_EXPORT_ID_RE,
  RELAY_EXPORT_TOKEN_RE,
  type ExportEntityImageMode,
} from "./chat-bridge-outbound-images";
import { parseExpectedVaultId } from "./chat-bridge-scope";

/** Map requests a paired client can make. */

const MAX_ENTITY_ID_CHARS = 300;
const MAX_MAP_ID_CHARS = 100;
const MAX_REVISION_CHARS = 200;
const CONTROL_CHAR_RE = /[\r\n\0]/;

export const MAP_READ_ERROR_CODES = [
  "map_not_found",
  "no_map_image",
  "maps_unavailable",
  "stale_revision",
] as const;
export type MapReadErrorCode = (typeof MAP_READ_ERROR_CODES)[number];

export interface ListEntityMapsInput {
  entityId: string;
}

export interface GetMapPreviewInput {
  mapId: string;
  expectedRevision?: string;
}

export interface ExportMapImageInput {
  mapId: string;
  expectedRevision?: string;
  mode: ExportEntityImageMode;
}

export interface StageMapImageExportInput {
  mapId: string;
  expectedRevision?: string;
  exportId: string;
  uploadToken: string;
  mode: ExportEntityImageMode;
  vaultId?: string;
  grantId?: string;
}

function strictObject(
  args: unknown,
  allowed: readonly string[],
): Record<string, unknown> | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  return Object.keys(args).every((key) => allowed.includes(key))
    ? (args as Record<string, unknown>)
    : null;
}

function isCleanString(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= maxLength &&
    !CONTROL_CHAR_RE.test(value)
  );
}

/** Strictly validates arguments for `list_entity_maps`. */
export function parseListEntityMaps(args: unknown): ListEntityMapsInput | null {
  const obj = strictObject(args, ["entityId"]);
  return obj && isCleanString(obj.entityId, MAX_ENTITY_ID_CHARS)
    ? { entityId: obj.entityId }
    : null;
}

/** Strictly validates arguments for `get_map_preview`. */
export function parseGetMapPreview(args: unknown): GetMapPreviewInput | null {
  const obj = strictObject(args, ["mapId", "expectedRevision"]);
  if (!obj || !isCleanString(obj.mapId, MAX_MAP_ID_CHARS)) return null;
  if (obj.expectedRevision === undefined) return { mapId: obj.mapId };
  return isCleanString(obj.expectedRevision, MAX_REVISION_CHARS)
    ? { mapId: obj.mapId, expectedRevision: obj.expectedRevision }
    : null;
}

function parseExportMode(value: unknown): ExportEntityImageMode | null {
  if (value === undefined) return "url";
  return typeof value === "string" &&
    (EXPORT_ENTITY_IMAGE_MODES as readonly string[]).includes(value)
    ? (value as ExportEntityImageMode)
    : null;
}

/** Strictly validates arguments for `export_map_image`, defaulting `mode` to `"url"`. */
export function parseExportMapImage(args: unknown): ExportMapImageInput | null {
  const obj = strictObject(args, ["mapId", "expectedRevision", "mode"]);
  if (!obj || !isCleanString(obj.mapId, MAX_MAP_ID_CHARS)) return null;
  const mode = parseExportMode(obj.mode);
  if (!mode) return null;
  if (obj.expectedRevision === undefined) {
    return { mapId: obj.mapId, mode };
  }
  return isCleanString(obj.expectedRevision, MAX_REVISION_CHARS)
    ? { mapId: obj.mapId, expectedRevision: obj.expectedRevision, mode }
    : null;
}

/** Strictly validates relay-to-browser `stage_map_image_export` payloads. */
export function parseStageMapImageExport(
  args: unknown,
): StageMapImageExportInput | null {
  const obj = strictObject(args, [
    "mapId",
    "expectedRevision",
    "exportId",
    "uploadToken",
    "mode",
    "vaultId",
    "grantId",
  ]);
  if (!obj || !isCleanString(obj.mapId, MAX_MAP_ID_CHARS)) return null;
  if (
    obj.expectedRevision !== undefined &&
    !isCleanString(obj.expectedRevision, MAX_REVISION_CHARS)
  ) {
    return null;
  }
  if (
    typeof obj.exportId !== "string" ||
    !RELAY_EXPORT_ID_RE.test(obj.exportId) ||
    typeof obj.uploadToken !== "string" ||
    !RELAY_EXPORT_TOKEN_RE.test(obj.uploadToken) ||
    typeof obj.mode !== "string" ||
    !(EXPORT_ENTITY_IMAGE_MODES as readonly string[]).includes(obj.mode)
  ) {
    return null;
  }
  const vaultId =
    obj.vaultId !== undefined ? parseExpectedVaultId(obj.vaultId) : undefined;
  if (obj.vaultId !== undefined && vaultId === null) return null;
  const grantId =
    obj.grantId !== undefined ? parseExpectedVaultId(obj.grantId) : undefined;
  if (obj.grantId !== undefined && grantId === null) return null;
  return {
    mapId: obj.mapId,
    ...(typeof obj.expectedRevision === "string"
      ? { expectedRevision: obj.expectedRevision }
      : {}),
    exportId: obj.exportId,
    uploadToken: obj.uploadToken,
    mode: obj.mode as ExportEntityImageMode,
    ...(typeof vaultId === "string" ? { vaultId } : {}),
    ...(typeof grantId === "string" ? { grantId } : {}),
  };
}

const IMAGE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/**
 * Makes an image that is attached to an entry the picture of its map. With
 * `mapId` and `expectedRevision` it replaces the picture of that map, and
 * without them it gives the entry its first map.
 */
export interface SetEntityMapImageInput {
  entityId: string;
  imageId: string;
  requestId: string;
  mapId?: string;
  expectedRevision?: string;
  expectedVaultId?: string;
}

export type SetMapImageErrorCode =
  | "entity_not_found"
  | "image_not_found"
  | "image_unusable"
  | "image_hidden"
  | "map_exists"
  | "map_not_found"
  | "maps_unavailable"
  | "stale_revision"
  | "save_failed";

/** Strictly validates arguments for `set_entity_map_image`. */
export function parseSetEntityMapImage(
  args: unknown,
): SetEntityMapImageInput | null {
  const obj = strictObject(args, [
    "entityId",
    "imageId",
    "requestId",
    "mapId",
    "expectedRevision",
    "expectedVaultId",
  ]);
  if (
    !obj ||
    !isCleanString(obj.entityId, MAX_ENTITY_ID_CHARS) ||
    !isCleanString(obj.requestId, MAX_ENTITY_ID_CHARS) ||
    typeof obj.imageId !== "string" ||
    !IMAGE_ID_RE.test(obj.imageId)
  ) {
    return null;
  }
  const { entityId, imageId, requestId } = obj;
  const base = { entityId, imageId, requestId };
  const vault = parseOptionalVaultId(obj.expectedVaultId);
  if (!vault) return null;
  if (obj.mapId === undefined && obj.expectedRevision === undefined) {
    return { ...base, ...vault };
  }
  // A replacement has to name what it replaces, and the state it was seen in.
  return isCleanString(obj.mapId, MAX_MAP_ID_CHARS) &&
    isCleanString(obj.expectedRevision, MAX_REVISION_CHARS)
    ? {
        ...base,
        mapId: obj.mapId,
        expectedRevision: obj.expectedRevision,
        ...vault,
      }
    : null;
}

function parseOptionalVaultId(
  value: unknown,
): { expectedVaultId?: string } | null {
  if (value === undefined) return {};
  const expectedVaultId = parseExpectedVaultId(value);
  return expectedVaultId ? { expectedVaultId } : null;
}
