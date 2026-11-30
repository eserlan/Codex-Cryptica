import type { ArtworkAsset } from "./catalogue";
import {
  isNpcAgeCue,
  isNpcAncestryCue,
  isNpcGenderCue,
  isNpcGenericRoleCue,
  isNpcPersonCue,
  normalizeArtworkCues,
} from "./cues";
import { partitionVisualCues } from "./visual-cues";

export type ArtworkGenre =
  | ArtworkAsset["genres"][number]
  | "unsupported"
  | "unknown";
export interface ArtworkCues {
  type: ArtworkAsset["type"];
  genre?: ArtworkGenre;
  primaryCues: readonly string[];
  settingCues?: readonly string[];
  moodCues?: readonly string[];
  timeCues?: readonly string[];
  demographicCues?: readonly string[];
  /** An explicit structured person descriptor is outside the reviewed vocabulary. */
  hasUnmappedPersonCue?: boolean;
}

export interface ArtworkMatchEvidence {
  score: number;
  genre: "exact" | "neutral-fallback";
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
  return (
    requested.length > 0 &&
    described.length > 0 &&
    !described.some((role) => query.has(role))
  );
}

function conflictsWithNpc(asset: ArtworkAsset, sets: QuerySets): boolean {
  return (
    explicitConflict(sets.primary, asset.primaryCues, isNpcAncestryCue) ||
    roleConflict(sets.primary, asset.primaryCues) ||
    explicitConflict(
      sets.demographic,
      asset.demographicCues ?? [],
      isNpcGenderCue,
    ) ||
    explicitConflict(sets.demographic, asset.demographicCues ?? [], isNpcAgeCue)
  );
}

function compatibleGenre(
  asset: ArtworkAsset,
  genre: ArtworkGenre,
): ArtworkMatchEvidence["genre"] | null {
  if (
    genre !== "unsupported" &&
    genre !== "unknown" &&
    asset.genres.includes(genre)
  )
    return "exact";
  // Only reviewed genre-neutral atmospheres are safe across styles.
  if (asset.type === "atmosphere" && asset.genres.includes("neutral"))
    return "neutral-fallback";
  return null;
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
  if (cues.type === "atmosphere") {
    for (const cue of [...mood, ...time]) primary.add(cue);
  }
  return {
    primary,
    setting,
    mood,
    time,
    demographic,
    all: new Set([...primary, ...setting, ...mood, ...time, ...demographic]),
  };
}
type QuerySets = ReturnType<typeof querySets>;

function scoreNpcPrimary(cue: string): number {
  if (isNpcAncestryCue(cue)) return 8;
  if (isNpcGenericRoleCue(cue)) return 64;
  return 256;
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
  if (asset.type === "npc" && conflictsWithNpc(asset, sets)) return null;
  return compatibleGenre(asset, cues.genre ?? "neutral");
}

type CueEvidence = Omit<ArtworkMatchEvidence, "score" | "genre" | "coverage">;

function collectEvidence(
  asset: ArtworkAsset,
  sets: QuerySets,
  matchedPrimary: string[],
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
  };
}

function scoreEvidence(asset: ArtworkAsset, evidence: CueEvidence): number {
  const {
    matchedPrimary,
    matchedSetting,
    matchedMood,
    matchedTime,
    matchedDemographic,
  } = evidence;
  const primaryScore =
    asset.type === "npc"
      ? matchedPrimary.reduce((total, cue) => total + scoreNpcPrimary(cue), 0)
      : matchedPrimary.length * 16;
  const counted = new Set(matchedPrimary);
  const secondaryCount = (values: readonly string[]) =>
    values.filter((cue) => !counted.has(cue)).length;
  return (
    primaryScore +
    secondaryCount(matchedSetting) * 4 +
    secondaryCount(matchedMood) * 2 +
    secondaryCount(matchedTime) * 4 +
    matchedDemographic.length * 12 -
    (asset.primaryCues.length - matchedPrimary.length)
  );
}

function isIdentityCue(cue: string): boolean {
  return isNpcAncestryCue(cue) || isSpecificRole(cue);
}

function coverageOf(
  asset: ArtworkAsset,
  genre: ArtworkMatchEvidence["genre"],
  evidence: CueEvidence,
): ArtworkMatchEvidence["coverage"] {
  if (genre === "neutral-fallback") return "partial";
  const missingDimensions = [
    evidence.missingPrimary,
    evidence.missingDemographic,
    evidence.missingSetting,
    evidence.missingMood,
    evidence.missingTime,
  ];
  if (missingDimensions.some((dimension) => dimension.length)) return "partial";
  if (asset.type === "npc" && evidence.additionalPrimary.some(isIdentityCue))
    return "partial";
  return "complete";
}

function evaluateCandidate(
  asset: ArtworkAsset,
  cues: ArtworkCues,
  sets: QuerySets,
): ArtworkMatchEvidence | null {
  const genre = eligibleGenre(asset, cues, sets);
  if (!genre) return null;
  const matchedPrimary = overlap(asset.primaryCues, sets.primary);
  if (!matchedPrimary.length) return null;
  const evidence = collectEvidence(asset, sets, matchedPrimary);
  return {
    score: scoreEvidence(asset, evidence),
    genre,
    coverage: coverageOf(asset, genre, evidence),
    ...evidence,
  };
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
  let best: ArtworkMatch | null = null;
  for (const asset of assets) {
    const evidence = evaluateCandidate(asset, cues, sets);
    if (!evidence) continue;
    if (
      !best ||
      (evidence.genre === "exact" && best.evidence.genre !== "exact") ||
      (evidence.genre === best.evidence.genre &&
        (evidence.score > best.evidence.score ||
          (evidence.score === best.evidence.score && asset.id < best.asset.id)))
    ) {
      best = { asset, evidence };
    }
  }
  return best;
}

export function matchArtwork(
  assets: readonly ArtworkAsset[],
  cues: ArtworkCues,
): ArtworkAsset | null {
  return matchArtworkWithEvidence(assets, cues)?.asset ?? null;
}
