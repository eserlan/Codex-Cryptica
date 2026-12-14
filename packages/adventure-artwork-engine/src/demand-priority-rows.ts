import { z } from "zod";
import type { ArtworkAsset } from "./catalogue";
import { matchedFallbackGenre } from "./genres";
import type { ReadyArtworkCatalogue } from "./demand-payload";
import {
  replayArtworkDemand,
  type ArtworkDemandReplayRow,
  type ReplayVocabularies,
} from "./demand-replay";
import {
  ARTWORK_DEMAND_GENRES,
  ARTWORK_DEMAND_TYPES,
  ARTWORK_MATCHER_VERSION,
  isCatalogueVersion,
  isReportableArtworkOutcome,
  type ArtworkDemandType,
} from "./demand-telemetry";
import {
  effectiveQuality,
  reviewedMapping,
  type RequestedGenre,
} from "./demand-origin";
import {
  rankUnmetDemand,
  UNMET_QUALITIES,
  type DemandSignalKind,
  type PriorityObservation,
  type PriorityOptions,
  type UnmetQuality,
} from "./demand-priority";
import { replayIdentityDemand } from "./curation-identity-demand";
import type { CompiledNpcIdentityVocabulary } from "./npc-identity-vocabulary";

/**
 * Turns anonymous v4 export rows into scored observations (#5868). Every row is
 * re-evaluated against the supplied catalogue; client-side quality, scores and
 * weights in the export are ignored. Rows that cannot be an honest catalogue
 * gap stay out of the score and are counted as diagnostics instead.
 */

const ORIGIN_OF = {
  generated: "public-generator",
  encountered: "adventure",
} as const satisfies Record<DemandSignalKind, string>;
export type DemandOrigin = (typeof ORIGIN_OF)[DemandSignalKind];

const attributionSchema = z.object({
  signature: z.string().refine(isCatalogueVersion),
  origin: z.enum(["public-generator", "adventure"]).nullish().default(null),
  signalKind: z.enum(["generated", "encountered"]).nullish().default(null),
  requestedGenre: z.enum(ARTWORK_DEMAND_GENRES).nullish().default(null),
  matchedGenre: z.enum(ARTWORK_DEMAND_GENRES).nullish().default(null),
});
type Attribution = z.infer<typeof attributionSchema>;

export const DEMAND_DIAGNOSTICS = [
  "historical-unknown",
  "delivery",
  "private-or-override",
  "vocabulary-or-detection",
  "unsupported-genre",
  "non-evaluable",
  "invalid",
] as const;
/** Reported only when present: rows that name a vocabulary we do not hold. */
const UNKNOWN_VOCABULARY = "unknown-vocabulary" as const;
/** Reported only when present: a cue the active release has retired. */
const RETIRED_CUE = "retired-cue" as const;
type DemandDiagnostic =
  | (typeof DEMAND_DIAGNOSTICS)[number]
  | typeof UNKNOWN_VOCABULARY
  | typeof RETIRED_CUE;

export interface DemandPriorityFilters {
  origin?: DemandOrigin;
  type?: ArtworkDemandType;
  requestedGenre?: RequestedGenre;
  quality?: UnmetQuality;
  matcherVersion?: number;
}

function attributions(inputs: readonly unknown[]) {
  const bySignature = new Map<string, Attribution | null>();
  for (const input of inputs) {
    const parsed = attributionSchema.safeParse(input);
    if (!parsed.success) continue;
    const previous = bySignature.get(parsed.data.signature);
    // Conflicting attribution for one signature is never merged or guessed.
    bySignature.set(
      parsed.data.signature,
      previous === undefined ||
        JSON.stringify(previous) === JSON.stringify(parsed.data)
        ? parsed.data
        : null,
    );
  }
  return bySignature;
}

function consistentPair(a: Attribution) {
  return a.signalKind !== null && ORIGIN_OF[a.signalKind] === a.origin;
}

function currentQuality(
  row: ArtworkDemandReplayRow,
  requested: string,
): UnmetQuality {
  const quality = row.current.candidateQuality;
  if (quality === "none") return "missing";
  // A reviewed broader substitute never earns exact credit.
  if (quality === "exact" && requested !== row.historical.genre)
    return "partial";
  return quality;
}

type Classified =
  | {
      kind: "diagnostic";
      reason: DemandDiagnostic;
      row: ArtworkDemandReplayRow;
    }
  | {
      kind: "observation";
      observation: PriorityObservation;
      row: ArtworkDemandReplayRow;
    };

function excludedReason(
  h: ArtworkDemandReplayRow["historical"],
): DemandDiagnostic {
  if (h.selectionSource === "private" || h.selectionSource === "override")
    return "private-or-override";
  if (h.gap === "vocabulary-gap" || h.gap === "detection-failure")
    return "vocabulary-or-detection";
  return "non-evaluable";
}

/** Conflicting, mismatched or origin-less signal kinds are never guessed. */
function invalidAttribution(attribution: Attribution | null | undefined) {
  if (attribution === null) return true;
  if (!attribution || attribution.origin === null)
    return (attribution?.signalKind ?? null) !== null;
  return !consistentPair(attribution);
}

const isDelivery = (h: ArtworkDemandReplayRow["historical"]) =>
  h.displayStatus === "loaded" || h.displayStatus === "failed";

/** Reasons an attribution or row can never be scored, before quality. */
function rowDiagnostic(
  h: ArtworkDemandReplayRow["historical"],
  attribution: Attribution | null | undefined,
): DemandDiagnostic | null {
  if (invalidAttribution(attribution)) return "invalid";
  // Delivery events stay delivery even on legacy rows without attribution.
  if (isDelivery(h)) return "delivery";
  if (!attribution?.origin) return "historical-unknown";
  if (!reviewedMapping(attribution.requestedGenre, h))
    return "unsupported-genre";
  return null;
}

function recordedQuality(
  h: ArtworkDemandReplayRow["historical"],
  attribution: Attribution,
) {
  if (!isReportableArtworkOutcome(h.outcome) || !h.gap || !h.selectionSource)
    return "excluded";
  return effectiveQuality({
    outcome: h.outcome,
    gap: h.gap,
    selectionSource: h.selectionSource,
    displayStatus: h.displayStatus!,
    genre: h.genre,
    requestedGenre: attribution.requestedGenre,
    matchedGenre: attribution.matchedGenre,
  });
}

/** Genre the current candidate actually carries for this request, never tag order. */
function candidateGenre(
  asset: ArtworkAsset | undefined,
  genre: ArtworkDemandReplayRow["historical"]["genre"],
  type: ArtworkDemandReplayRow["historical"]["type"],
) {
  if (!asset) return null;
  if (asset.genres.includes(genre)) return genre;
  if (asset.type === "atmosphere" && asset.genres.includes("neutral"))
    return "neutral";
  return matchedFallbackGenre(genre, asset.genres, type);
}

function classify(
  row: ArtworkDemandReplayRow,
  attribution: Attribution | null | undefined,
  assets: ReadonlyMap<string, ArtworkAsset>,
): Classified {
  const h = row.historical;
  const reason = rowDiagnostic(h, attribution);
  if (reason) return { kind: "diagnostic", reason, row };
  if (h.unknownVocabulary)
    return { kind: "diagnostic", reason: UNKNOWN_VOCABULARY, row };
  if (row.current.retiredCues?.length)
    return { kind: "diagnostic", reason: RETIRED_CUE, row };
  const attributed = attribution!; // rowDiagnostic rejected missing attribution
  if (recordedQuality(h, attributed) === "excluded")
    return { kind: "diagnostic", reason: excludedReason(h), row };
  const requestedGenre = attributed.requestedGenre ?? h.genre;
  const candidate = row.current.candidateId;
  return {
    kind: "observation",
    row,
    observation: {
      type: h.type,
      requestedGenre,
      genre: h.genre,
      matchedGenre: candidateGenre(
        candidate ? assets.get(candidate) : undefined,
        h.genre,
        h.type,
      ),
      cues: [...h.knownCues, ...h.demographicCues],
      signalKind: attributed.signalKind!,
      quality: currentQuality(row, requestedGenre),
      observations: h.observationCount,
      candidateId: candidate,
      matcherVersion: h.matcherVersion,
    },
  };
}

function matches(o: PriorityObservation, filters: DemandPriorityFilters) {
  const pairs: readonly [unknown, unknown][] = [
    [filters.origin, ORIGIN_OF[o.signalKind]],
    [filters.type, o.type],
    [filters.requestedGenre, o.requestedGenre],
    [filters.quality, o.quality],
    [filters.matcherVersion, o.matcherVersion],
  ];
  return pairs.every(([expected, actual]) => !expected || actual === expected);
}

function diagnosticTotals(rows: readonly Classified[], rejected: number) {
  const totals = Object.fromEntries(
    DEMAND_DIAGNOSTICS.map((reason) => [reason, 0]),
  ) as Record<DemandDiagnostic, number>;
  for (const item of rows)
    if (item.kind === "diagnostic")
      totals[item.reason] =
        (totals[item.reason] ?? 0) + item.row.historical.observationCount;
  return { observations: totals, rejectedRows: rejected };
}

type CoverageCell = { requestedGenre: string; type: string } & Record<
  UnmetQuality | "excluded",
  number
>;
const UNCOUNTED: readonly DemandDiagnostic[] = [
  "historical-unknown",
  "invalid",
];

function coverageGenre(
  item: Classified,
  attribution: Map<string, Attribution | null>,
) {
  const h = item.row.historical;
  return item.kind === "observation"
    ? item.observation.requestedGenre
    : (attribution.get(h.signature)?.requestedGenre ?? h.genre);
}

function coverage(
  rows: readonly Classified[],
  attribution: Map<string, Attribution | null>,
) {
  const cells = new Map<string, CoverageCell>();
  for (const item of rows) {
    if (item.kind === "diagnostic" && UNCOUNTED.includes(item.reason)) continue;
    const { type, observationCount } = item.row.historical;
    const requestedGenre = coverageGenre(item, attribution);
    const key = `${requestedGenre}:${type}`;
    const cell = cells.get(key) ?? {
      requestedGenre,
      type,
      missing: 0,
      fallback: 0,
      partial: 0,
      exact: 0,
      excluded: 0,
    };
    cells.set(key, cell);
    cell[item.kind === "observation" ? item.observation.quality : "excluded"] +=
      observationCount;
  }
  return [...cells.values()].sort(
    (a, b) =>
      a.requestedGenre.localeCompare(b.requestedGenre) ||
      a.type.localeCompare(b.type),
  );
}

export interface DemandPriorityOptions extends PriorityOptions {
  filters?: DemandPriorityFilters;
  identityDemand?: unknown;
  identityVocabulary?: CompiledNpcIdentityVocabulary;
}

export interface DemandMatcherBreakdown {
  currentVersion: number;
  currentRows: number;
  currentObservations: number;
  olderRows: number;
  olderObservations: number;
  olderVersions: number[];
}

function summarizeMatcherVersions(
  observations: readonly PriorityObservation[],
) {
  const versionSet = new Set<number>();
  const olderVersionSet = new Set<number>();
  let currentRows = 0;
  let currentObservations = 0;
  let olderRows = 0;
  let olderObservations = 0;
  for (const observation of observations) {
    const version = observation.matcherVersion;
    if (typeof version === "number") versionSet.add(version);
    if (version === ARTWORK_MATCHER_VERSION) {
      currentRows += 1;
      currentObservations += observation.observations;
    } else {
      olderRows += 1;
      olderObservations += observation.observations;
      if (typeof version === "number") olderVersionSet.add(version);
    }
  }
  return {
    matcherVersions: [...versionSet].sort((a, b) => a - b),
    matcherBreakdown: {
      currentVersion: ARTWORK_MATCHER_VERSION,
      currentRows,
      currentObservations,
      olderRows,
      olderObservations,
      olderVersions: [...olderVersionSet].sort((a, b) => a - b),
    } satisfies DemandMatcherBreakdown,
  };
}

/** Validation and current-catalogue re-evaluation. Weight changes reuse this. */
export function prepareArtworkDemand(
  inputs: readonly unknown[],
  assets: readonly ArtworkAsset[],
  catalogue: ReadyArtworkCatalogue,
  vocabularies?: ReplayVocabularies,
  identityDemand?: unknown,
  identityVocabulary?: CompiledNpcIdentityVocabulary,
) {
  const attribution = attributions(inputs);
  const replay = replayArtworkDemand(
    inputs,
    assets,
    catalogue,
    undefined,
    vocabularies,
  );
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const classified = replay.rows.map((row) =>
    classify(row, attribution.get(row.historical.signature), byId),
  );
  const observations = classified.flatMap((item) =>
    item.kind === "observation" ? [item.observation] : [],
  );
  const { matcherVersions, matcherBreakdown } =
    summarizeMatcherVersions(observations);
  return {
    catalogueVersion: catalogue.catalogueVersion,
    observations,
    matcherVersions,
    matcherBreakdown,
    diagnostics: diagnosticTotals(classified, replay.rejected),
    coverage: coverage(classified, attribution),
    genresWithoutArt: ARTWORK_DEMAND_GENRES.filter(
      (genre) =>
        genre !== "neutral" &&
        !assets.some(
          (asset) =>
            catalogue.publicAssetIds.has(asset.id) &&
            asset.genres.includes(genre),
        ),
    ),
    identityReport: replayIdentityDemand(identityDemand, assets, {
      identityVocabulary,
    }),
  };
}
export type PreparedArtworkDemand = ReturnType<typeof prepareArtworkDemand>;

/** Scores prepared observations. Filters apply to the ranking only. */
export function rankPreparedDemand(
  prepared: PreparedArtworkDemand,
  options: DemandPriorityOptions = {},
) {
  const {
    filters = {},
    identityDemand: _ignoredIdentity,
    identityVocabulary: _ignoredVocab,
    ...priority
  } = options;
  return {
    version: 1,
    catalogueVersion: prepared.catalogueVersion,
    scope: "supplied-export-sample" as const,
    filters,
    qualities: UNMET_QUALITIES,
    ...rankUnmetDemand(
      prepared.observations.filter((o) => matches(o, filters)),
      priority,
    ),
    matcherVersions: prepared.matcherVersions,
    matcherBreakdown: prepared.matcherBreakdown,
    diagnostics: prepared.diagnostics,
    coverage: prepared.coverage,
    /** Genres with no public art in the supplied catalogue: a request is at best a reviewed stand-in. */
    genresWithoutArt: prepared.genresWithoutArt,
    subjectTypes: ARTWORK_DEMAND_TYPES,
    identityReport: prepared.identityReport,
  };
}

/** The shared calculation behind Admin and `scripts/artwork-backlog.ts --priority`. */
export function prioritiseArtworkDemand(
  inputs: readonly unknown[],
  assets: readonly ArtworkAsset[],
  catalogue: ReadyArtworkCatalogue,
  options: DemandPriorityOptions = {},
  vocabularies?: ReplayVocabularies,
) {
  return rankPreparedDemand(
    prepareArtworkDemand(
      inputs,
      assets,
      catalogue,
      vocabularies,
      options.identityDemand,
      options.identityVocabulary,
    ),
    options,
  );
}

export type ArtworkDemandPriorityReport = ReturnType<
  typeof prioritiseArtworkDemand
>;
