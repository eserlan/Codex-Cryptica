import type { ArtworkAsset } from "./catalogue";
import {
  isDaypartCue,
  isNpcAgeCue,
  isNpcAncestryCue,
  isNpcGenderCue,
  isNpcGenericRoleCue,
  isNpcPersonCue,
  isSeasonCue,
  isSettingCue,
  isWeatherCue,
} from "./cues";
import { genreFallbackAllows, type ArtworkGenreOrUnmapped } from "./genres";
import { compatibleMonsterIdentity } from "./monster-matching";

export interface QuerySets {
  readonly primary: Set<string>;
  readonly preferred: Set<string>;
  readonly setting: Set<string>;
  readonly mood: Set<string>;
  readonly time: Set<string>;
  readonly demographic: Set<string>;
  readonly feature: Set<string>;
  readonly all: Set<string>;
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

export function isSpecificRole(cue: string): boolean {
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

export function compatibleGenre(
  asset: ArtworkAsset,
  genre: ArtworkGenreOrUnmapped,
  type: ArtworkAsset["type"],
  explicit: boolean,
): "exact" | "reviewed-fallback" | "neutral-fallback" | null {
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

export function compatibleSubject(
  asset: ArtworkAsset,
  hasUnmappedCreatureCue: boolean | undefined,
  sets: QuerySets,
): boolean {
  switch (asset.type) {
    case "monster":
      return compatibleMonsterIdentity(
        [...sets.primary, ...sets.preferred],
        asset.primaryCues,
        hasUnmappedCreatureCue,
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
