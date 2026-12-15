import { NON_CUE_META_LABELS } from "@codex/adventure-artwork-engine/cues";
import {
  AdminArtworkAliasUpsertSchema,
  ArtworkCueSlugSchema,
  normalizeAdminActor,
} from "../../../../packages/schema/src/admin-artwork";
import {
  fail,
  readJson,
  withAudit,
  type AdminArtworkEnv,
} from "./admin-artwork-http";
import { appendAuditEntry } from "./admin-audit";
import type { D1DatabaseLike } from "./answer-aggregates";
import { json } from "./cloud-backup-http";

/**
 * Admin artwork cue alias management (#5991):
 *   GET    /api/admin/artwork/aliases
 *   PUT    /api/admin/artwork/aliases
 *   DELETE /api/admin/artwork/aliases/:alias
 *
 * The router has already checked the admin token.
 */

const MAX_BODY_BYTES = 2048;

interface AliasRow {
  alias: string;
  canonical_cue: string;
  updated_at: string;
  updated_by: string | null;
}

function getDb(
  request: Request,
  env: AdminArtworkEnv,
): D1DatabaseLike | Response {
  return (
    env.ANSWER_AGGREGATES ?? fail(request, "Database unavailable", 503, env)
  );
}

function formatAliasRow(row: AliasRow) {
  return {
    alias: row.alias,
    canonicalCue: row.canonical_cue,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by ?? null,
  };
}

function decodeAliasParam(rawAlias: string): string | null {
  try {
    return decodeURIComponent(rawAlias);
  } catch {
    return null;
  }
}

function dbChanges(result: unknown): number | null {
  const changes = (result as { meta?: { changes?: unknown } } | null)?.meta
    ?.changes;
  return typeof changes === "number" ? changes : null;
}

/** GET /api/admin/artwork/aliases */
export async function handleAdminArtworkAliasesList(
  request: Request,
  env: AdminArtworkEnv,
): Promise<Response> {
  const db = getDb(request, env);
  if (db instanceof Response) return db;

  const { results } = await db
    .prepare(
      `SELECT alias, canonical_cue, updated_at, updated_by
       FROM artwork_cue_aliases
       ORDER BY alias ASC`,
    )
    .bind()
    .all<AliasRow>();

  return json(request, { items: results.map(formatAliasRow) }, 200, {}, env);
}

/** PUT /api/admin/artwork/aliases */
export async function handleAdminArtworkAliasPut(
  request: Request,
  env: AdminArtworkEnv,
): Promise<Response> {
  const db = getDb(request, env);
  if (db instanceof Response) return db;

  const body = await readJson(request, MAX_BODY_BYTES);
  if ("error" in body) {
    return fail(
      request,
      body.error === "too-large" ? "Request too large" : "Invalid JSON",
      body.error === "too-large" ? 413 : 400,
      env,
    );
  }

  const parsed = AdminArtworkAliasUpsertSchema.safeParse(body.value);
  if (!parsed.success) {
    return fail(
      request,
      parsed.error.issues[0]?.message ?? "Invalid cue alias",
      400,
      env,
    );
  }

  const { alias, canonicalCue, reviewer } = parsed.data;
  if (NON_CUE_META_LABELS.has(canonicalCue)) {
    return fail(request, "Canonical cue cannot be a meta label", 400, env);
  }

  const updatedAt = new Date().toISOString();
  const actor = normalizeAdminActor(
    reviewer,
    request.headers.get("X-Admin-Actor"),
  );

  await db
    .prepare(
      `INSERT INTO artwork_cue_aliases (alias, canonical_cue, updated_at, updated_by)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(alias) DO UPDATE SET
         canonical_cue = excluded.canonical_cue,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`,
    )
    .bind(alias, canonicalCue, updatedAt, actor ?? null)
    .run();

  const audited = await appendAuditEntry(env, {
    action: "artwork.alias",
    target: { kind: "artwork", id: `alias:${alias}` },
    ...(actor ? { actor } : {}),
  });

  return withAudit(
    request,
    {
      ok: true,
      item: {
        alias,
        canonicalCue,
        updatedAt,
        updatedBy: actor ?? null,
      },
    },
    audited,
    env,
  );
}

/** DELETE /api/admin/artwork/aliases/:alias */
export async function handleAdminArtworkAliasDelete(
  request: Request,
  env: AdminArtworkEnv,
  rawAlias: string,
): Promise<Response> {
  const decoded = decodeAliasParam(rawAlias);
  if (decoded === null || !ArtworkCueSlugSchema.safeParse(decoded).success) {
    return fail(request, "Invalid cue alias", 400, env);
  }

  const db = getDb(request, env);
  if (db instanceof Response) return db;

  const existing = await db
    .prepare("SELECT alias FROM artwork_cue_aliases WHERE alias = ?")
    .bind(decoded)
    .all<{ alias: string }>();
  if (!existing.results.length) {
    return fail(request, "Cue alias not found", 404, env);
  }

  const res = await db
    .prepare("DELETE FROM artwork_cue_aliases WHERE alias = ?")
    .bind(decoded)
    .run();
  if (dbChanges(res) === 0) {
    return fail(request, "Cue alias not found", 404, env);
  }

  const actor = normalizeAdminActor(request.headers.get("X-Admin-Actor"));
  const audited = await appendAuditEntry(env, {
    action: "artwork.alias",
    target: { kind: "artwork", id: `alias:${decoded}` },
    ...(actor ? { actor } : {}),
  });

  return withAudit(request, { ok: true, alias: decoded }, audited, env);
}
