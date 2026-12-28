import {
  computeImageRevision,
  isPrivateImagePath,
  projectSafeEntityImageMetadata,
  resolveEntityImages,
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
}

export interface ListEntityImagesResponse {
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

function parseCursorOffset(obj: Record<string, unknown>): number | null {
  if (!Object.hasOwn(obj, "cursor")) return 0;
  const raw = obj.cursor;
  return typeof raw === "string" && CURSOR_RE.test(raw) ? Number(raw) : null;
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
  const offset = parseCursorOffset(obj);
  return limit !== null && offset !== null
    ? { id: rawId, limit, offset }
    : null;
}

/**
 * Formats one bounded page of safe entity image metadata within `maxReplyChars - 200`
 * measured after double JSON serialisation, preserving `imageRevision` and secrecy flags.
 */
export async function formatListEntityImagesPage(
  entity: EntityImageDiscoverySource,
  args: { limit: number; offset: number },
  maxReplyChars = MAX_REPLY_CHARS,
): Promise<string> {
  const resolved = resolveEntityImages(entity);
  const total = resolved.length;
  const primaryImageId = resolved.find((img) => img.isPrimary)?.id ?? null;
  const imageRevision = await computeImageRevision(entity);
  const { limit, offset } = args;

  if (offset >= total || limit <= 0) {
    const empty: ListEntityImagesResponse = {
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
  const maxCursor = String(end);
  const envelopeOverhead = JSON.stringify(
    JSON.stringify({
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
    entityId: entity.id,
    imageRevision,
    total,
    truncated,
    ...(truncated ? { nextCursor: String(nextOffset) } : {}),
    primaryImageId,
    images: page,
  };
  return JSON.stringify(response);
}
