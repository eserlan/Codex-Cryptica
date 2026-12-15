import { ARTWORK_CUE_PATTERN, isArtworkCue } from "./gaps-contract";
import {
  AGE_CUES,
  ANCESTRY_CUES,
  ARTWORK_ALIASES,
  CREATURE_CUES,
  DAYPART_CUES,
  DEMOGRAPHIC_CUES_SET,
  FEATURE_CUES,
  GENDER_CUES,
  GENERIC_ROLE_CUES,
  KNOWN_ARTWORK_CUES,
  LIGHTING_CUES,
  MOOD_CUES,
  NON_CUE_META_LABELS,
  SCENE_CUES,
  SEASON_CUES,
  SETTING_CUES,
  TIME_CUES,
  WEATHER_CUES,
} from "./static-lexicon";

/** Shared provider, persistence and projection bounds. */
export const MAX_VISUAL_CUES = 8;
export const MAX_FACT_VISUAL_CUE_CHARS = 40;
export const MAX_PLACE_VISUAL_CUE_CHARS = 32;

/** Known non-creature cue words from the static lexicon (used by coverage tooling). */
export const ARTWORK_CUES: readonly string[] = [...KNOWN_ARTWORK_CUES];

export { ARTWORK_CUE_PATTERN, isArtworkCue };

/** Maps a lower-cased label to its canonical alias, or returns it unchanged. */
export function resolveArtworkSynonym(value: string): string {
  const collapsed = value.trim().toLowerCase().replace(/\s+/g, " ");
  return ARTWORK_ALIASES.get(collapsed) ?? value;
}

export const isKnownArtworkCue = (value: string): boolean =>
  KNOWN_ARTWORK_CUES.has(value);
export const isSettingCue = (value: string): boolean => SETTING_CUES.has(value);
export const isNpcAncestryCue = (value: string): boolean =>
  ANCESTRY_CUES.has(value);
export const isNpcGenericRoleCue = (value: string): boolean =>
  GENERIC_ROLE_CUES.has(value);
export const isNpcGenderCue = (value: string): boolean =>
  GENDER_CUES.has(value);
export const isNpcAgeCue = (value: string): boolean => AGE_CUES.has(value);
export const isNpcFeatureCue = (value: string): boolean =>
  FEATURE_CUES.has(value);
export const isNpcDemographicCue = (value: string): boolean =>
  DEMOGRAPHIC_CUES_SET.has(value);
export const isSceneCue = (cue: string): boolean => SCENE_CUES.has(cue);
export const isLightingCue = (cue: string): boolean => LIGHTING_CUES.has(cue);
export const isWeatherCue = (cue: string): boolean => WEATHER_CUES.has(cue);
export const isDaypartCue = (cue: string): boolean => DAYPART_CUES.has(cue);
export const isSeasonCue = (cue: string): boolean => SEASON_CUES.has(cue);
export const isMoodCue = (cue: string): boolean => MOOD_CUES.has(cue);
export const isTimeCue = (cue: string): boolean => TIME_CUES.has(cue);

function isKnownNonPersonCue(value: string): boolean {
  return (
    SETTING_CUES.has(value) ||
    MOOD_CUES.has(value) ||
    TIME_CUES.has(value) ||
    SCENE_CUES.has(value) ||
    GENDER_CUES.has(value) ||
    AGE_CUES.has(value) ||
    FEATURE_CUES.has(value) ||
    CREATURE_CUES.has(value)
  );
}

/**
 * Open kebab-case person cues: any valid non-meta cue not belonging to
 * setting, mood, time, scene, demographic, feature, or creature facets
 * classifies as an NPC ancestry or role cue.
 */
export const isNpcPersonCue = (value: string): boolean =>
  isArtworkCue(value) &&
  !isKnownNonPersonCue(value) &&
  !NON_CUE_META_LABELS.has(value);

/** Normalize a structured cue or asset tag into open kebab-case. */
export function normalizeArtworkCue(raw: string): string | undefined {
  const collapsed = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!collapsed) return undefined;
  const aliased = ARTWORK_ALIASES.get(collapsed);
  if (aliased) {
    return NON_CUE_META_LABELS.has(aliased) ? undefined : aliased;
  }
  if (/\s/.test(collapsed)) return undefined;
  const finalSlug = ARTWORK_ALIASES.get(collapsed) ?? collapsed;
  if (!isArtworkCue(finalSlug) || NON_CUE_META_LABELS.has(finalSlug)) {
    return undefined;
  }
  return finalSlug;
}

/** Strict static-lexicon normalization for noisy prose, names, and untrusted UI labels. */
export function normalizeKnownArtworkCue(raw: string): string | undefined {
  const cue = normalizeArtworkCue(raw);
  return cue !== undefined && KNOWN_ARTWORK_CUES.has(cue) ? cue : undefined;
}

export function isTransientArtworkCue(raw: string): boolean {
  const cue = normalizeArtworkCue(raw);
  return cue !== undefined && (isMoodCue(cue) || isTimeCue(cue));
}

function collectNormalizedCues(
  values: readonly string[],
  normalize: (raw: string) => string | undefined,
  limit: number,
): string[] {
  const result = new Set<string>();
  for (const raw of values) {
    const value = normalize(raw);
    if (value) result.add(value);
    if (result.size >= limit) break;
  }
  return [...result];
}

/** Bound and filter already player-visible structured cues, never raw narration. */
export function normalizeArtworkCues(
  values: readonly string[],
  limit = 24,
): string[] {
  return collectNormalizedCues(values, normalizeArtworkCue, limit);
}

/** Bound and filter cues against the static known lexicon (for prose/names/untrusted labels). */
export function normalizeKnownArtworkCues(
  values: readonly string[],
  limit = 24,
): string[] {
  return collectNormalizedCues(values, normalizeKnownArtworkCue, limit);
}

export {
  VISUAL_CHARACTER_SUBJECTS,
  type VisualCharacterSubject,
} from "./creature-cues";
