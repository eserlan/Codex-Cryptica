import {
  AdminShareListItemSchema,
  AdminShareModerationPatchSchema,
  AdminSharesQuerySchema,
  type AdminAuditAction,
  type AdminShareListItem,
  type AdminShareModerationPatch,
  type AdminSharesQuery,
} from "../../../../packages/schema/src/admin-moderation";
import {
  MAX_GENERATOR_SHARE_ID_LENGTH,
  type ShareModerationStatus,
} from "../../../../packages/schema/src/generator-share";
import { fail, withAudit, type AdminArtworkEnv } from "./admin-artwork-http";
import { appendAuditEntry } from "./admin-audit";
import type { D1DatabaseLike } from "./answer-aggregates";
import { json } from "./cloud-backup-http";
import { getGeneratorShareKey } from "./generator-shares";
import { appendShareFilterConditions } from "./generator-shares-public";
import { systemClock, type Clock } from "./runtime";

/**
 * Operator moderation of public generator result shares (#5985).
 * The router has already checked `CLOUD_BACKUP_ADMIN_TOKEN`.
 */

const SHARE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

interface AdminShareRow {
  share_id: string;
  generator_id: string;
  title: string;
  theme: string | null;
  created_at: string;
  revoked_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
  is_public: number;
  moderation_status: ShareModerationStatus;
  featured: number;
  moderated_at: string | null;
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
  for (const key of [
    "status",
    "visibility",
    "generatorId",
    "theme",
    "q",
    "cursor",
    "limit",
  ]) {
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
    shareId.length > MAX_GENERATOR_SHARE_ID_LENGTH ||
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
    isPublic: Boolean(row.is_public),
    moderationStatus: row.moderation_status ?? "none",
    featured: Boolean(row.featured),
    moderatedAt: row.moderated_at ?? null,
  };
}

const VISIBILITY_CLAUSES: Record<string, string | undefined> = {
  public: "revoked_at IS NULL AND is_public = 1",
  unlisted: "revoked_at IS NULL AND is_public = 0",
  pending: "revoked_at IS NULL AND moderation_status = 'pending'",
  approved: "revoked_at IS NULL AND moderation_status = 'approved'",
  hidden: "revoked_at IS NULL AND moderation_status = 'hidden'",
  featured: "revoked_at IS NULL AND featured = 1",
};

function resolveAdminShareTarget(
  request: Request,
  env: AdminArtworkEnv,
  shareId: string,
): D1DatabaseLike | Response {
  if (
    !shareId ||
    shareId.length > MAX_GENERATOR_SHARE_ID_LENGTH ||
    !SHARE_ID_PATTERN.test(shareId)
  ) {
    return fail(request, "Not found", 404, env);
  }
  return getDb(request, env);
}

function buildAdminSharesFilter(
  query: AdminSharesQuery,
): { whereSql: string; bindings: unknown[] } | null {
  const clauses: string[] = [];
  const bindings: unknown[] = [];

  if (query.status === "active") clauses.push("revoked_at IS NULL");
  else if (query.status === "revoked") clauses.push("revoked_at IS NOT NULL");

  const visibilityClause = VISIBILITY_CLAUSES[query.visibility];
  if (visibilityClause) clauses.push(visibilityClause);

  appendShareFilterConditions(query, clauses, bindings);

  if (query.cursor) {
    const decoded = parseCursor(query.cursor);
    if (!decoded) return null;
    clauses.push("((created_at < ?) OR (created_at = ? AND share_id < ?))");
    bindings.push(decoded.createdAt, decoded.createdAt, decoded.shareId);
  }

  return {
    whereSql: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
    bindings,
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

  const built = buildAdminSharesFilter(parsed.data);
  if (!built) return fail(request, "Invalid cursor", 400, env);

  const { limit } = parsed.data;
  const { results } = await db
    .prepare(
      `SELECT share_id, generator_id, title, theme, created_at, revoked_at, view_count, last_viewed_at,
              is_public, moderation_status, featured, moderated_at
       FROM generator_shares
       ${built.whereSql}
       ORDER BY created_at DESC, share_id DESC
       LIMIT ?`,
    )
    .bind(...built.bindings, limit + 1)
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
  clock: Clock = systemClock,
): Promise<Response> {
  const db = resolveAdminShareTarget(request, env, shareId);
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

    const revokedAt = new Date(clock.now()).toISOString();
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

interface ModerationRow {
  share_id: string;
  revoked_at: string | null;
  is_public: number;
  moderation_status: ShareModerationStatus;
  featured: number;
  moderated_at: string | null;
}

function buildPartialModerationUpdate(
  shareId: string,
  patch: AdminShareModerationPatch,
  moderatedAt: string,
) {
  const setClauses: string[] = [];
  const bindings: unknown[] = [];
  const actions: AdminAuditAction[] = [];

  if (patch.moderationStatus !== undefined) {
    setClauses.push("moderation_status = ?");
    bindings.push(patch.moderationStatus);
    actions.push(
      patch.moderationStatus === "approved" ? "share.approve" : "share.hide",
    );
  }
  if (patch.featured !== undefined) {
    setClauses.push("featured = ?");
    bindings.push(patch.featured ? 1 : 0);
    actions.push(patch.featured ? "share.feature" : "share.unfeature");
  }

  setClauses.push("moderated_at = ?");
  bindings.push(moderatedAt, shareId);

  return {
    sql: `UPDATE generator_shares SET ${setClauses.join(", ")} WHERE share_id = ? AND revoked_at IS NULL`,
    bindings,
    actions,
  };
}

async function loadModerationRow(
  db: D1DatabaseLike,
  shareId: string,
): Promise<ModerationRow | undefined> {
  const { results } = await db
    .prepare(
      `SELECT share_id, revoked_at, is_public, moderation_status, featured, moderated_at
       FROM generator_shares
       WHERE share_id = ?1
       LIMIT 1`,
    )
    .bind(shareId)
    .all<ModerationRow>();
  return results[0];
}

async function recordModerationAudits(
  env: AdminArtworkEnv,
  shareId: string,
  actions: AdminAuditAction[],
): Promise<boolean> {
  let auditOk = true;
  for (const action of actions) {
    const audited = await appendAuditEntry(env, {
      action,
      target: { kind: "share", id: shareId },
    });
    if (!audited) auditOk = false;
  }
  return auditOk;
}

/** PATCH /api/admin/shares/{shareId} */
export async function handleAdminShareModerate(
  request: Request,
  env: AdminArtworkEnv,
  shareId: string,
): Promise<Response> {
  const db = resolveAdminShareTarget(request, env, shareId);
  if (db instanceof Response) return db;

  let patch: AdminShareModerationPatch;
  try {
    patch = AdminShareModerationPatchSchema.parse(await request.json());
  } catch {
    return fail(request, "Invalid moderation payload", 400, env);
  }

  const existing = await loadModerationRow(db, shareId);
  if (!existing) return fail(request, "Not found", 404, env);
  if (existing.revoked_at !== null && existing.revoked_at !== undefined) {
    return fail(request, "Cannot moderate a revoked share", 409, env);
  }

  const moderatedAt = new Date().toISOString();
  const { sql, bindings, actions } = buildPartialModerationUpdate(
    shareId,
    patch,
    moderatedAt,
  );
  const updateRes = (await db
    .prepare(sql)
    .bind(...bindings)
    .run()) as { meta?: { changes?: number } } | undefined;

  if (updateRes?.meta?.changes === 0) {
    return fail(request, "Cannot moderate a revoked share", 409, env);
  }

  const committed = (await loadModerationRow(db, shareId)) ?? existing;
  const auditOk = await recordModerationAudits(env, shareId, actions);
  return withAudit(
    request,
    {
      shareId,
      isPublic: Boolean(committed.is_public),
      moderationStatus: committed.moderation_status ?? "none",
      featured: Boolean(committed.featured),
      moderatedAt: committed.moderated_at ?? moderatedAt,
    },
    auditOk,
    env,
  );
}
