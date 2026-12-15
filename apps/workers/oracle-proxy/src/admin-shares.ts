import {
  AdminShareListItemSchema,
  AdminSharesQuerySchema,
  type AdminShareListItem,
} from "../../../../packages/schema/src/admin-moderation";
import { fail, withAudit, type AdminArtworkEnv } from "./admin-artwork-http";
import { appendAuditEntry } from "./admin-audit";
import type { D1DatabaseLike } from "./answer-aggregates";
import { json } from "./cloud-backup-http";
import {
  getGeneratorShareKey,
  normalizeShareTitleSearch,
} from "./generator-shares";

/**
 * Operator moderation of public generator result shares (#5985).
 * The router has already checked `CLOUD_BACKUP_ADMIN_TOKEN`.
 */

const SHARE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const MAX_SHARE_ID_LENGTH = 256;

interface AdminShareRow {
  share_id: string;
  generator_id: string;
  title: string;
  theme: string | null;
  created_at: string;
  revoked_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function getDb(
  request: Request,
  env: AdminArtworkEnv,
): D1DatabaseLike | Response {
  return (
    env.ANSWER_AGGREGATES ?? fail(request, "Database unavailable", 503, env)
  );
}

function parseQuery(searchParams: URLSearchParams) {
  const raw: Record<string, string> = {};
  for (const key of ["status", "generatorId", "q", "cursor", "limit"]) {
    const value = searchParams.get(key);
    if (value !== null && value.trim() !== "") raw[key] = value;
  }
  return AdminSharesQuerySchema.safeParse(raw);
}

function parseCursor(
  cursor: string,
): { createdAt: string; shareId: string } | null {
  const parts = cursor.split("|");
  if (parts.length !== 2) return null;
  const [createdAt, shareId] = parts;
  if (
    !createdAt ||
    !shareId ||
    shareId.length > MAX_SHARE_ID_LENGTH ||
    !SHARE_ID_PATTERN.test(shareId)
  ) {
    return null;
  }
  if (!AdminShareListItemSchema.shape.createdAt.safeParse(createdAt).success) {
    return null;
  }
  return { createdAt, shareId };
}

function toListItem(row: AdminShareRow): AdminShareListItem {
  return {
    shareId: row.share_id,
    generatorId: row.generator_id,
    title: row.title,
    theme: row.theme ?? null,
    createdAt: row.created_at,
    revokedAt: row.revoked_at ?? null,
    viewCount: Number(row.view_count ?? 0),
    lastViewedAt: row.last_viewed_at ?? null,
    status: row.revoked_at ? "revoked" : "active",
  };
}

/** GET /api/admin/shares */
export async function handleAdminSharesList(
  request: Request,
  env: AdminArtworkEnv,
): Promise<Response> {
  const db = getDb(request, env);
  if (db instanceof Response) return db;

  const parsed = parseQuery(new URL(request.url).searchParams);
  if (!parsed.success)
    return fail(request, "Invalid query parameters", 400, env);

  const { status, generatorId, q, cursor, limit } = parsed.data;
  const clauses: string[] = [];
  const bindings: unknown[] = [];

  if (status === "active") clauses.push("revoked_at IS NULL");
  else if (status === "revoked") clauses.push("revoked_at IS NOT NULL");

  if (generatorId) {
    clauses.push("generator_id = ?");
    bindings.push(generatorId);
  }
  if (q) {
    const folded = normalizeShareTitleSearch(q);
    const pattern = `%${escapeLike(folded)}%`;
    clauses.push(
      "(title_search LIKE ? ESCAPE '\\' OR LOWER(share_id) LIKE ? ESCAPE '\\')",
    );
    bindings.push(pattern, pattern);
  }
  if (cursor) {
    const decoded = parseCursor(cursor);
    if (!decoded) return fail(request, "Invalid cursor", 400, env);
    clauses.push("((created_at < ?) OR (created_at = ? AND share_id < ?))");
    bindings.push(decoded.createdAt, decoded.createdAt, decoded.shareId);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const { results } = await db
    .prepare(
      `SELECT share_id, generator_id, title, theme, created_at, revoked_at, view_count, last_viewed_at
       FROM generator_shares
       ${whereSql}
       ORDER BY created_at DESC, share_id DESC
       LIMIT ?`,
    )
    .bind(...bindings, limit + 1)
    .all<AdminShareRow>();

  const hasMore = results.length > limit;
  const page = hasMore ? results.slice(0, limit) : results;
  const last = hasMore ? page[page.length - 1] : undefined;
  return json(
    request,
    {
      items: page.map(toListItem),
      cursor: last ? `${last.created_at}|${last.share_id}` : null,
    },
    200,
    {},
    env,
  );
}

/** DELETE /api/admin/shares/{shareId} */
export async function handleAdminShareDelete(
  request: Request,
  env: AdminArtworkEnv,
  shareId: string,
): Promise<Response> {
  if (
    !shareId ||
    shareId.length > MAX_SHARE_ID_LENGTH ||
    !SHARE_ID_PATTERN.test(shareId)
  ) {
    return fail(request, "Not found", 404, env);
  }

  const db = getDb(request, env);
  if (db instanceof Response) return db;

  const { results } = await db
    .prepare(
      "SELECT share_id, revoked_at FROM generator_shares WHERE share_id = ?1 LIMIT 1",
    )
    .bind(shareId)
    .all<{ share_id: string; revoked_at: string | null }>();

  const existing = results[0];
  if (existing) {
    if (existing.revoked_at !== null && existing.revoked_at !== undefined) {
      return json(
        request,
        {
          revoked: true,
          alreadyRevoked: true,
          revokedAt: existing.revoked_at,
          source: "d1",
        },
        200,
        {},
        env,
      );
    }

    const revokedAt = new Date().toISOString();
    const updateRes = (await db
      .prepare(
        "UPDATE generator_shares SET revoked_at = ?1 WHERE share_id = ?2 AND revoked_at IS NULL",
      )
      .bind(revokedAt, shareId)
      .run()) as { meta?: { changes?: number } } | undefined;

    if (updateRes?.meta?.changes === 0) {
      const reloaded = await db
        .prepare(
          "SELECT revoked_at FROM generator_shares WHERE share_id = ?1 LIMIT 1",
        )
        .bind(shareId)
        .all<{ revoked_at: string | null }>();
      return json(
        request,
        {
          revoked: true,
          alreadyRevoked: true,
          revokedAt: reloaded.results[0]?.revoked_at ?? revokedAt,
          source: "d1",
        },
        200,
        {},
        env,
      );
    }

    const audited = await appendAuditEntry(env, {
      action: "share.revoke",
      target: { kind: "share", id: shareId },
    });
    return withAudit(
      request,
      { revoked: true, alreadyRevoked: false, revokedAt, source: "d1" },
      audited,
      env,
    );
  }

  const key = getGeneratorShareKey(shareId);
  if (!(await env.BUCKET?.head(key)))
    return fail(request, "Not found", 404, env);

  await env.BUCKET.delete(key);
  const audited = await appendAuditEntry(env, {
    action: "share.revoke",
    target: { kind: "share", id: shareId },
  });
  return withAudit(
    request,
    { revoked: true, alreadyRevoked: false, revokedAt: null, source: "r2" },
    audited,
    env,
  );
}
