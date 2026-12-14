import type { ArtworkAsset } from "./catalogue";
import type { ArtworkDemandType, ArtworkDemandGenre } from "./demand-telemetry";
import type { CurationEvidence } from "./curation-evidence";
import { isNpcAncestryCue, isNpcPersonCue } from "./cues";
import {
  coversIdentity,
  curationIdentity,
  type CurationIdentity,
  type ProposalIdentityContext,
} from "./curation-identity";
import type { IdentityDemandGapReport } from "./curation-identity-demand";
import {
  identityGapToProposal,
  identityProposalsFromReport,
  v4ProposalIdentityContext,
} from "./curation-identity-proposals";
import type {
  IdentityDemandFacet,
  IdentityDemandOutcomeBucket,
} from "./vocabulary/identity-demand";

import type { CurationReviewState } from "schema";
export { CURATION_REVIEW_STATES, type CurationReviewState } from "schema";
export { identityGapToProposal };

type ArtAction = "generate" | "vary" | "defer";
type GapEvidence = CurationEvidence & { identity: CurationIdentity };

export interface ProposalIdentityEvidenceSummary {
  readonly countUnit: "facet-observations";
  readonly origin: "public-generator";
  readonly facet: IdentityDemandFacet;
  readonly value: string;
  readonly distinctDaysAtLeast: number;
  readonly thresholdMet: boolean;
  readonly byOutcome: Readonly<Record<IdentityDemandOutcomeBucket, number>>;
}

export interface ArtProposal {
  key: string;
  type: ArtworkDemandType;
  genre: ArtworkDemandGenre;
  archetype: string;
  action: ArtAction;
  review: CurationReviewState;
  unmetObservations: number;
  coverableObservations: number;
  remainingObservations: number;
  distinctSignatures: number;
  lastSeenAt: string | null;
  requiredPrimary: string[];
  requiredDemographic: string[];
  optionalCues: string[];
  evidenceSignatures: string[];
  existingArchetypeAssetIds: string[];
  variantSearchLimited: boolean;
  brief: { prompt: string; rationale: string } | null;
  countUnit?: "observations" | "facet-observations";
  existingIdentityAssetIds?: string[];
  identityContext?: ProposalIdentityContext;
  identityDemand?: ProposalIdentityEvidenceSummary;
}

/** At most 32 observed variants tested per archetype, even for a huge export. */
const MAX_VARIANTS = 32;

export function sumObservations(rows: readonly CurationEvidence[]): number {
  const total = rows.reduce(
    (count, row) => count + row.historical.observationCount,
    0,
  );
  if (!Number.isSafeInteger(total))
    throw new Error("Observation counts exceed safe integer range");
  return total;
}

export function mostRecent(rows: readonly CurationEvidence[]): string | null {
  return rows.reduce<string | null>((date, row) => {
    const seen = row.historical.lastSeenAt;
    if (seen === null) return date;
    return date === null || seen > date ? seen : date;
  }, null);
}

export function groupBy<T>(
  items: readonly T[],
  key: (item: T) => string,
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const groupKey = key(item);
    const prior = groups.get(groupKey);
    if (prior) prior.push(item);
    else groups.set(groupKey, [item]);
  }
  return groups;
}

function identityKey(
  type: ArtworkDemandType,
  genre: ArtworkDemandGenre,
  archetype: string,
): string {
  return [type, genre, archetype].join(":");
}

function groupKey(row: GapEvidence): string {
  return identityKey(
    row.historical.type,
    row.historical.genre,
    row.identity.archetype,
  );
}

function variantKey(identity: CurationIdentity): string {
  return [
    identity.requiredPrimary.join("+"),
    identity.requiredDemographic.join("+") || "any",
  ].join(":");
}

type Variant = {
  identity: CurationIdentity;
  observations: number;
  key: string;
};
function variants(rows: readonly GapEvidence[]): Variant[] {
  return [...groupBy(rows, (row) => variantKey(row.identity))]
    .map(([key, group]) => ({
      key,
      identity: group[0]!.identity,
      observations: sumObservations(group),
    }))
    .sort(
      (a, b) => b.observations - a.observations || a.key.localeCompare(b.key),
    );
}

type Choice = { variant: Variant; covered: GapEvidence[]; count: number };
function chooseVariant(
  rows: readonly GapEvidence[],
  options: readonly Variant[],
): Choice {
  const choices = options.slice(0, MAX_VARIANTS).map((variant) => {
    const covered = rows.filter((row) =>
      coversIdentity(variant.identity, row.identity),
    );
    return { variant, covered, count: sumObservations(covered) };
  });
  return choices.sort(
    (a, b) =>
      b.count - a.count ||
      b.covered.length - a.covered.length ||
      a.variant.key.localeCompare(b.variant.key),
  )[0]!;
}

function sharedOptional(
  rows: readonly GapEvidence[],
  identity: CurationIdentity,
): string[] {
  const mandatory = new Set([
    ...identity.requiredPrimary,
    ...identity.requiredDemographic,
  ]);
  return rows[0]!.identity.optionalCues.filter(
    (cue) =>
      !mandatory.has(cue) &&
      rows.every((row) => row.identity.optionalCues.includes(cue)),
  );
}

function assetArchetypes(asset: ArtworkAsset): string[] {
  if (asset.type === "npc")
    return asset.primaryCues.filter(
      (cue) => isNpcPersonCue(cue) && !isNpcAncestryCue(cue),
    );
  const identity = curationIdentity(
    asset.type,
    asset.type === "atmosphere"
      ? [...asset.primaryCues, ...asset.moodCues, ...asset.timeCues]
      : asset.primaryCues,
    asset.demographicCues ?? [],
  );
  return identity ? [identity.archetype] : [];
}

function reviewedArchetypes(
  assets: readonly ArtworkAsset[],
): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const asset of assets) {
    for (const archetype of assetArchetypes(asset)) {
      for (const genre of asset.genres) {
        const key = identityKey(asset.type, genre, archetype);
        const prior = index.get(key);
        if (prior) prior.push(asset.id);
        else index.set(key, [asset.id]);
      }
    }
  }
  return index;
}

const style: Record<ArtworkDemandType, string> = {
  npc: "painterly tabletop RPG character portrait, vertical 3:4",
  monster:
    "painterly tabletop RPG creature illustration, clear full-body silhouette, vertical 3:4",
  location: "painterly tabletop RPG environment, wide landscape 16:9",
  scene: "painterly tabletop RPG event scene, wide landscape 16:9",
  atmosphere:
    "painterly tabletop RPG atmospheric environment, wide landscape 16:9",
};

function artBrief(
  type: ArtworkDemandType,
  genre: ArtworkDemandGenre,
  identity: CurationIdentity,
  optional: readonly string[],
  action: ArtAction,
) {
  if (action === "defer") return null;
  const label = identity.archetype
    .replaceAll("+", " and ")
    .replaceAll("-", " ");
  const traits = [...identity.requiredPrimary, ...identity.requiredDemographic]
    .join(", ")
    .replaceAll("-", " ");
  const context = optional.length
    ? `, optional context: ${optional.join(", ").replaceAll("-", " ")}`
    : "";
  return {
    prompt: `${genre.replaceAll("-", " ")}, illustration of ${label}, required visual details: ${traits}${context}, ${style[type]}, atmospheric lighting, no text, watermarks, borders or UI`,
    rationale:
      action === "vary"
        ? "Reviewed catalogue contains the archetype, but not the requested hard facets."
        : "No reviewed direct candidate covers the requested archetype and mandatory facets.",
  };
}

function actionFor(
  count: number,
  minimum: number,
  existing: boolean,
): ArtAction {
  if (count < minimum) return "defer";
  return existing ? "vary" : "generate";
}

function createProposal(
  group: readonly GapEvidence[],
  archetypes: ReadonlyMap<string, string[]>,
  minimum: number,
  reviews: Readonly<Record<string, CurationReviewState>>,
  identityReport: IdentityDemandGapReport | null,
): ArtProposal {
  const first = group[0]!;
  const { type, genre } = first.historical;
  const base = groupKey(first);
  const options = variants(group);
  const { variant, covered, count } = chooseVariant(group, options);
  const { archetype, requiredPrimary, requiredDemographic } = variant.identity;
  const key = `${base}:${variant.key}`;
  const unmetObservations = sumObservations(group);
  const existingArchetypeAssetIds = [...(archetypes.get(base) ?? [])].sort();
  const action = actionFor(
    count,
    minimum,
    existingArchetypeAssetIds.length > 0,
  );
  const optionalCues = sharedOptional(covered, variant.identity);
  const identityContext = v4ProposalIdentityContext(
    type,
    genre,
    archetype,
    identityReport,
  );
  return {
    key,
    type,
    genre,
    archetype,
    action,
    review: reviews[key] ?? "pending",
    unmetObservations,
    coverableObservations: count,
    remainingObservations: unmetObservations - count,
    distinctSignatures: covered.length,
    lastSeenAt: mostRecent(covered),
    requiredPrimary,
    requiredDemographic,
    optionalCues,
    evidenceSignatures: covered.map((row) => row.historical.signature),
    existingArchetypeAssetIds,
    variantSearchLimited: options.length > MAX_VARIANTS,
    brief: artBrief(type, genre, variant.identity, optionalCues, action),
    countUnit: "observations",
    identityContext,
  };
}

function actionable(proposal: ArtProposal): number {
  if (proposal.action === "defer") return 0;
  return proposal.review === "pending" || proposal.review === "approved"
    ? 1
    : 0;
}

function hasUnmetOrPartial(proposal: ArtProposal): number {
  if (proposal.countUnit !== "facet-observations" || !proposal.identityDemand) {
    return 1;
  }
  const { missing, fallback, partial } = proposal.identityDemand.byOutcome;
  return missing + fallback + partial > 0 ? 1 : 0;
}

function rank(a: ArtProposal, b: ArtProposal): number {
  return (
    actionable(b) - actionable(a) ||
    hasUnmetOrPartial(b) - hasUnmetOrPartial(a) ||
    b.coverableObservations - a.coverableObservations ||
    b.distinctSignatures - a.distinctSignatures ||
    (b.lastSeenAt ?? "").localeCompare(a.lastSeenAt ?? "") ||
    a.key.localeCompare(b.key)
  );
}

export function artworkProposals(
  evidence: readonly CurationEvidence[],
  assets: readonly ArtworkAsset[],
  minimum: number,
  reviews: Readonly<Record<string, CurationReviewState>>,
  identityReport: IdentityDemandGapReport | null = null,
): ArtProposal[] {
  const gaps = evidence.filter(
    (row): row is GapEvidence =>
      row.disposition === "art-gap" && row.identity !== null,
  );
  const archetypes = reviewedArchetypes(
    assets.filter(
      (asset) => !asset.withdrawn && asset.review.status === "approved",
    ),
  );
  const v4Proposals = [...groupBy(gaps, groupKey).values()].map((group) =>
    createProposal(group, archetypes, minimum, reviews, identityReport),
  );
  const identityProposals = identityProposalsFromReport(
    identityReport,
    minimum,
    reviews,
  );
  return [...v4Proposals, ...identityProposals].sort(rank);
}
