import {
  legacyUnknownIdentityContext,
  representativeIdentityContext,
  requestedIdentityContext,
  type ProposalIdentityContext,
} from "./curation-identity";
import {
  FACET_LABELS,
  type IdentityDemandGap,
  type IdentityDemandGapReport,
} from "./curation-identity-demand";
import type { ArtProposal, CurationReviewState } from "./curation-proposals";
import type { ArtworkDemandGenre, ArtworkDemandType } from "./demand-telemetry";

const NPC_STYLE = "painterly tabletop RPG character portrait, vertical 3:4";
const MAX_IDENTITY_VARIANTS = 32;

export function v4ProposalIdentityContext(
  type: ArtworkDemandType,
  genre: ArtworkDemandGenre,
  archetype: string,
  identityReport: IdentityDemandGapReport | null,
): ProposalIdentityContext {
  if (type !== "npc") {
    return legacyUnknownIdentityContext("unspecified");
  }
  if (!identityReport || identityReport.rejected) {
    return legacyUnknownIdentityContext("historical-unknown");
  }
  const cov = identityReport.summary.coverage;
  const hasPostRolloutSignals =
    cov.explicit + cov.unspecified + cov.ambiguous + cov.contradictory > 0;
  if (!hasPostRolloutSignals) {
    return legacyUnknownIdentityContext("historical-unknown");
  }
  const distinctRoleIdentities = identityReport.gaps.filter(
    (gap) => gap.requestedGenre === genre && gap.roleCue === archetype,
  ).length;
  if (cov.unspecified > 0 || distinctRoleIdentities >= 2) {
    return representativeIdentityContext({
      hints: identityReport.representativeHints,
    });
  }
  return legacyUnknownIdentityContext("unspecified");
}

function identityBrief(
  gap: IdentityDemandGap,
  action: "generate" | "vary" | "defer",
): { prompt: string; rationale: string } | null {
  if (action === "defer") return null;
  const roleLabel = gap.roleCue.replaceAll("-", " ");
  const facetLabel = FACET_LABELS[gap.facet];
  const valueLabel = gap.value.replaceAll("-", " ");
  return {
    prompt: `${gap.requestedGenre.replaceAll("-", " ")}, illustration of ${roleLabel}, requested identity context (${facetLabel}: ${valueLabel}, non-deterministic visual portrayal), ${NPC_STYLE}, atmospheric lighting, no text, watermarks, borders or UI`,
    rationale:
      action === "vary"
        ? `Reviewed catalogue has generic role coverage (${gap.existingArchetypeAssetIds.join(", ")}), but lacks reviewed ${facetLabel} (${valueLabel}) coverage (${gap.evaluableObservations} facet-observations over ${gap.distinctDaysAtLeast}+ days from public-generator).`
        : `No reviewed portrait covers ${roleLabel} with ${facetLabel} (${valueLabel}) in ${gap.requestedGenre} (${gap.evaluableObservations} facet-observations over ${gap.distinctDaysAtLeast}+ days from public-generator).`,
  };
}

/** Converts an actionable merged identity-demand gap into an `ArtProposal`. */
export function identityGapToProposal(
  gap: IdentityDemandGap,
  options: {
    minimum?: number;
    reviews?: Readonly<Record<string, CurationReviewState>>;
    representativeVariantSuggested?: boolean;
    variantSearchLimited?: boolean;
  } = {},
): ArtProposal | null {
  if (
    (gap.disposition !== "identity-art-gap" &&
      gap.disposition !== "identity-variant-gap") ||
    gap.evaluableObservations <= 0 ||
    gap.roleCue === ""
  ) {
    return null;
  }
  const minimum = options.minimum ?? 5;
  const action: "generate" | "vary" | "defer" =
    gap.evaluableObservations < minimum
      ? "defer"
      : gap.existingArchetypeAssetIds.length > 0
        ? "vary"
        : "generate";
  const review = options.reviews?.[gap.key] ?? "pending";
  return {
    key: gap.key,
    type: "npc",
    genre: gap.requestedGenre,
    archetype: gap.roleCue,
    action,
    review,
    unmetObservations: gap.evaluableObservations,
    coverableObservations: gap.evaluableObservations,
    remainingObservations: 0,
    distinctSignatures: gap.mergedBuckets,
    lastSeenAt: null,
    requiredPrimary: [gap.roleCue],
    requiredDemographic: [],
    optionalCues: [],
    evidenceSignatures: [],
    existingArchetypeAssetIds: [...gap.existingArchetypeAssetIds],
    existingIdentityAssetIds: [...gap.existingIdentityAssetIds],
    variantSearchLimited: options.variantSearchLimited ?? false,
    brief: identityBrief(gap, action),
    countUnit: "facet-observations",
    identityContext: requestedIdentityContext(gap.facet, gap.value, {
      representativeVariantSuggested:
        options.representativeVariantSuggested ?? false,
    }),
    identityDemand: {
      countUnit: "facet-observations",
      origin: "public-generator",
      facet: gap.facet,
      value: gap.value,
      distinctDaysAtLeast: gap.distinctDaysAtLeast,
      thresholdMet: gap.thresholdMet,
      byOutcome: gap.byOutcome,
    },
  };
}

export function identityProposalsFromReport(
  identityReport: IdentityDemandGapReport | null,
  minimum: number,
  reviews: Readonly<Record<string, CurationReviewState>>,
): ArtProposal[] {
  if (!identityReport || identityReport.rejected) return [];
  const actionableGaps = identityReport.gaps.filter(
    (gap) =>
      gap.disposition === "identity-art-gap" ||
      gap.disposition === "identity-variant-gap",
  );
  const grouped = new Map<string, IdentityDemandGap[]>();
  for (const gap of actionableGaps) {
    const key = `${gap.requestedGenre}:${gap.roleCue}`;
    const list = grouped.get(key);
    if (list) list.push(gap);
    else grouped.set(key, [gap]);
  }
  const proposals: ArtProposal[] = [];
  for (const group of grouped.values()) {
    const sorted = [...group].sort((a, b) => {
      const aUnmet =
        a.byOutcome.missing + a.byOutcome.fallback + a.byOutcome.partial;
      const bUnmet =
        b.byOutcome.missing + b.byOutcome.fallback + b.byOutcome.partial;
      return (
        bUnmet - aUnmet ||
        b.evaluableObservations - a.evaluableObservations ||
        b.distinctDaysAtLeast - a.distinctDaysAtLeast ||
        a.key.localeCompare(b.key)
      );
    });
    const limited = sorted.length > MAX_IDENTITY_VARIANTS;
    const representativeSuggested =
      identityReport.summary.coverage.unspecified > 0 || sorted.length > 1;
    for (const gap of sorted.slice(0, MAX_IDENTITY_VARIANTS)) {
      const proposal = identityGapToProposal(gap, {
        minimum,
        reviews,
        representativeVariantSuggested: representativeSuggested,
        variantSearchLimited: limited,
      });
      if (proposal) proposals.push(proposal);
    }
  }
  return proposals;
}
