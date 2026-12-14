import {
  ORIGIN_DEMAND_PROTOCOL,
  isDemandGenre,
  type ArtworkDemandGenre,
} from "@codex/adventure-artwork-engine/demand";
import {
  IDENTITY_DEMAND_FACETS,
  IDENTITY_DEMAND_OUTCOME_BUCKETS,
  IDENTITY_DEMAND_PROTOCOL,
  IDENTITY_DEMAND_RETENTION_DAYS,
  IDENTITY_DEMAND_THRESHOLDS,
  type IdentityDemandCoverage,
  type IdentityDemandExport,
  type IdentityDemandFacet,
  type IdentityDemandOutcomeBucket,
  type IdentityDemandStatusSummary,
} from "@codex/adventure-artwork-engine/demand-identity";
import type { D1DatabaseLike } from "./answer-aggregates";
import { fail, type AdminArtworkEnv } from "./admin-artwork-http";
import {
  dimensions,
  isUnmetOriginRow,
  readAdminOriginRows,
} from "./artwork-demand-origin-query";
import { registryForRows, summarizeRows } from "./artwork-demand-query";
import { json } from "./cloud-backup-http";

/**
 * Operator artwork & identity demand export routes (#5960, extracted from
 * admin-artwork.ts per Constitution XIV).
 *
 *   GET /api/admin/artwork/demand           legacy + v4 demand + optional identityDemand
 *   GET /api/admin/artwork/demand/identity  filtered identity-facet aggregates
 */

const MAX_DEMAND_ROWS = 5000;
const MAX_IDENTITY_ITEMS = 500;
const DAY_MS = 86_400_000;

const ENVIRONMENTS = new Set(["production", "staging"]);
const ALLOWED_ORIGIN_VALUES = new Set(["public-generator", "adventure"]);
const ALLOWED_SIGNAL_VALUES = new Set(["generated", "encountered"]);
const ALLOWED_DISPLAY_VALUES = new Set(["not-observed", "loaded", "failed"]);
const ALLOWED_FILTER_KEYS = new Set([
  "environment",
  "requestedGenre",
  "facet",
  "outcomeBucket",
  "origin",
  "signalKind",
  "displayStatus",
]);

const V4_OUTCOME_PREDICATES: Readonly<
  Record<IdentityDemandOutcomeBucket, string>
> = {
  exact:
    "gap = 'none' AND outcome = 'exact' AND (requested_genre IS NULL OR requested_genre = matched_genre)",
  partial:
    "gap = 'none' AND (outcome = 'partial' OR (outcome = 'exact' AND requested_genre IS NOT NULL AND (matched_genre IS NULL OR requested_genre <> matched_genre)))",
  fallback: "gap = 'catalogue-gap' AND outcome = 'fallback'",
  missing: "gap = 'catalogue-gap' AND outcome = 'catalogue-gap'",
  excluded:
    "NOT ((gap = 'none' AND outcome IN ('exact', 'partial')) OR (gap = 'catalogue-gap' AND outcome IN ('fallback', 'catalogue-gap')))",
};

interface IdentityDemandFilters {
  environment?: "production" | "staging";
  requestedGenre?: ArtworkDemandGenre;
  facet?: IdentityDemandFacet;
  outcomeBucket?: IdentityDemandOutcomeBucket;
  emptyBecauseOriginExcluded?: boolean;
}

interface FineIdentityRow {
  requested_genre: ArtworkDemandGenre;
  role_cue: string;
  facet: IdentityDemandFacet;
  value: string;
  outcome_bucket: IdentityDemandOutcomeBucket;
  observation_count: number;
  distinct_days: number;
}

interface CoarseIdentityRow {
  facet: IdentityDemandFacet;
  value: string;
  observation_count: number;
  distinct_days: number;
}

interface StatusIdentityRow {
  facet: IdentityDemandFacet;
  resolution: "ambiguous" | "contradictory";
  observation_count: number;
  distinct_days: number;
}

interface SuppressedRow {
  cells: number;
  observations: number;
}

interface CoverageStatusRow {
  status: "explicit" | "unspecified" | "ambiguous" | "contradictory";
  observations: number;
}

interface TotalRow {
  total: number;
}

const FACET_SET = new Set<string>(IDENTITY_DEMAND_FACETS);
const OUTCOME_SET = new Set<string>(IDENTITY_DEMAND_OUTCOME_BUCKETS);

function hasValidFilterKeys(params: URLSearchParams): boolean {
  for (const [key, value] of params) {
    if (
      !value ||
      !ALLOWED_FILTER_KEYS.has(key) ||
      params.getAll(key).length !== 1
    ) {
      return false;
    }
  }
  return true;
}

function readOptionalEnum<T extends string>(
  params: URLSearchParams,
  key: string,
  allowed: ReadonlySet<string>,
  allowAll: boolean,
): T | "all" | null {
  const raw = params.get(key);
  if (raw === null) return allowAll ? "all" : (undefined as unknown as null);
  if (allowAll && raw === "all") return "all";
  return allowed.has(raw) ? (raw as T) : null;
}

function parseAllFilter(
  params: URLSearchParams,
  key: string,
  validate: (value: string) => boolean,
): string | undefined | null {
  const raw = params.get(key) ?? "all";
  if (raw === "all") return undefined;
  return validate(raw) ? raw : null;
}

function validateOriginSignalCombination(
  origin: string | undefined,
  signalKind: string | undefined,
): boolean {
  if (origin === "public-generator" && signalKind === "encountered")
    return false;
  if (origin === "adventure" && signalKind === "generated") return false;
  return true;
}

function parseIdentityDemandFilters(
  params: URLSearchParams,
): IdentityDemandFilters | null {
  if (!hasValidFilterKeys(params)) return null;

  const environment = parseAllFilter(params, "environment", (v) =>
    ENVIRONMENTS.has(v),
  );
  const requestedGenre = parseAllFilter(
    params,
    "requestedGenre",
    isDemandGenre,
  );
  const facet = parseAllFilter(params, "facet", (v) => FACET_SET.has(v));
  const outcomeBucket = parseAllFilter(params, "outcomeBucket", (v) =>
    OUTCOME_SET.has(v),
  );
  const origin = readOptionalEnum(
    params,
    "origin",
    ALLOWED_ORIGIN_VALUES,
    false,
  );
  const signalKind = readOptionalEnum(
    params,
    "signalKind",
    ALLOWED_SIGNAL_VALUES,
    false,
  );
  const displayStatus = readOptionalEnum(
    params,
    "displayStatus",
    ALLOWED_DISPLAY_VALUES,
    false,
  );

  const parsedValues = [
    environment,
    requestedGenre,
    facet,
    outcomeBucket,
    origin,
    signalKind,
    displayStatus,
  ];
  if (parsedValues.some((v) => v === null)) return null;
  if (
    !validateOriginSignalCombination(
      origin ?? undefined,
      signalKind ?? undefined,
    )
  ) {
    return null;
  }

  return {
    ...(environment
      ? { environment: environment as "production" | "staging" }
      : {}),
    ...(requestedGenre
      ? { requestedGenre: requestedGenre as ArtworkDemandGenre }
      : {}),
    ...(facet ? { facet: facet as IdentityDemandFacet } : {}),
    ...(outcomeBucket
      ? { outcomeBucket: outcomeBucket as IdentityDemandOutcomeBucket }
      : {}),
    emptyBecauseOriginExcluded:
      origin === "adventure" ||
      signalKind === "encountered" ||
      displayStatus === "loaded" ||
      displayStatus === "failed",
  };
}

function emptyIdentityDemandExport(): IdentityDemandExport {
  return {
    protocolVersion: IDENTITY_DEMAND_PROTOCOL,
    countUnit: "facet-observations",
    coverageCountUnit: "observations",
    thresholds: { ...IDENTITY_DEMAND_THRESHOLDS },
    retentionDays: IDENTITY_DEMAND_RETENTION_DAYS,
    coverage: {
      explicit: 0,
      unspecified: 0,
      ambiguous: 0,
      contradictory: 0,
      historicalUnknown: 0,
    },
    items: [],
    coarseItems: [],
    statusSummary: [],
    suppressed: { cells: 0, observations: 0 },
    truncated: false,
  };
}

async function hasIdentityDemandTables(db: D1DatabaseLike): Promise<boolean> {
  const { results } = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('artwork_identity_demand', 'artwork_identity_coverage')",
    )
    .bind()
    .all<{ name?: unknown }>();
  const names = new Set(
    results.flatMap((row) => (typeof row?.name === "string" ? [row.name] : [])),
  );
  return (
    names.has("artwork_identity_demand") &&
    names.has("artwork_identity_coverage")
  );
}

function retentionCutoff(now: Date): string {
  return new Date(now.getTime() - IDENTITY_DEMAND_RETENTION_DAYS * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

async function purgeExpiredIdentityDemand(
  db: D1DatabaseLike,
  cutoff: string,
): Promise<void> {
  await Promise.all([
    db
      .prepare("DELETE FROM artwork_identity_demand WHERE day < ?")
      .bind(cutoff)
      .run(),
    db
      .prepare("DELETE FROM artwork_identity_coverage WHERE day < ?")
      .bind(cutoff)
      .run(),
  ]);
}

function appendOptionalConditions(
  conditions: string[],
  values: string[],
  pairs: ReadonlyArray<readonly [string, string | undefined]>,
): { whereSql: string; values: string[] } {
  for (const [column, value] of pairs) {
    if (value) {
      conditions.push(`${column} = ?`);
      values.push(value);
    }
  }
  return { whereSql: conditions.join(" AND "), values };
}

function buildSqlFilters(
  filters: IdentityDemandFilters,
  cutoff: string,
  includeFacet: boolean,
): { whereSql: string; values: string[] } {
  return appendOptionalConditions(
    ["day >= ?"],
    [cutoff],
    [
      ["environment", filters.environment],
      ["requested_genre", filters.requestedGenre],
      ["facet", includeFacet ? filters.facet : undefined],
      ["outcome_bucket", filters.outcomeBucket],
    ],
  );
}

function buildV4Filters(filters: IdentityDemandFilters): {
  whereSql: string;
  values: string[];
} {
  const conditions = [
    "type = 'npc'",
    "origin = 'public-generator'",
    "signal_kind = 'generated'",
    "display_status = 'not-observed'",
  ];
  if (filters.outcomeBucket) {
    conditions.push(V4_OUTCOME_PREDICATES[filters.outcomeBucket]);
  }
  return appendOptionalConditions(
    conditions,
    [],
    [
      ["environment", filters.environment],
      ["requested_genre", filters.requestedGenre],
    ],
  );
}

function explicitResidualCte(whereSql: string): string {
  return `WITH filtered AS (
   SELECT day, requested_genre, role_cue, outcome_bucket, facet, value, hit_count
   FROM artwork_identity_demand
   WHERE resolution = 'explicit' AND ${whereSql}
  ),
  fine_cells AS (
   SELECT requested_genre, role_cue, facet, value, outcome_bucket,
    SUM(hit_count) AS observation_count,
    COUNT(DISTINCT day) AS distinct_days
   FROM filtered
   GROUP BY requested_genre, role_cue, facet, value, outcome_bucket
  ),
  qualified_fine AS (
   SELECT requested_genre, role_cue, facet, value, outcome_bucket
   FROM fine_cells
   WHERE observation_count >= ? AND distinct_days >= ?
  ),
  residual_rows AS (
   SELECT f.*
   FROM filtered f
   LEFT JOIN qualified_fine q
    ON q.requested_genre = f.requested_genre
   AND q.role_cue = f.role_cue
   AND q.facet = f.facet
   AND q.value = f.value
   AND q.outcome_bucket = f.outcome_bucket
   WHERE q.requested_genre IS NULL
  ),
  coarse_cells AS (
   SELECT facet, value,
    SUM(hit_count) AS observation_count,
    COUNT(DISTINCT day) AS distinct_days
   FROM residual_rows
   GROUP BY facet, value
  )`;
}

function summarizeStatusRows(
  rows: readonly StatusIdentityRow[],
  minObservations: number,
  minDays: number,
): {
  statusSummary: IdentityDemandStatusSummary[];
  suppressedCells: number;
  suppressedObservations: number;
} {
  const statusSummary: IdentityDemandStatusSummary[] = [];
  let suppressedCells = 0;
  let suppressedObservations = 0;
  for (const row of rows) {
    if (
      row.observation_count >= minObservations &&
      row.distinct_days >= minDays
    ) {
      statusSummary.push({
        facet: row.facet,
        resolution: row.resolution,
        observationCount: row.observation_count,
        distinctDays: row.distinct_days,
      });
    } else {
      suppressedCells += 1;
      suppressedObservations += row.observation_count;
    }
  }
  return { statusSummary, suppressedCells, suppressedObservations };
}

function buildCoverageSummary(
  coverageRows: readonly CoverageStatusRow[],
  totalPublicNpc: number,
): IdentityDemandCoverage {
  const counts = new Map<CoverageStatusRow["status"], number>();
  for (const row of coverageRows) counts.set(row.status, row.observations);
  const explicit = counts.get("explicit") ?? 0;
  const unspecified = counts.get("unspecified") ?? 0;
  const ambiguous = counts.get("ambiguous") ?? 0;
  const contradictory = counts.get("contradictory") ?? 0;
  const coveredTotal = explicit + unspecified + ambiguous + contradictory;
  return {
    explicit,
    unspecified,
    ambiguous,
    contradictory,
    historicalUnknown: Math.max(0, totalPublicNpc - coveredTotal),
  };
}

async function readIdentityDemandExport(
  db: D1DatabaseLike,
  filters: IdentityDemandFilters,
  cutoff: string,
): Promise<IdentityDemandExport> {
  const { minObservations, minDays } = IDENTITY_DEMAND_THRESHOLDS;
  const demandFilter = buildSqlFilters(filters, cutoff, true);
  const coverageFilter = buildSqlFilters(filters, cutoff, false);
  const v4Filter = buildV4Filters(filters);
  const cte = explicitResidualCte(demandFilter.whereSql);

  const [
    fineRes,
    coarseRes,
    suppressedRes,
    statusRes,
    coverageRes,
    v4TotalRes,
  ] = await Promise.all([
    db
      .prepare(
        `WITH filtered AS (
           SELECT day, requested_genre, role_cue, outcome_bucket, facet, value, hit_count
           FROM artwork_identity_demand
           WHERE resolution = 'explicit' AND ${demandFilter.whereSql}
          ),
          fine_cells AS (
           SELECT requested_genre, role_cue, facet, value, outcome_bucket,
            SUM(hit_count) AS observation_count,
            COUNT(DISTINCT day) AS distinct_days
           FROM filtered
           GROUP BY requested_genre, role_cue, facet, value, outcome_bucket
          )
          SELECT requested_genre, role_cue, facet, value, outcome_bucket, observation_count, distinct_days
          FROM fine_cells
          WHERE observation_count >= ? AND distinct_days >= ?
          ORDER BY observation_count DESC, distinct_days DESC, requested_genre ASC, role_cue ASC, facet ASC, value ASC, outcome_bucket ASC
          LIMIT ?`,
      )
      .bind(
        ...demandFilter.values,
        minObservations,
        minDays,
        MAX_IDENTITY_ITEMS + 1,
      )
      .all<FineIdentityRow>(),
    db
      .prepare(
        `${cte}
          SELECT facet, value, observation_count, distinct_days
          FROM coarse_cells
          WHERE observation_count >= ? AND distinct_days >= ?
          ORDER BY observation_count DESC, distinct_days DESC, facet ASC, value ASC
          LIMIT ?`,
      )
      .bind(
        ...demandFilter.values,
        minObservations,
        minDays,
        minObservations,
        minDays,
        MAX_IDENTITY_ITEMS + 1,
      )
      .all<CoarseIdentityRow>(),
    db
      .prepare(
        `${cte},
          qualified_coarse AS (
           SELECT facet, value
           FROM coarse_cells
           WHERE observation_count >= ? AND distinct_days >= ?
          ),
          unsurfaced_fine AS (
           SELECT r.requested_genre, r.role_cue, r.facet, r.value, r.outcome_bucket,
            SUM(r.hit_count) AS observation_count
           FROM residual_rows r
           LEFT JOIN qualified_coarse c
            ON c.facet = r.facet AND c.value = r.value
           WHERE c.facet IS NULL
           GROUP BY r.requested_genre, r.role_cue, r.facet, r.value, r.outcome_bucket
          )
          SELECT COUNT(*) AS cells, COALESCE(SUM(observation_count), 0) AS observations
          FROM unsurfaced_fine`,
      )
      .bind(
        ...demandFilter.values,
        minObservations,
        minDays,
        minObservations,
        minDays,
      )
      .all<SuppressedRow>(),
    db
      .prepare(
        `SELECT facet, resolution, SUM(hit_count) AS observation_count, COUNT(DISTINCT day) AS distinct_days
           FROM artwork_identity_demand
           WHERE resolution IN ('ambiguous', 'contradictory') AND ${demandFilter.whereSql}
           GROUP BY facet, resolution
           ORDER BY observation_count DESC, distinct_days DESC, facet ASC, resolution ASC`,
      )
      .bind(...demandFilter.values)
      .all<StatusIdentityRow>(),
    db
      .prepare(
        `SELECT status, COALESCE(SUM(hit_count), 0) AS observations
           FROM artwork_identity_coverage
           WHERE ${coverageFilter.whereSql}
           GROUP BY status`,
      )
      .bind(...coverageFilter.values)
      .all<CoverageStatusRow>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(hit_count), 0) AS total
           FROM artwork_cue_demand_v4
           WHERE ${v4Filter.whereSql}`,
      )
      .bind(...v4Filter.values)
      .all<TotalRow>(),
  ]);

  const status = summarizeStatusRows(
    statusRes.results,
    minObservations,
    minDays,
  );
  const explicitSuppressed = suppressedRes.results[0] ?? {
    cells: 0,
    observations: 0,
  };

  return {
    protocolVersion: IDENTITY_DEMAND_PROTOCOL,
    countUnit: "facet-observations",
    coverageCountUnit: "observations",
    thresholds: { ...IDENTITY_DEMAND_THRESHOLDS },
    retentionDays: IDENTITY_DEMAND_RETENTION_DAYS,
    coverage: buildCoverageSummary(
      coverageRes.results,
      v4TotalRes.results[0]?.total ?? 0,
    ),
    items: fineRes.results.slice(0, MAX_IDENTITY_ITEMS).map((row) => ({
      requestedGenre: row.requested_genre,
      roleCue: row.role_cue,
      facet: row.facet,
      value: row.value,
      outcomeBucket: row.outcome_bucket,
      observationCount: row.observation_count,
      distinctDays: row.distinct_days,
    })),
    coarseItems: coarseRes.results.slice(0, MAX_IDENTITY_ITEMS).map((row) => ({
      facet: row.facet,
      value: row.value,
      observationCount: row.observation_count,
      distinctDays: row.distinct_days,
    })),
    statusSummary: status.statusSummary,
    suppressed: {
      cells: (explicitSuppressed.cells ?? 0) + status.suppressedCells,
      observations:
        (explicitSuppressed.observations ?? 0) + status.suppressedObservations,
    },
    truncated:
      fineRes.results.length > MAX_IDENTITY_ITEMS ||
      coarseRes.results.length > MAX_IDENTITY_ITEMS,
  };
}

/**
 * GET /api/admin/artwork/demand — legacy and attributed (v4) aggregate rows in
 * the public v4 export shape, plus `identityDemand` when migration 0012 is present.
 */
export async function handleAdminArtworkDemand(
  request: Request,
  env: AdminArtworkEnv,
  now: () => Date = () => new Date(),
): Promise<Response> {
  if (!env.ANSWER_AGGREGATES) {
    return fail(request, "Database unavailable", 500, env);
  }
  try {
    const { results, totals } = await readAdminOriginRows(
      env.ANSWER_AGGREGATES,
      MAX_DEMAND_ROWS + 1,
    );
    const truncated = results.length > MAX_DEMAND_ROWS;
    const unmetTruncated =
      truncated && isUnmetOriginRow(results[MAX_DEMAND_ROWS]!);
    const rows = results.slice(0, MAX_DEMAND_ROWS);
    const summary = summarizeRows(
      rows,
      ORIGIN_DEMAND_PROTOCOL,
      await registryForRows(env, rows),
    );
    const hasIdentity = await hasIdentityDemandTables(env.ANSWER_AGGREGATES);
    let identityDemand: IdentityDemandExport | undefined;
    if (hasIdentity) {
      const cutoff = retentionCutoff(now());
      await purgeExpiredIdentityDemand(env.ANSWER_AGGREGATES, cutoff);
      identityDemand = await readIdentityDemandExport(
        env.ANSWER_AGGREGATES,
        {},
        cutoff,
      );
    }
    return json(
      request,
      {
        ...summary,
        items: summary.items.map((item, index) => ({
          ...item,
          ...dimensions(rows[index]!),
        })),
        totals,
        truncated,
        unmetTruncated,
        ...(identityDemand ? { identityDemand } : {}),
      },
      200,
      {},
      env,
    );
  } catch {
    return fail(request, "Artwork demand unavailable", 500, env);
  }
}

/**
 * GET /api/admin/artwork/demand/identity — filtered thresholded identity-facet
 * aggregates and observation coverage behind admin access.
 */
export async function handleAdminArtworkDemandIdentity(
  request: Request,
  env: AdminArtworkEnv,
  now: () => Date = () => new Date(),
): Promise<Response> {
  if (!env.ANSWER_AGGREGATES) {
    return fail(request, "Database unavailable", 500, env);
  }
  const filters = parseIdentityDemandFilters(new URL(request.url).searchParams);
  if (!filters) {
    return fail(request, "Invalid identity demand filter", 400, env);
  }
  try {
    if (!(await hasIdentityDemandTables(env.ANSWER_AGGREGATES))) {
      return fail(request, "Identity demand unavailable", 500, env);
    }
    const cutoff = retentionCutoff(now());
    await purgeExpiredIdentityDemand(env.ANSWER_AGGREGATES, cutoff);
    const exportData = filters.emptyBecauseOriginExcluded
      ? emptyIdentityDemandExport()
      : await readIdentityDemandExport(env.ANSWER_AGGREGATES, filters, cutoff);
    return json(request, exportData, 200, {}, env);
  } catch {
    return fail(request, "Identity demand unavailable", 500, env);
  }
}
