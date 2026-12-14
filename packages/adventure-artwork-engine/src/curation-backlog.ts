import { CurationReviewsSchema } from "schema";
import type { ArtworkAsset } from "./catalogue";
import type { ReadyArtworkCatalogue } from "./demand-payload";
import {
  ARTWORK_MATCHER_VERSION,
  type ArtworkDemandType,
  type ArtworkDemandGenre,
} from "./demand-telemetry";
import { replayArtworkDemand, type ReplayVocabularies } from "./demand-replay";
import { withArtworkVocabulary } from "./vocabulary/active";
import { effectiveArtworkAssets } from "./vocabulary/tags";
import {
  curationEvidence,
  type CurationEvidence,
  type CurationDisposition,
} from "./curation-evidence";
import {
  artworkProposals,
  groupBy,
  mostRecent,
  sumObservations,
  type CurationReviewState,
} from "./curation-proposals";
import {
  replayIdentityDemand,
  type IdentityDemandGapReport,
} from "./curation-identity-demand";
import type { CompiledNpcIdentityVocabulary } from "./npc-identity-vocabulary";

export const CURATION_ACTIONS = [
  "generate",
  "vary",
  "defer",
  "review-metadata",
  "review-vocabulary",
  "review-identity-signal",
  "investigate-detection",
  "improve-resolver",
  "historical-review",
  "historical-candidate",
  "resolved",
  "invalid-evidence",
] as const;
export type CurationAction = (typeof CURATION_ACTIONS)[number];

export interface ArtworkBacklogOptions {
  minObservations?: number;
  limit?: number;
  offset?: number;
  type?: ArtworkDemandType;
  genre?: ArtworkDemandGenre;
  reason?: CurationAction;
  reviews?: Readonly<Record<string, CurationReviewState>>;
  /** Reviewed vocabulary documents that exported rows may name. */
  vocabularies?: ReplayVocabularies;
  /** Optional `#5960` aggregate identity-demand export (admin-only). */
  identityDemand?: unknown;
  /** Optional reviewed NPC identity lexicon overlay. */
  identityVocabulary?: CompiledNpcIdentityVocabulary;
}
const MAX_ROWS = 10_000;
export function parseCurationReviews(input: unknown) {
  return CurationReviewsSchema.parse(input);
}

const reviewActions: Partial<Record<CurationDisposition, CurationAction>> = {
  "metadata-review": "review-metadata",
  "vocabulary-review": "review-vocabulary",
  "detection-review": "investigate-detection",
  "resolver-review": "improve-resolver",
  "historical-review": "historical-review",
  "historical-candidate": "historical-candidate",
  resolved: "resolved",
  "invalid-evidence": "invalid-evidence",
};

function dispositionCounts(rows: readonly CurationEvidence[]) {
  return Object.fromEntries(
    [...groupBy(rows, (row) => row.disposition)]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, group]) => [key, sumObservations(group)]),
  ) as Partial<Record<CurationDisposition, number>>;
}

export interface CurationMatcherExclusion {
  staleMatcherRows: number;
  staleMatcherObservations: number;
  staleMatcherVersions: number[];
  legacyRows: number;
  legacyObservations: number;
}

function summarizeMatcherExclusion(
  rows: readonly CurationEvidence[],
): CurationMatcherExclusion {
  const staleMatcherVersions = new Set<number>();
  let staleMatcherRows = 0;
  let staleMatcherObservations = 0;
  let legacyRows = 0;
  let legacyObservations = 0;
  for (const row of rows) {
    if (
      row.disposition !== "historical-review" &&
      row.disposition !== "historical-candidate"
    ) {
      continue;
    }
    const { outcome, matcherVersion, observationCount } = row.historical;
    if (outcome === "unclassified") {
      legacyRows += 1;
      legacyObservations += observationCount;
    } else if (matcherVersion !== ARTWORK_MATCHER_VERSION) {
      staleMatcherRows += 1;
      staleMatcherObservations += observationCount;
      if (typeof matcherVersion === "number") {
        staleMatcherVersions.add(matcherVersion);
      }
    }
  }
  return {
    staleMatcherRows,
    staleMatcherObservations,
    staleMatcherVersions: [...staleMatcherVersions].sort((a, b) => a - b),
    legacyRows,
    legacyObservations,
  };
}

function summarize(rows: readonly CurationEvidence[]) {
  const dispositions = dispositionCounts(rows);
  const unmetObservations =
    (dispositions["art-gap"] ?? 0) + (dispositions["metadata-review"] ?? 0);
  const eligibleObservations =
    unmetObservations +
    (dispositions.covered ?? 0) +
    (dispositions.resolved ?? 0);
  return {
    signatures: rows.length,
    dispositions,
    eligibleObservations,
    unmetObservations,
    unmetShare: eligibleObservations
      ? unmetObservations / eligibleObservations
      : null,
    matcherExclusion: summarizeMatcherExclusion(rows),
  };
}

function byTypeGenre(rows: readonly CurationEvidence[]) {
  return [
    ...groupBy(rows, (row) => `${row.historical.type}:${row.historical.genre}`),
  ]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, group]) => ({
      type: group[0]!.historical.type,
      genre: group[0]!.historical.genre,
      ...summarize(group),
    }));
}

const reviewKey = (row: CurationEvidence) =>
  [
    row.historical.type,
    row.historical.genre,
    row.disposition,
    row.identity?.archetype ?? "unidentified",
  ].join(":");
function reviewFindings(rows: readonly CurationEvidence[]) {
  const groups = groupBy(
    rows.filter((row) => reviewActions[row.disposition]),
    reviewKey,
  );
  return [...groups]
    .map(([key, group]) => {
      const first = group[0]!;
      return {
        key,
        type: first.historical.type,
        genre: first.historical.genre,
        action: reviewActions[first.disposition]!,
        archetype: first.identity?.archetype ?? "unidentified",
        observations: sumObservations(group),
        distinctSignatures: group.length,
        lastSeenAt: mostRecent(group),
        evidenceSignatures: group.map((row) => row.historical.signature),
      };
    })
    .sort(
      (a, b) => b.observations - a.observations || a.key.localeCompare(b.key),
    );
}

function includesFilter(
  item: {
    type: ArtworkDemandType;
    genre: ArtworkDemandGenre;
    action: CurationAction;
  },
  options: ArtworkBacklogOptions,
): boolean {
  return (
    (!options.type || item.type === options.type) &&
    (!options.genre || item.genre === options.genre) &&
    (!options.reason || item.action === options.reason)
  );
}

function boundedOption(value: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum)
    throw new Error("Invalid backlog limits");
  return value;
}

function boundedOffset(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error("Invalid backlog offset");
  }
  return value;
}

function identityReviewFindings(
  identityReport: IdentityDemandGapReport | null,
) {
  if (!identityReport) return [];
  const findings: ReturnType<typeof reviewFindings> = [];
  if (identityReport.rejected) {
    findings.push({
      key: "npc:neutral:invalid-evidence:identity-demand",
      type: "npc",
      genre: "neutral",
      action: "invalid-evidence",
      archetype: "identity-demand",
      observations: identityReport.summary.rejectedRows,
      distinctSignatures: 1,
      lastSeenAt: null,
      evidenceSignatures: [],
    });
    return findings;
  }
  for (const diag of identityReport.statusSummary) {
    findings.push({
      key: `npc:neutral:review-identity-signal:${diag.facet}-${diag.resolution}`,
      type: "npc",
      genre: "neutral",
      action: "review-identity-signal",
      archetype: `${diag.facet}-${diag.resolution}`,
      observations: diag.observationCount,
      distinctSignatures: diag.distinctDays,
      lastSeenAt: null,
      evidenceSignatures: [],
    });
  }
  if (identityReport.summary.unknownVocabularyRows > 0) {
    findings.push({
      key: "npc:neutral:review-vocabulary:identity-vocabulary",
      type: "npc",
      genre: "neutral",
      action: "review-vocabulary",
      archetype: "identity-vocabulary",
      observations: identityReport.summary.unknownVocabularyObservations,
      distinctSignatures: identityReport.summary.unknownVocabularyRows,
      lastSeenAt: null,
      evidenceSignatures: [],
    });
  }
  return findings;
}

/** Read-only curation from anonymous, bounded observations. No new reports,
 * historical count writes, image generation or guessed raw vocabulary. */
export function buildArtworkBacklog(
  inputs: readonly unknown[],
  assets: readonly ArtworkAsset[],
  catalogue: ReadyArtworkCatalogue,
  options: ArtworkBacklogOptions = {},
) {
  if (inputs.length > MAX_ROWS)
    throw new Error("Backlog input exceeds row limit");
  const minimum = boundedOption(
    options.minObservations ?? 5,
    Number.MAX_SAFE_INTEGER,
  );
  const limit = boundedOption(options.limit ?? 10, 100);
  const offset = boundedOffset(options.offset ?? 0);
  const replay = replayArtworkDemand(
    inputs,
    assets,
    catalogue,
    undefined,
    options.vocabularies,
  );
  const identityReport = replayIdentityDemand(options.identityDemand, assets, {
    identityVocabulary: options.identityVocabulary,
  });
  // Rows under a vocabulary we do not hold cannot be judged: count, never propose.
  const judged = replay.rows.filter((row) => !row.historical.unknownVocabulary);
  const unjudged = replay.rows.length - judged.length;
  const publicAssets = assets
    .filter((asset) => catalogue.publicAssetIds.has(asset.id))
    .toSorted((a, b) => a.id.localeCompare(b.id));
  const historicalAssetsByVersion = new Map<
    string,
    ReadonlyMap<string, ArtworkAsset>
  >();
  for (const [version, vocab] of options.vocabularies ?? []) {
    const effective = withArtworkVocabulary(vocab, () =>
      effectiveArtworkAssets(assets, vocab),
    );
    historicalAssetsByVersion.set(
      version,
      new Map(
        effective
          .filter(
            (asset) => !asset.withdrawn && asset.review.status === "approved",
          )
          .map((asset) => [asset.id, asset]),
      ),
    );
  }
  const evidence = judged.map((row) =>
    curationEvidence(row, catalogue, publicAssets, historicalAssetsByVersion),
  );
  sumObservations(evidence); // Guard exact arithmetic before per-category totals.
  const proposals = artworkProposals(
    evidence,
    assets,
    minimum,
    options.reviews ?? {},
    identityReport,
  ).filter((item) => includesFilter(item, options));
  const reviews = [
    ...reviewFindings(evidence),
    ...identityReviewFindings(identityReport),
  ].filter((item) => includesFilter(item, options));
  const filteredIdentityGaps = identityReport
    ? identityReport.gaps.filter(
        (gap) =>
          (!options.type || options.type === "npc") &&
          (!options.genre || gap.requestedGenre === options.genre),
      )
    : undefined;
  return {
    version: 1,
    catalogueVersion: catalogue.catalogueVersion,
    matcherVersion: ARTWORK_MATCHER_VERSION,
    countUnit: "observations" as const,
    scope: "supplied-export-sample" as const,
    minObservations: minimum,
    summary: {
      acceptedSignatures: evidence.length,
      rejectedRows: replay.rejected + unjudged,
      ...summarize(evidence),
    },
    byTypeGenre: byTypeGenre(evidence),
    totalProposals: proposals.length,
    proposals: proposals.slice(offset, offset + limit),
    reviews,
    evidence,
    ...(identityReport
      ? {
          identitySummary: identityReport.summary,
          identityGaps: filteredIdentityGaps ?? [],
        }
      : {}),
  };
}

export type ArtworkBacklogReport = ReturnType<typeof buildArtworkBacklog>;
