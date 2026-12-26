import type { ArtworkAsset } from "./catalogue";
import {
  isNpcAncestryCue,
  isNpcFeatureCue,
  isKnownArtworkCue,
  normalizeArtworkCues,
} from "./cues";
import { partitionVisualCues } from "./visual-cues";
import { type ArtworkGenreOrUnmapped } from "./genres";
import {
  compatibleGenre,
  compatibleSubject,
  isSpecificRole,
  type QuerySets,
} from "./matching-compatibility";
import { scoreEvidence } from "./matching-score";
import { KNOWN_ROLE_CUES } from "./static-lexicon";
import {
  evaluateNpcIdentity,
  npcCoreSatisfactionComparison,
  type EvaluatedNpcIdentity,
  type IdentityCoverageStatus,
  type NpcIdentityQuery,
} from "./identity-matching";
export type { IdentityCoverageStatus, NpcIdentityQuery };

export type ArtworkGenre = ArtworkGenreOrUnmapped;
export interface ArtworkCues {
  type: ArtworkAsset["type"];
  genre?: ArtworkGenre;
  primaryCues: readonly string[];
  settingCues?: readonly string[];
  moodCues?: readonly string[];
  timeCues?: readonly string[];
  demographicCues?: readonly string[];
  /** NPC visual features. A soft bonus only; never a requirement. */
  featureCues?: readonly string[];
  /** Explicit fictional NPC identity & appearance facets (#5964). */
  npcIdentity?: NpcIdentityQuery;
  /** An explicit structured person descriptor is outside the reviewed vocabulary. */
  hasUnmappedPersonCue?: boolean;
  hasUnmappedCreatureCue?: boolean;
  /** Optional deterministic tie-break seed (e.g. character title) for equally-scored matches. */
  seed?: string;
}

export interface ArtworkMatchEvidence {
  score: number;
  genre: "exact" | "reviewed-fallback" | "neutral-fallback";
  /** Requested subject/context coverage, not a claim of overall visual suitability. */
  coverage: "complete" | "partial";
  matchedPrimary: readonly string[];
  missingPrimary: readonly string[];
  additionalPrimary: readonly string[];
  /** Monster preferred aesthetic/effect/temperament matches (empty for non-monster subjects). */
  matchedPreferred: readonly string[];
  /** Monster preferred aesthetic/effect/temperament omissions (empty for non-monster subjects). */
  missingPreferred: readonly string[];
  matchedSetting: readonly string[];
  missingSetting: readonly string[];
  matchedMood: readonly string[];
  missingMood: readonly string[];
  matchedTime: readonly string[];
  missingTime: readonly string[];
  matchedDemographic: readonly string[];
  missingDemographic: readonly string[];
  /** Requested features the portrait carries. Features are never "missing". */
  matchedFeature: readonly string[];
  matchedVisualIdentity: readonly string[];
  missingVisualIdentity: readonly string[];
  matchedCulturalContext: readonly string[];
  missingCulturalContext: readonly string[];
  identityCoverage: IdentityCoverageStatus;
}

export interface ArtworkMatch {
  asset: ArtworkAsset;
  evidence: ArtworkMatchEvidence;
}

function overlap(
  values: readonly string[],
  set: ReadonlySet<string>,
): string[] {
  return values.filter((cue) => set.has(cue)).sort();
}

function missing(
  set: ReadonlySet<string>,
  values: readonly string[],
): string[] {
  const available = new Set(values);
  return [...set].filter((cue) => !available.has(cue)).sort();
}

const GENRE_RANK: Record<ArtworkMatchEvidence["genre"], number> = {
  exact: 0,
  "reviewed-fallback": 1,
  "neutral-fallback": 2,
};

/** NPC features the query asks for. No other subject has any. */
function featureSet(
  cues: ArtworkCues,
  typed: readonly string[] | undefined,
): Set<string> {
  if (cues.type !== "npc") return new Set();
  return new Set([
    ...(typed ?? []),
    ...normalizeArtworkCues(cues.featureCues ?? []).filter(
      (cue) => isNpcFeatureCue(cue) || !isKnownArtworkCue(cue),
    ),
  ]);
}

function querySets(cues: ArtworkCues): QuerySets {
  const typed = partitionVisualCues(cues.type, cues.primaryCues);
  const preferred =
    cues.type === "monster"
      ? new Set(typed.preferredCues ?? [])
      : new Set<string>();
  const primary =
    cues.type === "monster"
      ? new Set(typed.primaryCues.filter((cue) => !preferred.has(cue)))
      : new Set(typed.primaryCues);
  const setting = new Set([
    ...typed.settingCues,
    ...normalizeArtworkCues(cues.settingCues ?? []),
  ]);
  const mood = new Set([
    ...typed.moodCues,
    ...normalizeArtworkCues(cues.moodCues ?? []),
  ]);
  const time = new Set([
    ...typed.timeCues,
    ...normalizeArtworkCues(cues.timeCues ?? []),
  ]);
  const demographic = new Set([
    ...typed.demographicCues,
    ...normalizeArtworkCues(cues.demographicCues ?? []),
  ]);
  const feature = featureSet(cues, typed.featureCues);
  if (cues.type === "atmosphere") {
    for (const cue of [...mood, ...time]) primary.add(cue);
  }
  return {
    primary,
    preferred,
    setting,
    mood,
    time,
    demographic,
    feature,
    all: new Set([
      ...primary,
      ...preferred,
      ...setting,
      ...mood,
      ...time,
      ...demographic,
    ]),
  };
}

function isReviewedType(
  asset: ArtworkAsset,
  type: ArtworkAsset["type"],
): boolean {
  return (
    !asset.withdrawn &&
    asset.review.status === "approved" &&
    asset.type === type
  );
}

function eligibleGenre(
  asset: ArtworkAsset,
  cues: ArtworkCues,
  sets: QuerySets,
): ArtworkMatchEvidence["genre"] | null {
  if (!isReviewedType(asset, cues.type)) return null;
  if (asset.excludes.some((cue) => sets.all.has(cue))) return null;
  if (!compatibleSubject(asset, cues.hasUnmappedCreatureCue, sets)) return null;
  return compatibleGenre(
    asset,
    cues.genre ?? "neutral",
    cues.type,
    cues.genre !== undefined,
  );
}

export type CueEvidence = Omit<
  ArtworkMatchEvidence,
  "score" | "genre" | "coverage"
>;

function collectEvidence(
  asset: ArtworkAsset,
  sets: QuerySets,
  matchedPrimary: string[],
  identity?: EvaluatedNpcIdentity,
): CueEvidence {
  const primaryEvidence =
    asset.type === "atmosphere"
      ? [...asset.primaryCues, ...asset.moodCues, ...asset.timeCues]
      : asset.primaryCues;
  const assetContext = [
    ...new Set([...asset.primaryCues, ...asset.settingCues]),
  ];
  const moodEvidence = [...new Set([...asset.primaryCues, ...asset.moodCues])];
  const timeEvidence = [...new Set([...asset.primaryCues, ...asset.timeCues])];
  const demographics = asset.demographicCues ?? [];
  const isMonster = asset.type === "monster";
  return {
    matchedPrimary,
    missingPrimary: missing(sets.primary, primaryEvidence),
    additionalPrimary: asset.primaryCues
      .filter((cue) => !sets.all.has(cue))
      .sort(),
    matchedPreferred: isMonster
      ? overlap(asset.primaryCues, sets.preferred)
      : [],
    missingPreferred: isMonster
      ? missing(sets.preferred, asset.primaryCues)
      : [],
    matchedSetting: overlap(assetContext, sets.setting),
    missingSetting: missing(sets.setting, assetContext),
    matchedMood: overlap(moodEvidence, sets.mood),
    missingMood: missing(sets.mood, moodEvidence),
    matchedTime: overlap(timeEvidence, sets.time),
    missingTime: missing(sets.time, timeEvidence),
    matchedDemographic: overlap(demographics, sets.demographic),
    missingDemographic: missing(sets.demographic, demographics),
    matchedFeature: overlap(asset.featureCues ?? [], sets.feature),
    matchedVisualIdentity: identity?.matchedVisualIdentity ?? [],
    missingVisualIdentity: identity?.missingVisualIdentity ?? [],
    matchedCulturalContext: identity?.matchedCulturalContext ?? [],
    missingCulturalContext: identity?.missingCulturalContext ?? [],
    identityCoverage: identity?.identityCoverage ?? "not-requested",
  };
}

/** Whether an NPC match carries a reviewed non-human ancestry the query did not request. */
export function hasUnrequestedNpcAncestry(
  evidence: Pick<ArtworkMatchEvidence, "additionalPrimary">,
): boolean {
  return evidence.additionalPrimary.some(
    (cue) => isNpcAncestryCue(cue) && cue !== "human",
  );
}

/** Extra identity the subject did not ask for. A further reviewed role on a
 * portrait whose requested role already matched is not a different person,
 * whereas unrequested open identity cues still keep coverage partial. */
function hasExtraIdentity(evidence: CueEvidence): boolean {
  const extra = evidence.additionalPrimary;
  return (
    extra.some(isNpcAncestryCue) ||
    extra.some((cue) => isSpecificRole(cue) && !KNOWN_ROLE_CUES.has(cue)) ||
    (extra.some(isSpecificRole) &&
      !evidence.matchedPrimary.some(isSpecificRole))
  );
}

function coverageOf(
  asset: ArtworkAsset,
  genre: ArtworkMatchEvidence["genre"],
  evidence: CueEvidence,
): ArtworkMatchEvidence["coverage"] {
  if (genre !== "exact") return "partial";
  const missingDimensions = [
    evidence.missingPrimary,
    evidence.missingPreferred,
    evidence.missingDemographic,
    evidence.missingSetting,
    evidence.missingMood,
    evidence.missingTime,
    evidence.missingVisualIdentity,
    evidence.missingCulturalContext,
  ];
  if (missingDimensions.some((dimension) => dimension.length)) return "partial";
  if (
    asset.type === "npc" &&
    (hasExtraIdentity(evidence) ||
      evidence.identityCoverage === "partial" ||
      evidence.identityCoverage === "unlabelled")
  )
    return "partial";
  return "complete";
}

function evaluateCandidate(
  asset: ArtworkAsset,
  cues: ArtworkCues,
  sets: QuerySets,
): ArtworkMatchEvidence | null {
  const identity =
    cues.type === "npc"
      ? evaluateNpcIdentity(asset, cues.npcIdentity)
      : undefined;
  if (identity?.conflict) return null;
  const genre = eligibleGenre(asset, cues, sets);
  if (!genre) return null;
  const primary =
    asset.type === "atmosphere"
      ? [
          ...new Set([
            ...asset.primaryCues,
            ...asset.moodCues,
            ...asset.timeCues,
          ]),
        ]
      : asset.primaryCues;
  const matchedPrimary = overlap(primary, sets.primary);
  if (
    !matchedPrimary.length ||
    (asset.type === "atmosphere" &&
      matchedPrimary.every((cue) => cue === "day"))
  )
    return null;
  const evidence = collectEvidence(asset, sets, matchedPrimary, identity);
  return {
    score: scoreEvidence(asset, evidence, identity?.bonus ?? 0),
    genre,
    coverage: coverageOf(asset, genre, evidence),
    ...evidence,
  };
}

function anchorCount(match: ArtworkMatch): number {
  return match.evidence.matchedPrimary.filter((cue) =>
    match.asset.primaryCues.includes(cue),
  ).length;
}

function compareAtmosphereTier(
  candidate: ArtworkMatch,
  best: ArtworkMatch,
): number {
  const missingDiff =
    best.evidence.missingPrimary.length -
    candidate.evidence.missingPrimary.length;
  if (missingDiff !== 0) return missingDiff;
  return anchorCount(candidate) - anchorCount(best);
}

function compareGenreStandIn(
  candidate: ArtworkMatchEvidence["genre"],
  best: ArtworkMatchEvidence["genre"],
): number {
  if (candidate === best) return 0;
  // A reviewed stand-in only fills gaps: it never displaces an exact-genre asset,
  // whatever the atmosphere cue coverage says.
  if (candidate !== "reviewed-fallback" && best !== "reviewed-fallback")
    return 0;
  if (candidate === "exact") return 1;
  if (best === "exact") return -1;
  return 0;
}

function compareMatchTier(
  type: ArtworkAsset["type"],
  candidate: ArtworkMatch,
  best: ArtworkMatch,
): number {
  const { evidence } = candidate;
  const standIn = compareGenreStandIn(evidence.genre, best.evidence.genre);
  if (standIn !== 0) return standIn;
  if (type === "atmosphere") {
    const atmosphereDiff = compareAtmosphereTier(candidate, best);
    if (atmosphereDiff !== 0) return atmosphereDiff;
  }
  const genreDiff =
    GENRE_RANK[best.evidence.genre] - GENRE_RANK[evidence.genre];
  if (genreDiff !== 0) return genreDiff;
  const core = npcCoreSatisfactionComparison(type, evidence, best.evidence);
  if (core !== null) return core ? 1 : -1;
  return evidence.score - best.evidence.score;
}

/** FNV-1a hash used for deterministic, catalogue-order-independent picks. */
export function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function pickTiedMatch(
  tied: ArtworkMatch[],
  seed: string | undefined,
): ArtworkMatch | null {
  if (!tied.length) return null;
  if (tied.length === 1) return tied[0]!;
  // Sort by asset.id first so seeded selection is independent of catalogue order.
  tied.sort((a, b) =>
    a.asset.id < b.asset.id ? -1 : a.asset.id > b.asset.id ? 1 : 0,
  );
  const normalizedSeed = seed?.trim();
  if (!normalizedSeed) return tied[0]!;
  return tied[hashSeed(normalizedSeed) % tied.length]!;
}

/** Deterministic winner and local evidence; a generic fallback is not an exact match. */
export function matchArtworkWithEvidence(
  assets: readonly ArtworkAsset[],
  cues: ArtworkCues,
): ArtworkMatch | null {
  const sets = querySets(cues);
  if (
    cues.type === "npc" &&
    cues.hasUnmappedPersonCue &&
    [...sets.primary].every(isNpcAncestryCue)
  )
    return null;
  let tied: ArtworkMatch[] = [];
  for (const asset of assets) {
    const evidence = evaluateCandidate(asset, cues, sets);
    if (!evidence) continue;
    const candidate: ArtworkMatch = { asset, evidence };
    if (!tied.length) {
      tied = [candidate];
      continue;
    }
    const comparison = compareMatchTier(cues.type, candidate, tied[0]!);
    if (comparison > 0) {
      tied = [candidate];
    } else if (comparison === 0) {
      tied.push(candidate);
    }
  }
  return pickTiedMatch(tied, cues.seed);
}

export function matchArtwork(
  assets: readonly ArtworkAsset[],
  cues: ArtworkCues,
): ArtworkAsset | null {
  return matchArtworkWithEvidence(assets, cues)?.asset ?? null;
}
