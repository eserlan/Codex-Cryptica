import type { ArtworkAsset } from "./catalogue";
import {
  isNpcAgeCue,
  isNpcAncestryCue,
  isNpcGenderCue,
  isNpcGenericRoleCue,
  isNpcFeatureCue,
  isNpcPersonCue,
  isKnownArtworkCue,
  normalizeArtworkCues,
  isDaypartCue,
  isWeatherCue,
  isSeasonCue,
  isSettingCue,
} from "./cues";
import { partitionVisualCues } from "./visual-cues";
import { genreFallbackAllows, type ArtworkGenreOrUnmapped } from "./genres";

import { compatibleMonsterIdentity } from "./monster-matching";
import { scoreEvidence } from "./matching-score";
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

function explicitConflict(
  query: ReadonlySet<string>,
  asset: readonly string[],
  predicate: (cue: string) => boolean,
): boolean {
  const requested = [...query].filter(predicate);
  const described = asset.filter(predicate);
  // Ambiguous input and unlabelled assets do not prove an identity conflict.
  return (
    requested.length === 1 &&
    described.length > 0 &&
    !described.includes(requested[0]!)
  );
}

function isSpecificRole(cue: string): boolean {
  return (
    isNpcPersonCue(cue) && !isNpcAncestryCue(cue) && !isNpcGenericRoleCue(cue)
  );
}

function roleConflict(
  query: ReadonlySet<string>,
  asset: readonly string[],
): boolean {
  const requested = [...query].filter(isSpecificRole);
  const described = asset.filter(isSpecificRole);
  return requested.length > 0 && !described.some((role) => query.has(role));
}

/**
 * A portrait without an ancestry tag shows a human in practice, so it may stand
 * in for an unspecified or human subject but never a named non-human ancestry:
 * showing nothing (and so a silhouette) is better than the wrong people.
 */
function untaggedAncestryConflict(
  query: ReadonlySet<string>,
  asset: readonly string[],
): boolean {
  const requested = [...query].filter(isNpcAncestryCue);
  return (
    requested.length === 1 &&
    requested[0] !== "human" &&
    !asset.some(isNpcAncestryCue)
  );
}

function conflictsWithNpc(asset: ArtworkAsset, sets: QuerySets): boolean {
  const demographics = asset.demographicCues ?? [];
  return (
    explicitConflict(sets.primary, asset.primaryCues, isNpcAncestryCue) ||
    untaggedAncestryConflict(sets.primary, asset.primaryCues) ||
    roleConflict(sets.primary, asset.primaryCues) ||
    explicitConflict(sets.demographic, demographics, isNpcGenderCue) ||
    explicitConflict(sets.demographic, demographics, isNpcAgeCue)
  );
}

const GENRE_RANK: Record<ArtworkMatchEvidence["genre"], number> = {
  exact: 0,
  "reviewed-fallback": 1,
  "neutral-fallback": 2,
};

function compatibleGenre(
  asset: ArtworkAsset,
  genre: ArtworkGenre,
  type: ArtworkAsset["type"],
  explicit: boolean,
): ArtworkMatchEvidence["genre"] | null {
  if (
    genre !== "unsupported" &&
    genre !== "unknown" &&
    asset.genres.includes(genre)
  )
    return "exact";
  // A query that names no genre has not asked for a reviewed stand-in.
  if (explicit && genreFallbackAllows(genre, asset.genres, type))
    return "reviewed-fallback";
  // Only reviewed genre-neutral atmospheres are safe across styles.
  if (asset.type === "atmosphere" && asset.genres.includes("neutral"))
    return "neutral-fallback";
  return null;
}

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

function querySets(cues: ArtworkCues) {
  const typed = partitionVisualCues(cues.type, cues.primaryCues);
  const primary = new Set(typed.primaryCues);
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
    setting,
    mood,
    time,
    demographic,
    feature,
    all: new Set([...primary, ...setting, ...mood, ...time, ...demographic]),
  };
}
type QuerySets = ReturnType<typeof querySets>;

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

const SCENE_CONTEXT = new Set([
  "town",
  "village",
  "city",
  "interior",
  "exterior",
  "urban",
  "rural",
  "wilderness",
]);
const isSpecificSetting = (cue: string) =>
  isSettingCue(cue) && !SCENE_CONTEXT.has(cue);
const isFraming = (cue: string) => cue === "interior" || cue === "exterior";

function conflictsWithEnvironment(
  asset: ArtworkAsset,
  sets: QuerySets,
): boolean {
  const context = [
    ...asset.primaryCues,
    ...asset.settingCues,
    ...asset.timeCues,
  ];
  return (
    sceneSettingConflict(asset, sets, context) ||
    atmosphericConflict(sets, context)
  );
}

function sceneSettingConflict(
  asset: ArtworkAsset,
  sets: QuerySets,
  context: string[],
): boolean {
  const requested = [...sets.setting].filter(isSpecificSetting);
  const described = context.filter(isSpecificSetting);
  return (
    asset.type === "scene" &&
    requested.length > 0 &&
    described.length > 0 &&
    !requested.some((cue) => described.includes(cue))
  );
}

function atmosphericConflict(sets: QuerySets, context: string[]): boolean {
  return (
    explicitConflict(sets.setting, context, isFraming) ||
    explicitConflict(sets.time, context, isDaypartCue) ||
    explicitConflict(sets.time, context, isWeatherCue) ||
    explicitConflict(sets.time, context, isSeasonCue) ||
    (sets.time.has("sunlit") && context.includes("moonlit")) ||
    (sets.time.has("moonlit") && context.includes("sunlit"))
  );
}

function compatibleSubject(
  asset: ArtworkAsset,
  cues: ArtworkCues,
  sets: QuerySets,
): boolean {
  switch (asset.type) {
    case "monster":
      return compatibleMonsterIdentity(
        [...sets.primary],
        asset.primaryCues,
        cues.hasUnmappedCreatureCue,
      );
    case "npc":
      return !conflictsWithNpc(asset, sets);
    case "scene":
    case "atmosphere":
      return !conflictsWithEnvironment(asset, sets);
    default:
      return true;
  }
}

function eligibleGenre(
  asset: ArtworkAsset,
  cues: ArtworkCues,
  sets: QuerySets,
): ArtworkMatchEvidence["genre"] | null {
  if (!isReviewedType(asset, cues.type)) return null;
  if (asset.excludes.some((cue) => sets.all.has(cue))) return null;
  if (!compatibleSubject(asset, cues, sets)) return null;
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
  return {
    matchedPrimary,
    missingPrimary: missing(sets.primary, primaryEvidence),
    additionalPrimary: asset.primaryCues
      .filter((cue) => !sets.all.has(cue))
      .sort(),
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

/** Extra identity the subject did not ask for. A further reviewed role on a
 * portrait whose requested role already matched is not a different person. */
function hasExtraIdentity(evidence: CueEvidence): boolean {
  const extra = evidence.additionalPrimary;
  return (
    extra.some(isNpcAncestryCue) ||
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

function hashSeed(seed: string): number {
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
