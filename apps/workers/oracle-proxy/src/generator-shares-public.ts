import {
  PublicShareGalleryItemSchema,
  PublicShareGalleryQuerySchema,
  type PublicShareGalleryItem,
} from "../../../../packages/schema/src/generator-share";
import { expandGeneratorShareThemeFilter } from "../../../../packages/schema/src/generator-share-themes";
import type { D1DatabaseLike } from "./answer-aggregates";
import type { ExecutionContextLike } from "./generator-shares-storage";

interface PublicGalleryEnv {
  ANSWER_AGGREGATES?: D1DatabaseLike;
}

interface PublicGalleryRow {
  share_id: string;
  generator_id: string;
  title: string;
  metadata_json: string;
  created_at: string;
  view_count: number;
  featured: number;
}

const SHARE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const MAX_SHARE_ID_LENGTH = 256;

function escapeShareLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function normalizeShareTitleSearch(value: string): string {
  return value.normalize("NFC").toLowerCase();
}

export function appendShareFilterConditions(
  filters: { generatorId?: string; theme?: string; q?: string },
  clauses: string[],
  bindings: unknown[],
): void {
  if (filters.generatorId) {
    clauses.push("generator_id = ?");
    bindings.push(filters.generatorId);
  }
  if (filters.theme) {
    const aliases = expandGeneratorShareThemeFilter(filters.theme);
    if (aliases.length > 0) {
      clauses.push(`LOWER(theme) IN (${aliases.map(() => "?").join(", ")})`);
      bindings.push(...aliases);
    }
  }
  if (filters.q) {
    const pattern = `%${escapeShareLike(normalizeShareTitleSearch(filters.q))}%`;
    clauses.push(
      "(title_search LIKE ? ESCAPE '\\' OR LOWER(share_id) LIKE ? ESCAPE '\\')",
    );
    bindings.push(pattern, pattern);
  }
}

function appendGalleryCursorCondition(
  cursor: string,
  clauses: string[],
  bindings: unknown[],
): boolean {
  const decoded = parseCursor(cursor);
  if (!decoded) return false;
  clauses.push(
    "((featured < ?) OR (featured = ? AND created_at < ?) OR (featured = ? AND created_at = ? AND share_id < ?))",
  );
  bindings.push(
    decoded.featured,
    decoded.featured,
    decoded.createdAt,
    decoded.featured,
    decoded.createdAt,
    decoded.shareId,
  );
  return true;
}

function galleryError(
  request: Request,
  message: string,
  status: number,
): Response {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: {
      "Access-Control-Allow-Origin": request.headers.get("Origin") || "*",
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function parseQuery(searchParams: URLSearchParams) {
  const raw: Record<string, string> = {};
  for (const key of ["generatorId", "theme", "q", "cursor", "limit"]) {
    const value = searchParams.get(key);
    if (value !== null && value.trim() !== "") raw[key] = value;
  }
  return PublicShareGalleryQuerySchema.safeParse(raw);
}

function parseCursor(
  cursor: string,
): { featured: number; createdAt: string; shareId: string } | null {
  const parts = cursor.split("|");
  if (parts.length !== 3) return null;
  const [featuredBit, createdAt, shareId] = parts;
  if (featuredBit !== "0" && featuredBit !== "1") return null;
  if (
    !createdAt ||
    !shareId ||
    shareId.length > MAX_SHARE_ID_LENGTH ||
    !SHARE_ID_PATTERN.test(shareId)
  ) {
    return null;
  }
  if (
    !PublicShareGalleryItemSchema.shape.createdAt.safeParse(createdAt).success
  ) {
    return null;
  }
  return { featured: Number(featuredBit), createdAt, shareId };
}

function toGalleryItem(row: PublicGalleryRow): PublicShareGalleryItem | null {
  try {
    const parsed = PublicShareGalleryItemSchema.safeParse({
      shareId: row.share_id,
      generatorId: row.generator_id,
      title: row.title,
      createdAt: row.created_at,
      viewCount: Number(row.view_count ?? 0),
      featured: Boolean(row.featured),
      metadata: JSON.parse(row.metadata_json),
    });
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const MAX_GALLERY_SCAN_BATCHES = 5;

function encodeCursor(row: PublicGalleryRow): string {
  return `${row.featured ? 1 : 0}|${row.created_at}|${row.share_id}`;
}

async function queryPublicGalleryBatch(
  db: D1DatabaseLike,
  baseClauses: string[],
  baseBindings: unknown[],
  cursor: string | null,
  batchLimit: number,
): Promise<{
  items: PublicShareGalleryItem[];
  nextCursor: string | null;
}> {
  const clauses = [...baseClauses];
  const bindings = [...baseBindings];
  if (cursor && !appendGalleryCursorCondition(cursor, clauses, bindings)) {
    return { items: [], nextCursor: null };
  }

  const { results } = await db
    .prepare(
      `SELECT share_id, generator_id, title, metadata_json, created_at, view_count, featured
       FROM generator_shares
       WHERE ${clauses.join(" AND ")}
       ORDER BY featured DESC, created_at DESC, share_id DESC
       LIMIT ?`,
    )
    .bind(...bindings, batchLimit + 1)
    .all<PublicGalleryRow>();

  const hasMore = results.length > batchLimit;
  const page = hasMore ? results.slice(0, batchLimit) : results;
  const items = page
    .map(toGalleryItem)
    .filter((item): item is PublicShareGalleryItem => item !== null);
  const last = hasMore ? page[page.length - 1] : undefined;

  return {
    items,
    nextCursor: last ? encodeCursor(last) : null,
  };
}

/**
 * GET /api/generator-shares/public — paginated, metadata-only public gallery.
 * Never returns `content`, `management_token_hash`, unlisted, hidden, or revoked rows.
 */
export async function handleListPublicGeneratorShares(
  request: Request,
  env: PublicGalleryEnv,
): Promise<Response> {
  const db = env.ANSWER_AGGREGATES;
  if (!db) {
    return galleryError(request, "Share storage is not configured", 500);
  }

  const parsed = parseQuery(new URL(request.url).searchParams);
  if (!parsed.success) {
    return galleryError(request, "Invalid query parameters", 400);
  }

  const { generatorId, theme, q, cursor, limit } = parsed.data;
  const baseClauses: string[] = [
    "revoked_at IS NULL",
    "is_public = 1",
    "moderation_status = 'approved'",
  ];
  const baseBindings: unknown[] = [];
  appendShareFilterConditions(
    { generatorId, theme, q },
    baseClauses,
    baseBindings,
  );

  if (cursor && !parseCursor(cursor)) {
    return galleryError(request, "Invalid cursor", 400);
  }

  try {
    const items: PublicShareGalleryItem[] = [];
    let scanCursor: string | null = cursor ?? null;

    for (let batch = 0; batch < MAX_GALLERY_SCAN_BATCHES; batch++) {
      const remaining = limit - items.length;
      const result = await queryPublicGalleryBatch(
        db,
        baseClauses,
        baseBindings,
        scanCursor,
        remaining,
      );
      items.push(...result.items);
      scanCursor = result.nextCursor;
      if (items.length >= limit || !scanCursor) break;
    }

    return new Response(
      JSON.stringify({
        items,
        cursor: scanCursor,
      }),
      {
        status: 200,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, follow",
        },
      },
    );
  } catch {
    return galleryError(request, "Share storage is unavailable", 500);
  }
}

interface PublicShareCountRow {
  generator_id: string;
  count: number;
}

const COUNTS_CACHE_CONTROL = "public, max-age=300";

async function queryPublicGeneratorShareCounts(
  request: Request,
  env: PublicGalleryEnv,
): Promise<Response> {
  const db = env.ANSWER_AGGREGATES;
  if (!db) {
    return galleryError(request, "Share storage is not configured", 500);
  }

  try {
    const { results } = await db
      .prepare(
        `SELECT generator_id, COUNT(*) AS count
         FROM generator_shares
         WHERE revoked_at IS NULL AND is_public = 1 AND moderation_status = 'approved'
         GROUP BY generator_id`,
      )
      .bind()
      .all<PublicShareCountRow>();

    const counts: Record<string, number> = Object.create(null);
    for (const row of results) {
      if (row.generator_id) {
        counts[row.generator_id] = Number(row.count ?? 0);
      }
    }

    return new Response(JSON.stringify({ counts }), {
      status: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json",
        "Cache-Control": COUNTS_CACHE_CONTROL,
        "X-Robots-Tag": "noindex, follow",
      },
    });
  } catch {
    return galleryError(request, "Share storage is unavailable", 500);
  }
}

/**
 * GET /api/generator-shares/public/counts — edge-cached aggregate count of
 * public approved non-revoked shares per generator_id.
 */
export async function handlePublicGeneratorShareCounts(
  request: Request,
  env: PublicGalleryEnv,
  ctx?: ExecutionContextLike,
): Promise<Response> {
  let cache: Cache | undefined;
  let cacheKey: Request | undefined;
  try {
    if (typeof caches !== "undefined") {
      cache = (caches as unknown as { default?: Cache }).default;
      if (cache) {
        // Canonicalize the cache key so arbitrary query strings cannot bypass the edge cache.
        const cacheUrl = new URL(
          "/api/generator-shares/public/counts",
          request.url,
        );
        cacheUrl.search = "";
        cacheKey = new Request(cacheUrl.toString(), { method: "GET" });
        const cached = await cache.match(cacheKey);
        if (cached) return cached;
      }
    }
  } catch {
    cache = undefined;
  }

  const response = await queryPublicGeneratorShareCounts(request, env);
  if (cache && cacheKey && response.ok) {
    try {
      const putPromise = cache.put(cacheKey, response.clone());
      if (ctx?.waitUntil) {
        ctx.waitUntil(putPromise);
      } else {
        await putPromise;
      }
    } catch {
      // Cache write failure should not prevent returning fresh counts.
    }
  }
  return response;
}
