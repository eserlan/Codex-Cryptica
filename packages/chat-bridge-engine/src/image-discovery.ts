import {
  computeCursorFingerprint,
  computeImageRevision,
  computeScopedImageRevision,
  decodeScopedCursor,
  encodeScopedCursor,
  isPrivateImagePath,
  projectSafeEntityImageMetadata,
  resolveEntityImages,
  SCOPED_CURSOR_PREFIX,
  type EntityImageSource,
  type SafeEntityImageMetadata,
} from "schema";
import { MAX_REPLY_CHARS } from "./types";

export const DEFAULT_LIST_IMAGES_LIMIT = 20;
export const MAX_LIST_IMAGES_LIMIT = 50;
const MAX_ENTITY_ID_CHARS = 300;
const CURSOR_RE = /^(0|[1-9]\d{0,5})$/;
const ALLOWED_KEYS = new Set(["id", "limit", "cursor"]);

export interface EntityImageSummary {
  hasImage: boolean;
  imageCount: number;
  hiddenImageCount: number;
}

export interface EntityImageDiscoverySource extends EntityImageSource {
  id: string;
  hidden: boolean;
}

export interface ListEntityImagesRequest {
  id: string;
  limit: number;
  offset: number;
  rawCursor?: string;
}

export interface ListEntityImagesResponse {
  vaultId?: string;
  entityId: string;
  imageRevision: string;
  total: number;
  truncated: boolean;
  nextCursor?: string;
  primaryImageId: string | null;
  images: SafeEntityImageMetadata[];
}

/** Summarises an entity's attached images for lightweight `get_entity` responses. */
export function summarizeEntityImages(
  entity: EntityImageSource,
): EntityImageSummary {
  const resolved = resolveEntityImages(entity);
  const imageCount = resolved.length;
  const hiddenImageCount = resolved.filter(
    (img) => img.visibility === "hidden" || isPrivateImagePath(img.image),
  ).length;
  return {
    hasImage: imageCount > 0,
    imageCount,
    hiddenImageCount,
  };
}

function parsePlainObject(value: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function parsePositiveLimit(obj: Record<string, unknown>): number | null {
  if (!Object.hasOwn(obj, "limit")) return DEFAULT_LIST_IMAGES_LIMIT;
  const raw = obj.limit;
  return typeof raw === "number" &&
    Number.isInteger(raw) &&
    raw >= 1 &&
    raw <= MAX_LIST_IMAGES_LIMIT
    ? raw
    : null;
}

function parseCursorField(
  obj: Record<string, unknown>,
): { offset: number; rawCursor?: string } | null {
  if (!Object.hasOwn(obj, "cursor")) return { offset: 0 };
  const raw = obj.cursor;
  if (typeof raw !== "string") return null;
  if (CURSOR_RE.test(raw)) return { offset: Number(raw), rawCursor: raw };
  if (raw.startsWith(SCOPED_CURSOR_PREFIX) && raw.length <= 512) {
    return { offset: 0, rawCursor: raw };
  }
  return null;
}

/**
 * Strictly parses `list_entity_images` JSON arguments, rejecting unknown keys,
 * empty/oversized IDs, out-of-range limits, or malformed pagination cursors.
 */
export function parseListEntityImagesArgs(
  value: string,
): ListEntityImagesRequest | null {
  const obj = parsePlainObject(value);
  if (!obj || Object.keys(obj).some((key) => !ALLOWED_KEYS.has(key))) {
    return null;
  }
  const rawId = obj.id;
  if (
    typeof rawId !== "string" ||
    !rawId.trim() ||
    rawId.length > MAX_ENTITY_ID_CHARS
  ) {
    return null;
  }
  const limit = parsePositiveLimit(obj);
  const cursor = parseCursorField(obj);
  return limit !== null && cursor !== null
    ? {
        id: rawId,
        limit,
        offset: cursor.offset,
        ...(cursor.rawCursor !== undefined
          ? { rawCursor: cursor.rawCursor }
          : {}),
      }
    : null;
}

export function computeEntityImagesCursorFingerprint(
  entityId: string,
): Promise<string> {
  return computeCursorFingerprint(entityId);
}

export async function resolveEntityImagesCursor(
  args: ListEntityImagesRequest,
  options?: { vaultId?: string; scoped?: boolean },
): Promise<
  | { ok: true; offset: number; fp?: string }
  | { ok: false; errorCode: "invalid_cursor" }
> {
  const isScoped = Boolean(options?.scoped);
  if (!isScoped && args.rawCursor === undefined) {
    return { ok: true, offset: args.offset };
  }
  if (
    !isScoped &&
    args.rawCursor !== undefined &&
    !args.rawCursor.startsWith(SCOPED_CURSOR_PREFIX)
  ) {
    return { ok: true, offset: args.offset };
  }
  const vaultId = options?.vaultId;
  if (!vaultId) return { ok: false, errorCode: "invalid_cursor" };
  const fp = await computeEntityImagesCursorFingerprint(args.id);
  if (args.rawCursor === undefined) return { ok: true, offset: 0, fp };
  const decoded = decodeScopedCursor(
    args.rawCursor,
    vaultId,
    "list_entity_images",
    fp,
  );
  return decoded.ok ? { ok: true, offset: decoded.offset, fp } : decoded;
}

export interface EntityImagesPageScope {
  vaultId: string;
  fp: string;
  includeVaultId?: boolean;
  scopedRevision?: boolean;
}

/**
 * Formats one bounded page of safe entity image metadata within `maxReplyChars - 200`
 * measured after double JSON serialisation, preserving `imageRevision` and secrecy flags.
 */
export async function formatListEntityImagesPage(
  entity: EntityImageDiscoverySource,
  args: { limit: number; offset: number },
  maxReplyChars = MAX_REPLY_CHARS,
  scope?: EntityImagesPageScope,
): Promise<string> {
  const resolved = resolveEntityImages(entity);
  const total = resolved.length;
  const primaryImageId = resolved.find((img) => img.isPrimary)?.id ?? null;
  const imageRevision =
    scope?.scopedRevision && scope.vaultId
      ? await computeScopedImageRevision(scope.vaultId, entity)
      : await computeImageRevision(entity);
  const { limit, offset } = args;
  const vaultField =
    scope?.includeVaultId && scope.vaultId ? { vaultId: scope.vaultId } : {};
  const encodeCursor = (nextOffset: number) =>
    scope
      ? encodeScopedCursor({
          v: 2,
          vaultId: scope.vaultId,
          tool: "list_entity_images",
          offset: nextOffset,
          fp: scope.fp,
        })
      : String(nextOffset);

  if (offset >= total || limit <= 0) {
    const empty: ListEntityImagesResponse = {
      ...vaultField,
      entityId: entity.id,
      imageRevision,
      total,
      truncated: false,
      primaryImageId,
      images: [],
    };
    return JSON.stringify(empty);
  }

  const budget = Math.max(0, maxReplyChars - 200);
  const end = Math.min(total, offset + limit);
  const maxCursor = encodeCursor(end);
  const envelopeOverhead = JSON.stringify(
    JSON.stringify({
      ...vaultField,
      entityId: entity.id,
      imageRevision,
      total,
      truncated: true,
      nextCursor: maxCursor,
      primaryImageId,
      images: [],
    }),
  ).length;

  let running = envelopeOverhead;
  let brokeOnBudget = false;
  const page: SafeEntityImageMetadata[] = [];

  for (let i = offset; i < end; i++) {
    const resolvedItem = resolved[i];
    const hiddenFromPlayers =
      entity.hidden ||
      resolvedItem.visibility === "hidden" ||
      isPrivateImagePath(resolvedItem.image);
    const projected = projectSafeEntityImageMetadata(resolvedItem, {
      isPrimary: resolvedItem.isPrimary,
      hiddenFromPlayers,
      includeSourceSha256: true,
    });
    const itemDoubleLen = JSON.stringify(JSON.stringify(projected)).length - 2;
    const comma = page.length > 0 ? 1 : 0;
    if (running + comma + itemDoubleLen > budget) {
      brokeOnBudget = true;
      break;
    }
    running += comma + itemDoubleLen;
    page.push(projected);
  }

  const nextOffset = offset + page.length;
  const truncated = nextOffset < total && !(brokeOnBudget && page.length === 0);
  const response: ListEntityImagesResponse = {
    ...vaultField,
    entityId: entity.id,
    imageRevision,
    total,
    truncated,
    ...(truncated ? { nextCursor: encodeCursor(nextOffset) } : {}),
    primaryImageId,
    images: page,
  };
  return JSON.stringify(response);
}
