import {
  ARTWORK_DEMAND_GENRES,
  effectiveQuality,
  type OriginDemand,
} from "@codex/adventure-artwork-engine/demand";
import type { D1DatabaseLike } from "./answer-aggregates";
import type { ArtworkDemandRow } from "./artwork-demand-query";

const extraFilters = {
  origin: ["origin", ["public-generator", "adventure"]],
  signalKind: ["signal_kind", ["generated", "encountered"]],
  requestedGenre: ["requested_genre", ARTWORK_DEMAND_GENRES],
  matchedGenre: ["matched_genre", ARTWORK_DEMAND_GENRES],
  environment: ["environment", ["production", "staging"]],
} as const;
const existing = new Set([
  "type",
  "genre",
  "catalogueVersion",
  "matcherVersion",
  "status",
  "source",
  "resolutionStatus",
  "outcome",
  "gap",
  "displayStatus",
  "limit",
]);

function compatiblePair(params: URLSearchParams) {
  const origin = params.get("origin"),
    kind = params.get("signalKind");
  if (!origin || !kind) return true;
  return (
    new Map([
      ["public-generator", "generated"],
      ["adventure", "encountered"],
      ["unknown", "unknown"],
    ]).get(origin) === kind
  );
}
function validParameter(params: URLSearchParams, key: string, value: string) {
  return (
    !!value &&
    params.getAll(key).length === 1 &&
    (key !== "limit" || /^[1-9]\d*$/.test(value))
  );
}
export function dimensionFilters(params: URLSearchParams) {
  const filters: { condition: string; value?: string }[] = [];
  if (!compatiblePair(params)) return null;
  for (const [key, value] of params) {
    if (!validParameter(params, key, value)) return null;
    if (existing.has(key)) continue;
    if (!Object.hasOwn(extraFilters, key)) return null;
    const [column, allowed] = extraFilters[key as keyof typeof extraFilters];
    if (value === "unknown") filters.push({ condition: column + " IS NULL" });
    else if (allowed.some((v) => v === value))
      filters.push({ condition: column + " = ?", value });
    else return null;
  }
  if (!params.has("displayStatus"))
    filters.push({
      condition: "(display_status IS NULL OR display_status = 'not-observed')",
    });
  return filters;
}

interface OriginObservationRow extends ArtworkDemandRow {
  origin: OriginDemand["origin"] | null;
  signal_kind: OriginDemand["signalKind"] | null;
  requested_genre: OriginDemand["requestedGenre"];
  matched_genre: OriginDemand["matchedGenre"];
  environment: "production" | "staging" | null;
  /** Null for bundled-vocabulary reports and for the legacy table. */
  vocabulary_version?: string | null;
}

interface Row extends OriginObservationRow {
  generated: number;
  encountered: number;
  delivered: number;
  historical: number;
}

interface OriginTotalsRow {
  generated: number;
  encountered: number;
  delivered: number;
  historical: number;
}

export function dimensions(row: OriginObservationRow) {
  const {
    origin,
    signal_kind: signalKind,
    requested_genre: requestedGenre,
    matched_genre: matchedGenre,
    environment,
    vocabulary_version: vocabularyVersion,
  } = row;
  const quality =
    origin &&
    row.outcome !== "unclassified" &&
    row.selection_source &&
    row.gap &&
    row.display_status
      ? effectiveQuality({
          outcome: row.outcome,
          gap: row.gap,
          selectionSource: row.selection_source,
          displayStatus: row.display_status,
          genre: row.genre,
          requestedGenre,
          matchedGenre,
        })
      : "excluded";
  return {
    origin,
    signalKind,
    requestedGenre,
    matchedGenre,
    environment,
    // Only named when a non-bundled vocabulary was in use.
    ...(vocabularyVersion ? { vocabularyVersion } : {}),
    effectiveQuality: quality,
  };
}

const columns = `signature,type,genre,known_cues,unmapped_cues,demographic_cues,matched_asset_id,
 hit_count,last_seen_at,catalogue_version,matcher_version,resolution_status,
 outcome,gap,candidate_quality,selection_source,selected_asset_type,display_status`;
const OBSERVATIONS_CTE = `WITH observations AS (
 SELECT ${columns}, origin,signal_kind,requested_genre,matched_genre,environment,vocabulary_version FROM artwork_cue_demand_v4
 UNION ALL SELECT ${columns},NULL,NULL,NULL,NULL,NULL,NULL FROM artwork_cue_demand)`;

function formatOriginTotals(row?: Partial<OriginTotalsRow>) {
  const {
    generated = 0,
    encountered = 0,
    delivered = 0,
    historical = 0,
  } = row ?? {};
  return {
    generated,
    encountered,
    unknown: historical,
    attributed: generated + encountered,
    /** Attributed image loads/failures: never demand, so outside `encountered`. */
    delivered,
  };
}

export function isUnmetOriginRow(
  row: Pick<
    OriginObservationRow,
    "outcome" | "display_status" | "requested_genre" | "matched_genre"
  >,
): boolean {
  if (row.display_status === "loaded" || row.display_status === "failed") {
    return false;
  }
  if (
    row.outcome === "catalogue-gap" ||
    row.outcome === "fallback" ||
    row.outcome === "partial"
  ) {
    return true;
  }
  return (
    row.outcome === "exact" &&
    row.requested_genre != null &&
    (row.matched_genre == null || row.requested_genre !== row.matched_genre)
  );
}

/** One snapshot. Filter first and total the full result before applying the page limit. */
export async function readOriginRows(
  db: D1DatabaseLike,
  where: string,
  values: (string | number)[],
  limit: number,
) {
  const { results } = await db
    .prepare(`${OBSERVATIONS_CTE}
 SELECT *,
 SUM(CASE WHEN signal_kind='generated' AND display_status='not-observed' THEN hit_count ELSE 0 END) OVER () AS generated,
 SUM(CASE WHEN signal_kind='encountered' AND display_status='not-observed' THEN hit_count ELSE 0 END) OVER () AS encountered,
 SUM(CASE WHEN origin IS NOT NULL AND display_status IN ('loaded','failed') THEN hit_count ELSE 0 END) OVER () AS delivered,
 SUM(CASE WHEN origin IS NULL THEN hit_count ELSE 0 END) OVER () AS historical
 FROM observations ${where} ORDER BY hit_count DESC,last_seen_at DESC,signature ASC LIMIT ?`)
    .bind(...values, limit)
    .all<Row>();
  return {
    results,
    totals: formatOriginTotals(results[0]),
  };
}

/** Lightweight totals over every stored row, independent of admin row filtering or caps. */
async function readOriginTotals(db: D1DatabaseLike) {
  const { results } = await db
    .prepare(`WITH observations AS (
 SELECT hit_count, display_status, origin, signal_kind FROM artwork_cue_demand_v4
 UNION ALL SELECT hit_count, display_status, NULL, NULL FROM artwork_cue_demand)
 SELECT
 COALESCE(SUM(CASE WHEN signal_kind='generated' AND display_status='not-observed' THEN hit_count ELSE 0 END), 0) AS generated,
 COALESCE(SUM(CASE WHEN signal_kind='encountered' AND display_status='not-observed' THEN hit_count ELSE 0 END), 0) AS encountered,
 COALESCE(SUM(CASE WHEN origin IS NOT NULL AND display_status IN ('loaded','failed') THEN hit_count ELSE 0 END), 0) AS delivered,
 COALESCE(SUM(CASE WHEN origin IS NULL THEN hit_count ELSE 0 END), 0) AS historical
 FROM observations`)
    .bind()
    .all<OriginTotalsRow>();
  return formatOriginTotals(results[0]);
}

/** Admin demand query: exclude delivery telemetry, prioritize unmet demand before exact matches, and compute full totals in parallel. */
export async function readAdminOriginRows(db: D1DatabaseLike, limit: number) {
  if (!Number.isSafeInteger(limit) || limit <= 0) {
    throw new Error("Invalid demand row limit");
  }
  const [{ results }, totals] = await Promise.all([
    db
      .prepare(`${OBSERVATIONS_CTE}
 SELECT *
 FROM observations
 WHERE (display_status IS NULL OR display_status NOT IN ('loaded','failed'))
 ORDER BY
  CASE
   WHEN outcome IN ('catalogue-gap','fallback','partial')
    OR (outcome = 'exact' AND requested_genre IS NOT NULL AND (matched_genre IS NULL OR requested_genre <> matched_genre)) THEN 1
   WHEN outcome IN ('vocabulary-gap','detection-failure') THEN 2
   WHEN outcome IS NULL OR outcome <> 'exact' THEN 3
   ELSE 4
  END ASC,
  hit_count DESC,
  last_seen_at DESC,
  signature ASC
 LIMIT ?`)
      .bind(limit)
      .all<OriginObservationRow>(),
    readOriginTotals(db),
  ]);
  return { results, totals };
}
