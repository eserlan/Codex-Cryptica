import { z } from "zod";
import type { ArtworkAsset } from "./catalogue";
import type { ReadyArtworkCatalogue } from "./demand-payload";
import {
  replayArtworkDemand,
  type ArtworkDemandReplayRow,
} from "./demand-replay";
import {
  ARTWORK_DEMAND_GENRES,
  ARTWORK_DEMAND_TYPES,
  isCatalogueVersion,
  isReportableArtworkOutcome,
  type ArtworkDemandType,
} from "./demand-telemetry";
import {
  REQUESTED_GENRES,
  UNREVIEWED_REQUESTED_GENRES,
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
  requestedGenre: z.enum(REQUESTED_GENRES).nullish().default(null),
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
export type DemandDiagnostic = (typeof DEMAND_DIAGNOSTICS)[number];

export interface DemandPriorityFilters {
  origin?: DemandOrigin;
  type?: ArtworkDemandType;
  requestedGenre?: RequestedGenre;
  quality?: UnmetQuality;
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

function classify(
  row: ArtworkDemandReplayRow,
  attribution: Attribution | null | undefined,
): Classified {
  const h = row.historical;
  const diagnostic = (reason: DemandDiagnostic): Classified => ({
    kind: "diagnostic",
    reason,
    row,
  });
  if (attribution === null) return diagnostic("invalid");
  if (!attribution || attribution.origin === null)
    return diagnostic(
      attribution?.signalKind == null ? "historical-unknown" : "invalid",
    );
  if (!consistentPair(attribution)) return diagnostic("invalid");
  if (h.displayStatus !== "not-observed") return diagnostic("delivery");
  if (!reviewedMapping(attribution.requestedGenre, h))
    return diagnostic("unsupported-genre");
  if (!isReportableArtworkOutcome(h.outcome) || !h.gap || !h.selectionSource)
    return diagnostic("non-evaluable");
  const recorded = effectiveQuality({
    outcome: h.outcome,
    gap: h.gap,
    selectionSource: h.selectionSource,
    displayStatus: h.displayStatus,
    genre: h.genre,
    requestedGenre: attribution.requestedGenre,
    matchedGenre: attribution.matchedGenre,
  });
  if (recorded === "excluded") return diagnostic(excludedReason(h));
  const requestedGenre = attribution.requestedGenre ?? h.genre;
  const candidate = row.current.candidateId;
  return {
    kind: "observation",
    row,
    observation: {
      type: h.type,
      requestedGenre,
      genre: h.genre,
      matchedGenre: candidate ? h.genre : null,
      cues: [...h.knownCues, ...h.demographicCues],
      signalKind: attribution.signalKind!,
      quality: currentQuality(row, requestedGenre),
      observations: h.observationCount,
      candidateId: candidate,
    },
  };
}

function matches(o: PriorityObservation, filters: DemandPriorityFilters) {
  return (
    (!filters.origin || ORIGIN_OF[o.signalKind] === filters.origin) &&
    (!filters.type || o.type === filters.type) &&
    (!filters.requestedGenre || o.requestedGenre === filters.requestedGenre) &&
    (!filters.quality || o.quality === filters.quality)
  );
}

function diagnosticTotals(rows: readonly Classified[], rejected: number) {
  const totals = Object.fromEntries(
    DEMAND_DIAGNOSTICS.map((reason) => [reason, 0]),
  ) as Record<DemandDiagnostic, number>;
  for (const item of rows)
    if (item.kind === "diagnostic")
      totals[item.reason] += item.row.historical.observationCount;
  return { observations: totals, rejectedRows: rejected };
}

type CoverageCell = Record<UnmetQuality | "excluded", number>;
function coverage(
  rows: readonly Classified[],
  attribution: Map<string, Attribution | null>,
) {
  const cells = new Map<
    string,
    { requestedGenre: string; type: string } & CoverageCell
  >();
  for (const item of rows) {
    if (item.kind === "diagnostic" && item.reason === "historical-unknown")
      continue;
    if (item.kind === "diagnostic" && item.reason === "invalid") continue;
    const h = item.row.historical;
    const requestedGenre =
      item.kind === "observation"
        ? item.observation.requestedGenre
        : (attribution.get(h.signature)?.requestedGenre ?? h.genre);
    const key = `${requestedGenre}:${h.type}`;
    const cell = cells.get(key) ?? {
      requestedGenre,
      type: h.type,
      missing: 0,
      fallback: 0,
      partial: 0,
      exact: 0,
      excluded: 0,
    };
    cells.set(key, cell);
    cell[item.kind === "observation" ? item.observation.quality : "excluded"] +=
      h.observationCount;
  }
  return [...cells.values()].sort(
    (a, b) =>
      a.requestedGenre.localeCompare(b.requestedGenre) ||
      a.type.localeCompare(b.type),
  );
}

export interface DemandPriorityOptions extends PriorityOptions {
  filters?: DemandPriorityFilters;
}

/** The shared calculation behind Admin and `scripts/artwork-backlog.ts --priority`. */
export function prioritiseArtworkDemand(
  inputs: readonly unknown[],
  assets: readonly ArtworkAsset[],
  catalogue: ReadyArtworkCatalogue,
  options: DemandPriorityOptions = {},
) {
  const attribution = attributions(inputs);
  const replay = replayArtworkDemand(inputs, assets, catalogue);
  const classified = replay.rows.map((row) =>
    classify(row, attribution.get(row.historical.signature)),
  );
  const observations = classified.flatMap((item) =>
    item.kind === "observation" ? [item.observation] : [],
  );
  const filters = options.filters ?? {};
  const { filters: _ignored, ...priority } = options;
  return {
    version: 1,
    catalogueVersion: catalogue.catalogueVersion,
    scope: "supplied-export-sample" as const,
    filters,
    qualities: UNMET_QUALITIES,
    ...rankUnmetDemand(
      observations.filter((o) => matches(o, filters)),
      priority,
    ),
    diagnostics: diagnosticTotals(classified, replay.rejected),
    coverage: coverage(classified, attribution),
    /** Not reported at all, which is not the same as zero demand. */
    unreportedGenres: [...UNREVIEWED_REQUESTED_GENRES],
    subjectTypes: ARTWORK_DEMAND_TYPES,
  };
}

export type ArtworkDemandPriorityReport = ReturnType<
  typeof prioritiseArtworkDemand
>;
