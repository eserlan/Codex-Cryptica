import { getCorsHeaders, isOriginAllowed } from "./cors";
import { enforcePublishRateLimit } from "./rate-limiting";
import type { D1DatabaseLike } from "./answer-aggregates";
import type { Env } from "./env";
// Public framework-free contract shared with the browser; do not duplicate the privacy allowlist.
import {
  ARTWORK_DEMAND_PROTOCOL,
  isCatalogueVersion,
  isMatcherVersion,
  isDemandType,
  isDemandGenre,
  isDemandStatus,
  publicArtworkIds,
  publicDemandCues,
  validPublicDemandSelection,
  type ArtworkDemandType,
  type ArtworkDemandGenre,
  type ArtworkDemandStatus,
  type VersionedArtworkDemand,
} from "@codex/adventure-artwork-engine/demand";
// Reviewed public seed only, needed to reject arbitrary/private asset IDs.
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";

type LegacyPayload = Omit<
  VersionedArtworkDemand,
  "catalogueVersion" | "matcherVersion" | "resolutionStatus"
>;
type ArtworkDemandPayload = LegacyPayload | VersionedArtworkDemand;

interface ArtworkDemandRow {
  signature: string;
  type: ArtworkDemandType;
  genre: ArtworkDemandGenre;
  known_cues: string;
  unmapped_cues: string;
  demographic_cues: string;
  matched_asset_id: string | null;
  hit_count: number;
  last_seen_at: string;
  catalogue_version: string | null;
  matcher_version: number | null;
  resolution_status: ArtworkDemandStatus | "legacy";
}

interface ArtworkDemandDeps {
  now?: () => string;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const PUBLIC_ASSET_IDS = publicArtworkIds(seedArtwork);
const LEGACY_KEYS = [
  "type",
  "genre",
  "knownCues",
  "unmappedCues",
  "demographicCues",
  "matchedAssetId",
];
const VERSION_KEYS = [
  ...LEGACY_KEYS,
  "catalogueVersion",
  "matcherVersion",
  "resolutionStatus",
];

function jsonResponse(
  request: Request,
  env: Env,
  body: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      Vary: "Origin",
      ...getCorsHeaders(request.headers, env),
    },
  });
}

/** Even old writers may only submit reviewed cues; historical unknown text is never reclassified. */
function sanitizeCueArray(
  raw: unknown,
  demographic = false,
  type?: ArtworkDemandType,
): string[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > (demographic ? 8 : 16)) return null;
  if (!raw.every((item): item is string => typeof item === "string"))
    return null;
  const normalized = [...new Set(raw.map((item) => item.trim().toLowerCase()))];
  const cues = publicDemandCues(normalized, demographic, type);
  return cues.length === normalized.length ? cues : null;
}

function parseMatch(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return undefined;
  return raw === "vault-custom" || PUBLIC_ASSET_IDS.has(raw) ? raw : undefined;
}

function parsePublicCues(
  record: Record<string, unknown>,
  type: ArtworkDemandType,
): Pick<
  LegacyPayload,
  "knownCues" | "unmappedCues" | "demographicCues"
> | null {
  const raw = record.unmappedCues;
  // Free-form labels and arbitrary text cannot be made anonymous by a regex.
  if (raw !== undefined && (!Array.isArray(raw) || raw.length)) return null;
  const knownCues = sanitizeCueArray(record.knownCues, false, type);
  const demographicCues = sanitizeCueArray(record.demographicCues, true, type);
  if (!knownCues || !demographicCues) return null;
  return { knownCues, unmappedCues: [], demographicCues };
}

function parseBase(record: Record<string, unknown>): LegacyPayload | null {
  if (!isDemandType(record.type) || !isDemandGenre(record.genre)) return null;
  const cues = parsePublicCues(record, record.type);
  const matchedAssetId = parseMatch(record.matchedAssetId);
  if (!cues || matchedAssetId === undefined) return null;
  if (
    !validPublicDemandSelection(
      record.type,
      cues.knownCues,
      cues.demographicCues,
      matchedAssetId,
    )
  )
    return null;
  return { type: record.type, genre: record.genre, ...cues, matchedAssetId };
}

function expectedResolutionStatus(
  matchedAssetId: string | null,
): ArtworkDemandStatus {
  if (matchedAssetId === null) return "no-match";
  return matchedAssetId === "vault-custom" ? "private" : "catalogue-match";
}

function parseVersioned(
  record: Record<string, unknown>,
  base: LegacyPayload,
): VersionedArtworkDemand | null {
  if (!VERSION_KEYS.every((key) => Object.hasOwn(record, key))) return null;
  if (
    !isCatalogueVersion(record.catalogueVersion) ||
    !isMatcherVersion(record.matcherVersion)
  )
    return null;
  const resolutionStatus = expectedResolutionStatus(base.matchedAssetId);
  if (record.resolutionStatus !== resolutionStatus) return null;
  // Undefined is not a valid explicit selection in v2.
  if (record.matchedAssetId === undefined) return null;
  return {
    ...base,
    catalogueVersion: record.catalogueVersion,
    matcherVersion: record.matcherVersion,
    resolutionStatus,
  };
}

export function parseArtworkDemandPayload(
  raw: unknown,
  versioned = false,
): ArtworkDemandPayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const keys = versioned ? VERSION_KEYS : LEGACY_KEYS;
  if (Object.keys(record).some((key) => !keys.includes(key))) return null;
  const base = parseBase(record);
  if (!base) return null;
  return versioned ? parseVersioned(record, base) : base;
}

/** Preserve the exact old signature format. New observations never join legacy rows. */
async function computeDemandSignature(
  payload: ArtworkDemandPayload,
): Promise<string> {
  const tuple = [
    payload.type,
    payload.genre,
    payload.matchedAssetId,
    payload.knownCues,
    payload.unmappedCues,
    payload.demographicCues,
  ];
  const canonical = JSON.stringify(
    "catalogueVersion" in payload
      ? [
          ...tuple,
          payload.catalogueVersion,
          payload.matcherVersion,
          payload.resolutionStatus,
        ]
      : tuple,
  );
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical)),
  );
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

async function writeDemand(
  db: D1DatabaseLike,
  payload: ArtworkDemandPayload,
  signature: string,
  now: string,
): Promise<boolean> {
  const versioned = "catalogueVersion" in payload;
  const result = await db
    .prepare(
      `INSERT INTO artwork_cue_demand (
      signature, type, genre, known_cues, unmapped_cues, demographic_cues,
      matched_asset_id, hit_count, last_seen_at, catalogue_version, matcher_version, resolution_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
    ON CONFLICT(signature) DO UPDATE SET
      hit_count = hit_count + 1,
      last_seen_at = excluded.last_seen_at`,
    )
    .bind(
      signature,
      payload.type,
      payload.genre,
      JSON.stringify(payload.knownCues),
      JSON.stringify(payload.unmappedCues),
      JSON.stringify(payload.demographicCues),
      payload.matchedAssetId,
      now,
      versioned ? payload.catalogueVersion : null,
      versioned ? payload.matcherVersion : null,
      versioned ? payload.resolutionStatus : "legacy",
    )
    .run();
  return (
    !!result &&
    typeof result === "object" &&
    "success" in result &&
    result.success === true
  );
}

function writeFailure(
  request: Request,
  env: Env,
  versioned: boolean,
  prewrite: boolean,
): Response {
  return jsonResponse(
    request,
    env,
    {
      error: prewrite
        ? "Database unavailable"
        : "Artwork demand write unconfirmed",
      ...(versioned
        ? { protocolVersion: ARTWORK_DEMAND_PROTOCOL, retryable: prewrite }
        : {}),
    },
    versioned && prewrite ? 503 : 500,
  );
}

export async function handleArtworkDemandPost(
  request: Request,
  env: Env,
  deps: ArtworkDemandDeps = {},
  versioned = false,
): Promise<Response> {
  const db = env.ANSWER_AGGREGATES;
  if (!db) return writeFailure(request, env, versioned, true);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(request, env, { error: "Invalid JSON body" }, 400);
  }
  const payload = parseArtworkDemandPayload(body, versioned);
  if (!payload)
    return jsonResponse(
      request,
      env,
      { error: "Invalid artwork demand payload" },
      400,
    );
  try {
    const signature = await computeDemandSignature(payload);
    const now = (deps.now ?? (() => new Date().toISOString()))();
    if (await writeDemand(db, payload, signature, now)) {
      return jsonResponse(request, env, {
        ok: true,
        signature,
        ...(versioned ? { protocolVersion: ARTWORK_DEMAND_PROTOCOL } : {}),
      });
    }
  } catch {
    /* A failed write or lost acknowledgement may have committed; do not advertise a retry. */
  }
  return writeFailure(request, env, versioned, false);
}

function parseLimit(raw: string | null): number {
  if (!raw) return DEFAULT_LIMIT;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT;
  return Math.min(parsed, MAX_LIMIT);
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

type QueryFilter = { condition: string; value?: string | number };

function parseIdentityFilters(params: URLSearchParams): QueryFilter[] | null {
  const type = params.get("type");
  const genre = params.get("genre");
  if (type && !isDemandType(type)) return null;
  if (genre && !isDemandGenre(genre)) return null;
  return [
    ...(type ? [{ condition: "type = ?", value: type }] : []),
    ...(genre ? [{ condition: "genre = ?", value: genre }] : []),
  ];
}

function parseVersionFilters(params: URLSearchParams): QueryFilter[] | null {
  const catalogue = params.get("catalogueVersion");
  const matcherRaw = params.get("matcherVersion");
  const matcher = matcherRaw === null ? null : Number(matcherRaw);
  if (catalogue !== null && !isCatalogueVersion(catalogue)) return null;
  if (
    matcherRaw !== null &&
    (!/^\d+$/.test(matcherRaw) || !isMatcherVersion(matcher))
  )
    return null;
  return [
    ...(catalogue
      ? [{ condition: "catalogue_version = ?", value: catalogue }]
      : []),
    ...(matcher !== null
      ? [{ condition: "matcher_version = ?", value: matcher }]
      : []),
  ];
}

const MATCH_FILTERS = new Map<string, string>([
  ["missing", "matched_asset_id IS NULL"],
  ["matched", "matched_asset_id IS NOT NULL"],
  ["all", ""],
]);
const SOURCE_FILTERS = new Map<string, string>([
  ["legacy", "resolution_status = 'legacy'"],
  ["versioned", "resolution_status <> 'legacy'"],
  ["all", ""],
]);

function parseResolutionFilter(
  resolution: string | null,
): QueryFilter[] | null {
  if (resolution === null) return [];
  if (resolution !== "legacy" && !isDemandStatus(resolution)) return null;
  return [{ condition: "resolution_status = ?", value: resolution }];
}

function parseStatusFilters(params: URLSearchParams): QueryFilter[] | null {
  const match = MATCH_FILTERS.get(params.get("status") ?? "missing");
  const source = SOURCE_FILTERS.get(params.get("source") ?? "all");
  const resolution = parseResolutionFilter(params.get("resolutionStatus"));
  if (match === undefined || source === undefined || !resolution) return null;
  return [
    ...[match, source].filter(Boolean).map((condition) => ({ condition })),
    ...resolution,
  ];
}

function parseQuery(params: URLSearchParams): QueryFilter[] | null {
  const identities = parseIdentityFilters(params);
  const versions = parseVersionFilters(params);
  const statuses = parseStatusFilters(params);
  return identities && versions && statuses
    ? [...identities, ...versions, ...statuses]
    : null;
}

function summarizeRows(rows: ArtworkDemandRow[]) {
  const unmappedCounts = new Map<string, number>();
  const items = rows.map((row) => {
    const unmappedCues = parseJsonArray(row.unmapped_cues);
    for (const cue of unmappedCues)
      unmappedCounts.set(cue, (unmappedCounts.get(cue) ?? 0) + row.hit_count);
    return {
      signature: row.signature,
      type: row.type,
      genre: row.genre,
      knownCues: parseJsonArray(row.known_cues),
      unmappedCues,
      demographicCues: parseJsonArray(row.demographic_cues),
      matchedAssetId: row.matched_asset_id,
      hitCount: row.hit_count,
      observationCount: row.hit_count,
      lastSeenAt: row.last_seen_at,
      catalogueVersion: row.catalogue_version,
      matcherVersion: row.matcher_version,
      resolutionStatus: row.resolution_status,
    };
  });
  const unmappedSummary = [...unmappedCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 30)
    .map(([cue, hitCount]) => ({ cue, hitCount }));
  return {
    items,
    unmappedSummary,
    countUnit: "observations",
    protocolVersion: ARTWORK_DEMAND_PROTOCOL,
  };
}

export async function handleArtworkDemandGet(
  request: Request,
  env: Env,
): Promise<Response> {
  const db = env.ANSWER_AGGREGATES;
  if (!db)
    return jsonResponse(request, env, { error: "Database unavailable" }, 500);
  const params = new URL(request.url).searchParams;
  const filters = parseQuery(params);
  if (!filters)
    return jsonResponse(
      request,
      env,
      { error: "Invalid artwork demand filter" },
      400,
    );
  const where = filters.length
    ? `WHERE ${filters.map((filter) => filter.condition).join(" AND ")}`
    : "";
  const values = filters.flatMap((filter) =>
    filter.value === undefined ? [] : [filter.value],
  );
  try {
    const { results } = await db
      .prepare(
        `SELECT signature, type, genre, known_cues, unmapped_cues, demographic_cues, matched_asset_id,
        hit_count, last_seen_at, catalogue_version, matcher_version, resolution_status
      FROM artwork_cue_demand ${where} ORDER BY hit_count DESC, last_seen_at DESC, signature ASC LIMIT ?`,
      )
      .bind(...values, parseLimit(params.get("limit")))
      .all<ArtworkDemandRow>();
    return jsonResponse(request, env, summarizeRows(results));
  } catch {
    return jsonResponse(
      request,
      env,
      { error: "Artwork demand unavailable" },
      500,
    );
  }
}

function checkOriginAllowed(request: Request, env: Env): Response | null {
  const origin = request.headers.get("Origin");
  if (!origin || isOriginAllowed(origin, env)) return null;
  return new Response("Forbidden", {
    status: 403,
    headers: getCorsHeaders(request.headers, env),
  });
}

export async function handleArtworkDemandRoute(
  request: Request,
  env: Env,
  pathname: string,
  deps: ArtworkDemandDeps = {},
): Promise<Response | undefined> {
  const versioned = pathname === "/api/artwork-demand/v2";
  if (!versioned && pathname !== "/api/artwork-demand") return undefined;
  const forbidden = checkOriginAllowed(request, env);
  if (forbidden) return forbidden;
  if (request.method === "GET") return handleArtworkDemandGet(request, env);
  if (request.method === "POST") {
    // Both protocol paths share one rate-limit bucket; a 429 occurs before any write.
    const rateLimitResponse = await enforcePublishRateLimit(
      request,
      env,
      "/api/artwork-demand",
    );
    if (rateLimitResponse) return rateLimitResponse;
    return handleArtworkDemandPost(request, env, deps, versioned);
  }
  return new Response("Method not allowed", {
    status: 405,
    headers: getCorsHeaders(request.headers, env),
  });
}
