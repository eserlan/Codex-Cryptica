/** Read-only map requests a paired client can make. */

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
