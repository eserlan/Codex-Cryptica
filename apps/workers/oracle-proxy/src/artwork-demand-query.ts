import {
  dimensionFilters,
  dimensions,
  readOriginRows,
} from "./artwork-demand-origin-query";
import { ORIGIN_DEMAND_PROTOCOL } from "@codex/adventure-artwork-engine/demand";
import { FROZEN_SEED_FINGERPRINT } from "@codex/adventure-artwork-engine/seed";
import {
  getBundledArtworkVocabulary,
  withArtworkVocabulary,
  type ArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import { loadHistoricalVocabularies } from "./artwork-vocabulary";
import type { Env } from "./env";
import { jsonResponse, parseMatch } from "./artwork-demand-public";
import {
  ARTWORK_DEMAND_PROTOCOL,
  isCatalogueVersion,
  isMatcherVersion,
  isDemandType,
  isDemandGenre,
  isDemandStatus,
  publicDemandCues,
  type ArtworkDemandType,
  type ArtworkDemandGenre,
  type ArtworkDemandStatus,
} from "@codex/adventure-artwork-engine/demand";
import {
  CLASSIFIED_DEMAND_PROTOCOL,
  isReportableArtworkOutcome,
  type ClassifiedArtworkDemand,
} from "@codex/adventure-artwork-engine/demand";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export interface ArtworkDemandRow {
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
  outcome: ClassifiedArtworkDemand["outcome"] | "unclassified";
  gap: ClassifiedArtworkDemand["gap"] | null;
  candidate_quality: ClassifiedArtworkDemand["candidateQuality"] | null;
  selection_source: ClassifiedArtworkDemand["selectionSource"] | null;
  selected_asset_type: ClassifiedArtworkDemand["selectedAssetType"];
  display_status: ClassifiedArtworkDemand["displayStatus"] | null;
  /** The vocabulary the cues were reported under; null or absent is bundled. */
  vocabulary_version?: string | null;
}

type VocabularyRegistry = ReadonlyMap<string, ArtworkVocabulary>;

/** Cues are read under the row's own vocabulary (named by vocabularyVersion or full-catalogue catalogueVersion), whatever its age (at most 32 snapshots); an unknown one reads as bundled. */
export async function registryForRows(
  env: Pick<Env, "BUCKET">,
  rows: readonly ArtworkDemandRow[],
): Promise<VocabularyRegistry | undefined> {
  const named = rows.flatMap((row) => [
    ...(row.vocabulary_version ? [row.vocabulary_version] : []),
    ...(row.catalogue_version &&
    row.catalogue_version !== FROZEN_SEED_FINGERPRINT
      ? [row.catalogue_version]
      : []),
  ]);
  return named.length ? loadHistoricalVocabularies(env, named) : undefined;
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

function parseOutcome(outcome: string | null): QueryFilter[] | null {
  if (outcome === null) return [];
  if (outcome !== "unclassified" && !isReportableArtworkOutcome(outcome))
    return null;
  return [{ condition: "outcome = ?", value: outcome }];
}

function parseGap(gap: string | null): QueryFilter[] | null {
  if (gap === null) return [];
  if (
    ![
      "none",
      "catalogue-gap",
      "vocabulary-gap",
      "detection-failure",
      "not-evaluable",
    ].includes(gap)
  )
    return null;
  return [{ condition: "gap = ?", value: gap }];
}

function parseDisplayFilter(display: string | null): QueryFilter[] | null {
  if (display === null) return [];
  if (!["not-observed", "loaded", "failed"].includes(display)) return null;
  return [{ condition: "display_status = ?", value: display }];
}

function parseOutcomeFilters(params: URLSearchParams): QueryFilter[] | null {
  const outcome = parseOutcome(params.get("outcome"));
  const gap = parseGap(params.get("gap"));
  const defaultDisplay =
    params.has("gap") ||
    (params.has("outcome") && params.get("outcome") !== "unclassified")
      ? "not-observed"
      : null;
  const display = parseDisplayFilter(
    params.get("displayStatus") ?? defaultDisplay,
  );
  return outcome && gap && display ? [...outcome, ...gap, ...display] : null;
}

function parseStatusFilters(params: URLSearchParams): QueryFilter[] | null {
  const match = MATCH_FILTERS.get(
    params.get("status") ??
      (params.has("outcome") || params.has("displayStatus") || params.has("gap")
        ? "all"
        : "missing"),
  );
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
  const outcomes = parseOutcomeFilters(params);
  return identities && versions && statuses && outcomes
    ? [...identities, ...versions, ...statuses, ...outcomes]
    : null;
}

export function summarizeRows(
  rows: ArtworkDemandRow[],
  protocolVersion: number,
  registry?: VocabularyRegistry,
) {
  const items = rows.map((row) =>
    withArtworkVocabulary(
      (row.vocabulary_version && registry?.get(row.vocabulary_version)) ||
        (row.catalogue_version && registry?.get(row.catalogue_version)) ||
        getBundledArtworkVocabulary(),
      () => summarizeRow(row),
    ),
  );
  return {
    items,
    unmappedSummary: [],
    countUnit: "observations",
    protocolVersion,
  };
}

function summarizeRow(row: ArtworkDemandRow) {
  return {
    signature: row.signature,
    type: row.type,
    genre: row.genre,
    // Historical raw labels remain in their original rows, but are not
    // disclosed through the anonymous query API.
    knownCues: publicDemandCues(
      parseJsonArray(row.known_cues),
      false,
      row.type,
    ),
    unmappedCues: [],
    demographicCues: publicDemandCues(
      parseJsonArray(row.demographic_cues),
      true,
      row.type,
    ),
    matchedAssetId: parseMatch(row.matched_asset_id) ?? null,
    hitCount: row.hit_count,
    observationCount: row.hit_count,
    lastSeenAt: row.last_seen_at,
    catalogueVersion: row.catalogue_version,
    matcherVersion: row.matcher_version,
    resolutionStatus: row.resolution_status,
    outcome: row.outcome,
    gap: row.gap,
    candidateQuality: row.candidate_quality,
    selectionSource: row.selection_source,
    selectedAssetType: row.selected_asset_type,
    displayStatus: row.display_status,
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
  const v4 = new URL(request.url).pathname === "/api/artwork-demand/v4";
  if (v4 && !params.has("status")) params.set("status", "all");
  const extra = v4 ? dimensionFilters(params) : [];
  const filters = extra && parseQuery(params)?.concat(extra);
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
    if (v4) {
      const { results, totals } = await readOriginRows(
        db,
        where,
        values,
        parseLimit(params.get("limit")),
      );
      const summary = summarizeRows(
        results,
        ORIGIN_DEMAND_PROTOCOL,
        await registryForRows(env, results),
      );
      const items = summary.items.map((item, index) => ({
        ...item,
        ...dimensions(results[index]),
      }));
      return jsonResponse(request, env, { ...summary, items, totals });
    }
    const { results } = await db
      .prepare(
        `SELECT signature, type, genre, known_cues, unmapped_cues, demographic_cues, matched_asset_id,
        hit_count, last_seen_at, catalogue_version, matcher_version, resolution_status,
        outcome, gap, candidate_quality, selection_source, selected_asset_type, display_status
      FROM artwork_cue_demand ${where} ORDER BY hit_count DESC, last_seen_at DESC, signature ASC LIMIT ?`,
      )
      .bind(...values, parseLimit(params.get("limit")))
      .all<ArtworkDemandRow>();
    const protocol =
      new URL(request.url).pathname === "/api/artwork-demand/v3"
        ? CLASSIFIED_DEMAND_PROTOCOL
        : ARTWORK_DEMAND_PROTOCOL;
    return jsonResponse(
      request,
      env,
      summarizeRows(results, protocol, await registryForRows(env, results)),
    );
  } catch {
    return jsonResponse(
      request,
      env,
      { error: "Artwork demand unavailable" },
      500,
    );
  }
}
