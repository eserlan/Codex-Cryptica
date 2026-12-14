import {
  buildIdentityContextSummary,
  identityGapToProposal as buildProposalFromIdentityGap,
  type ArtProposal,
  type IdentityDemandGap,
  type ProposalIdentityContext,
} from "@codex/adventure-artwork-engine/curation";
import {
  withArtworkVocabulary,
  type ArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";

/**
 * Operator UI & Studio helpers for identity-aware artwork curation (#5961).
 *
 * Step 4 (#5963) Handoff Contract:
 * - `ArtProposal.identityContext` carries versioned `requested | optional | unknown`
 *   facet requirements (`nationality`, `culturalHeritage`, `complexion`,
 *   `hairColour`, `hairTexture`) plus `variantMode` and `nonDeterministicContext: true`.
 * - `toNpcIdentityCandidate()` (`artwork-studio-identity.ts`) intentionally keeps
 *   its `#5955` strict wire shape untouched in `#5961`; `#5963` will extend
 *   `NpcIdentityProposalSchema` and `PortraitProposalLike` with
 *   `identityContext?: ProposalIdentityContext` and forward it through LLM
 *   enrichment and reviewed `ArtworkAsset` provenance metadata.
 */

/**
 * Converts an actionable `IdentityDemandGap` into an approved `ArtProposal`
 * for `ArtworkStudio`, returning `null` when covered, roleless, or signal-only.
 */
export function identityGapToProposal(
  gap: IdentityDemandGap,
  vocabulary?: ArtworkVocabulary,
): ArtProposal | null {
  const build = () => buildProposalFromIdentityGap(gap);
  const proposal = vocabulary
    ? withArtworkVocabulary(vocabulary, build)
    : build();
  if (!proposal || proposal.action === "defer") return null;
  return { ...proposal, review: "approved" };
}

const MODE_LABELS: Record<ProposalIdentityContext["variantMode"], string> = {
  "requested-identity": "Requested identity variant",
  "representative-diversity": "Representative diversity",
  "legacy-unknown": "Legacy / unknown identity",
};

/**
 * Formats plain-English lines explaining an `ArtProposal.identityContext`
 * without inventing unrequested facets or exposing private user text.
 */
export function formatIdentityContextLines(
  context: ProposalIdentityContext,
): string[] {
  const originLabel =
    context.signalOrigin === "public-generator"
      ? "public-generator"
      : "unknown origin";
  const lines = [`${MODE_LABELS[context.variantMode]} · ${originLabel}`];
  const explicitSummary = buildIdentityContextSummary(context);

  if (context.variantMode === "requested-identity") {
    lines.push(
      `Requested cue: ${explicitSummary || "none"} (other identity facets stay unknown; non-deterministic portrayal).`,
    );
    if (context.representativeVariantSuggested) {
      lines.push(
        "Multiple identities or generic demand also present for this role.",
      );
    }
    return lines;
  }

  if (context.variantMode === "representative-diversity") {
    const hints = context.representativeAppearanceHints ?? [];
    const hintText = hints.length
      ? `optional visual hints from coarse demand: ${hints.map((h) => `${h.facet}=${h.value}`).join(", ")}`
      : "all visual appearance facets left open for varied portrayal";
    lines.push(
      `Nationality & cultural heritage remain unknown (never invented); ${hintText}.`,
    );
    return lines;
  }

  const allHistorical =
    context.facets.nationality.status === "historical-unknown";
  lines.push(
    allHistorical
      ? "All identity facets are historical-unknown (legacy or pre-identity-telemetry demand; never backfilled)."
      : "All identity facets are unspecified (non-deterministic portrayal).",
  );
  return lines;
}
