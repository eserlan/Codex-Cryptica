import {
  ARTWORK_GAP_TYPES,
  ARTWORK_GENRES,
  ArtworkGapStatusUpdateSchema,
  GAP_ENVIRONMENTS,
  GAP_OUTCOMES,
  GAP_STATUSES,
  type IdentityHints,
} from "@codex/adventure-artwork-engine/gaps-contract";
import { normalizeAdminActor } from "../../../../packages/schema/src/admin-artwork";
import { fail, readJson, type AdminArtworkEnv } from "./admin-artwork-http";
import { appendAuditEntry } from "./admin-audit";
import type { D1DatabaseLike } from "./answer-aggregates";
import { json } from "./cloud-backup-http";

/**
 * Admin artwork gap inbox (`GET /api/admin/artwork/gaps`,
 * `PATCH /api/admin/artwork/gaps/{gapKey}`, #5977).
 * The router has already checked the admin token.
 */

const GAP_KEY_PATTERN = /^[a-f0-9]{64}$/;
const MAX_PATCH_BYTES = 2048;
const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 500;

interface GapRow {
  gap_key: string;
  environment: string;
  genre: string;
  type: string;
  requested_cues: string;
  demographic_cues: string;
  feature_cues: string;
  setting_cues: string;
  mood_cues: string;
  time_cues: string;
  matched_asset_id: string | null;
  outcome: string;
  identity_hints: string | null;
  status: string;
  hits: number;
  first_seen_at: string;
  last_seen_at: string;
}

interface TotalsRow {
  open_count: number | null;
  open_hits: number | null;
}

function parseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function parseHints(raw: string | null): IdentityHints | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as IdentityHints)
      : null;
  } catch {
    return null;
  }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function parseEnumFilter<T extends string>(
  raw: string | null,
  allowed: readonly T[],
): T | null | "invalid" {
  if (!raw || raw === "all") return null;
  return allowed.includes(raw as T) ? (raw as T) : "invalid";
}

function parseLimit(raw: string | null): number | "invalid" {
  if (raw === null || raw === "") return DEFAULT_LIMIT;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
    return "invalid";
  }
  return parsed;
}

const GAP_ENUM_FILTERS: readonly {
  readonly param: string;
  readonly column: string;
  readonly allowed: readonly string[];
  readonly defaultValue?: string;
}[] = [
  {
    param: "status",
    column: "status",
    allowed: GAP_STATUSES,
    defaultValue: "open",
  },
  { param: "type", column: "type", allowed: ARTWORK_GAP_TYPES },
  { param: "genre", column: "genre", allowed: ARTWORK_GENRES },
  { param: "outcome", column: "outcome", allowed: GAP_OUTCOMES },
  { param: "environment", column: "environment", allowed: GAP_ENVIRONMENTS },
];

function applySearchFilter(
  params: URLSearchParams,
  clauses: string[],
  bindings: unknown[],
): string | null {
  const queryText = params.get("q")?.trim().toLowerCase() ?? "";
  if (queryText.length > 64) return "Query too long";
  if (!queryText) return null;
  const pattern = `%${escapeLike(queryText)}%`;
  clauses.push(
    "(requested_cues LIKE ? ESCAPE '\\' OR feature_cues LIKE ? ESCAPE '\\' OR setting_cues LIKE ? ESCAPE '\\' OR mood_cues LIKE ? ESCAPE '\\' OR time_cues LIKE ? ESCAPE '\\' OR COALESCE(matched_asset_id, '') LIKE ? ESCAPE '\\')",
  );
  bindings.push(pattern, pattern, pattern, pattern, pattern, pattern);
  return null;
}

function buildWhereClause(
  params: URLSearchParams,
):
  | { whereSql: string; bindings: unknown[]; limit: number }
  | { error: string } {
  const clauses: string[] = [];
  const bindings: unknown[] = [];

  for (const spec of GAP_ENUM_FILTERS) {
    const value = parseEnumFilter(
      params.get(spec.param) ?? spec.defaultValue ?? null,
      spec.allowed,
    );
    if (value === "invalid") return { error: `Invalid ${spec.param} filter` };
    if (value) {
      clauses.push(`${spec.column} = ?`);
      bindings.push(value);
    }
  }

  const limit = parseLimit(params.get("limit"));
  if (limit === "invalid") return { error: "Invalid limit" };

  const searchError = applySearchFilter(params, clauses, bindings);
  if (searchError) return { error: searchError };

  return {
    whereSql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "",
    bindings,
    limit,
  };
}

function formatGapRow(row: GapRow) {
  return {
    gapKey: row.gap_key,
    environment: row.environment,
    genre: row.genre,
    type: row.type,
    requestedCues: parseJsonArray(row.requested_cues),
    demographicCues: parseJsonArray(row.demographic_cues),
    featureCues: parseJsonArray(row.feature_cues),
    settingCues: parseJsonArray(row.setting_cues),
    moodCues: parseJsonArray(row.mood_cues),
    timeCues: parseJsonArray(row.time_cues),
    matchedAssetId: row.matched_asset_id,
    outcome: row.outcome,
    identityHints: parseHints(row.identity_hints),
    status: row.status,
    hits: Number(row.hits),
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
  };
}

function getDb(
  request: Request,
  env: AdminArtworkEnv,
): D1DatabaseLike | Response {
  return (
    env.ANSWER_AGGREGATES ?? fail(request, "Database unavailable", 503, env)
  );
}

/** GET /api/admin/artwork/gaps */
export async function handleAdminArtworkGapsList(
  request: Request,
  env: AdminArtworkEnv,
): Promise<Response> {
  const db = getDb(request, env);
  if (db instanceof Response) return db;

  const url = new URL(request.url);
  const filter = buildWhereClause(url.searchParams);
  if ("error" in filter) {
    return fail(request, filter.error, 400, env);
  }

  const [{ results: rows }, { results: totalsRows }] = await Promise.all([
    db
      .prepare(
        `SELECT gap_key, environment, genre, type, requested_cues, demographic_cues,
                feature_cues, setting_cues, mood_cues, time_cues,
                matched_asset_id, outcome, identity_hints, status, hits,
                first_seen_at, last_seen_at
         FROM artwork_gaps
         ${filter.whereSql}
         ORDER BY hits DESC, last_seen_at DESC, gap_key ASC
         LIMIT ?`,
      )
      .bind(...filter.bindings, filter.limit)
      .all<GapRow>(),
    db
      .prepare(
        `SELECT COUNT(*) AS open_count, COALESCE(SUM(hits), 0) AS open_hits
         FROM artwork_gaps
         WHERE status = 'open'`,
      )
      .bind()
      .all<TotalsRow>(),
  ]);

  const totals = totalsRows[0];
  return json(
    request,
    {
      items: rows.map(formatGapRow),
      totals: {
        openCount: Number(totals?.open_count ?? 0),
        openHits: Number(totals?.open_hits ?? 0),
      },
    },
    200,
    {},
    env,
  );
}

/** PATCH /api/admin/artwork/gaps/{gapKey} */
export async function handleAdminArtworkGapUpdate(
  request: Request,
  env: AdminArtworkEnv,
  gapKey: string,
): Promise<Response> {
  if (!GAP_KEY_PATTERN.test(gapKey)) {
    return fail(request, "Invalid gap key", 400, env);
  }
  const db = getDb(request, env);
  if (db instanceof Response) return db;

  const body = await readJson(request, MAX_PATCH_BYTES);
  if ("error" in body) {
    return fail(
      request,
      body.error === "too-large" ? "Request too large" : "Invalid JSON",
      body.error === "too-large" ? 413 : 400,
      env,
    );
  }

  const parsed = ArtworkGapStatusUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    return fail(request, "Invalid gap status update", 400, env);
  }

  const existing = await db
    .prepare("SELECT gap_key FROM artwork_gaps WHERE gap_key = ?")
    .bind(gapKey)
    .all<{ gap_key: string }>();
  if (!existing.results.length) {
    return fail(request, "Gap not found", 404, env);
  }

  await db
    .prepare("UPDATE artwork_gaps SET status = ? WHERE gap_key = ?")
    .bind(parsed.data.status, gapKey)
    .run();

  const actor = normalizeAdminActor(
    parsed.data.reviewer,
    request.headers.get("X-Admin-Actor"),
  );
  const audited = await appendAuditEntry(env, {
    action: "artwork.gap-status",
    target: { kind: "artwork", id: `gap:${gapKey}` },
    ...(actor ? { actor } : {}),
  });

  return json(
    request,
    {
      ok: true,
      gapKey,
      status: parsed.data.status,
      ...(audited ? {} : { auditFailed: true }),
    },
    200,
    {},
    env,
  );
}
