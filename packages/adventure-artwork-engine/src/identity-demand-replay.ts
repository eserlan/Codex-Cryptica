import {
  qualityOfEvidence,
  type ArtworkCandidateQuality,
} from "./artwork-outcomes";
import type { ArtworkAsset } from "./catalogue";
import {
  replayIdentityDemand,
  type IdentityCurationDisposition,
  type IdentityDemandGap,
  type ReplayIdentityDemandOptions,
} from "./curation-identity-demand";
import type { ReadyArtworkCatalogue } from "./demand-payload";
import {
  ARTWORK_MATCHER_VERSION,
  type ArtworkDemandGenre,
} from "./demand-telemetry";
import type {
  IdentityCoverageStatus,
  NpcIdentityQuery,
} from "./identity-matching";
import { matchArtworkWithEvidence } from "./matching";
import {
  IDENTITY_DEMAND_FACETS,
  type IdentityDemandCoverage,
  type IdentityDemandFacet,
} from "./vocabulary/identity-demand";

export interface FacetCoverageSummary {
  readonly totalObservations: number;
  readonly matchedIdentity: number;
  readonly genericFallback: number;
  readonly abstentionOrGap: number;
}

export interface EvaluatedIdentityDemandItem {
  readonly key: string;
  readonly requestedGenre: ArtworkDemandGenre;
  readonly roleCue: string;
  readonly facet: IdentityDemandFacet;
  readonly value: string;
  readonly evaluableObservations: number;
  readonly matchedAssetId: string | null;
  readonly identityCoverage: IdentityCoverageStatus | "unmatched";
  readonly candidateQuality: ArtworkCandidateQuality;
  readonly disposition: IdentityCurationDisposition;
}

export interface IdentityDemandCoverageReport {
  readonly present: true;
  readonly rejected: boolean;
  readonly matcherVersion: number;
  readonly catalogueVersion: string;
  readonly coverageCounts: IdentityDemandCoverage;
  readonly suppressed: {
    readonly cells: number;
    readonly observations: number;
  };
  readonly byFacet: Record<IdentityDemandFacet, FacetCoverageSummary>;
  readonly items: readonly EvaluatedIdentityDemandItem[];
}

function emptyFacetTotals(): Record<IdentityDemandFacet, FacetCoverageSummary> {
  return Object.fromEntries(
    IDENTITY_DEMAND_FACETS.map((facet) => [
      facet,
      {
        totalObservations: 0,
        matchedIdentity: 0,
        genericFallback: 0,
        abstentionOrGap: 0,
      },
    ]),
  ) as Record<IdentityDemandFacet, FacetCoverageSummary>;
}

function queryForFacetValue(
  facet: IdentityDemandFacet,
  value: string,
): NpcIdentityQuery {
  switch (facet) {
    case "nationality":
      return { nationalityStatus: "explicit", nationality: [value] };
    case "culturalHeritage":
      return { culturalHeritageStatus: "explicit", culturalHeritage: [value] };
    case "complexion":
      return { complexionStatus: "explicit", complexion: value };
    case "hairColour":
      return { hairColourStatus: "explicit", hairColour: [value] };
    case "hairTexture":
      return { hairTextureStatus: "explicit", hairTexture: value };
  }
}

function evaluateGapItem(
  gap: IdentityDemandGap,
  publicNpcs: readonly ArtworkAsset[],
): EvaluatedIdentityDemandItem {
  const match =
    gap.roleCue !== "" && gap.evaluableObservations > 0
      ? matchArtworkWithEvidence(publicNpcs, {
          type: "npc",
          genre: gap.requestedGenre,
          primaryCues: [gap.roleCue],
          npcIdentity: queryForFacetValue(gap.facet, gap.value),
        })
      : null;

  return {
    key: gap.key,
    requestedGenre: gap.requestedGenre,
    roleCue: gap.roleCue,
    facet: gap.facet,
    value: gap.value,
    evaluableObservations: gap.evaluableObservations,
    matchedAssetId: match?.asset.id ?? null,
    identityCoverage: match?.evidence.identityCoverage ?? "unmatched",
    candidateQuality: qualityOfEvidence(match?.evidence),
    disposition: gap.disposition,
  };
}

/** Evaluates `#5960` aggregate identity demand against reviewed v12 matcher metadata. */
export function evaluateIdentityDemandCoverage(
  identityExport: unknown,
  assets: readonly ArtworkAsset[],
  catalogue: ReadyArtworkCatalogue,
  options: ReplayIdentityDemandOptions = {},
): IdentityDemandCoverageReport | null {
  const publicNpcs = assets.filter(
    (asset) =>
      asset.type === "npc" &&
      !asset.withdrawn &&
      asset.review.status === "approved" &&
      catalogue.publicAssetIds.has(asset.id),
  );
  const report = replayIdentityDemand(identityExport, publicNpcs, options);
  if (!report) return null;

  const byFacet = emptyFacetTotals();
  if (report.rejected) {
    return {
      present: true,
      rejected: true,
      matcherVersion: ARTWORK_MATCHER_VERSION,
      catalogueVersion: catalogue.catalogueVersion,
      coverageCounts: report.summary.coverage,
      suppressed: report.summary.suppressed,
      byFacet,
      items: [],
    };
  }

  const allGroups = [...report.gaps, ...report.summary.rolelessItems];
  const items = allGroups.map((gap) => evaluateGapItem(gap, publicNpcs));
  for (const item of items) {
    const obs = item.evaluableObservations;
    if (obs <= 0) continue;
    const prev = byFacet[item.facet];
    const matched = item.identityCoverage === "complete" ? obs : 0;
    const fallback =
      item.matchedAssetId !== null && item.identityCoverage !== "complete"
        ? obs
        : 0;
    const gapCount = item.matchedAssetId === null ? obs : 0;
    byFacet[item.facet] = {
      totalObservations: prev.totalObservations + obs,
      matchedIdentity: prev.matchedIdentity + matched,
      genericFallback: prev.genericFallback + fallback,
      abstentionOrGap: prev.abstentionOrGap + gapCount,
    };
  }

  return {
    present: true,
    rejected: false,
    matcherVersion: ARTWORK_MATCHER_VERSION,
    catalogueVersion: catalogue.catalogueVersion,
    coverageCounts: report.summary.coverage,
    suppressed: report.summary.suppressed,
    byFacet,
    items,
  };
}
