import {
  getActiveArtworkVocabulary,
  getBundledArtworkVocabulary,
} from "./vocabulary/active";

/** Shared provider, persistence and projection bounds. */
export const MAX_VISUAL_CUES = 8;
export const MAX_FACT_VISUAL_CUE_CHARS = 40;
export const MAX_PLACE_VISUAL_CUE_CHARS = 32;

const bundled = getBundledArtworkVocabulary();

/**
 * The bundled catalogue vocabulary, in document order.
 * @deprecated Read `getActiveArtworkVocabulary().words`; this is the bundled list.
 */
export const ARTWORK_CUES: readonly string[] = bundled.words;

/**
 * The bundled synonyms.
 * @deprecated Use `resolveArtworkSynonym` or the active vocabulary.
 */
export const CUE_SYNONYMS: Readonly<Record<string, string>> =
  Object.fromEntries(bundled.artworkSynonyms);

/** Maps a lower-cased label to its reviewed word, or returns it unchanged. */
export function resolveArtworkSynonym(value: string): string {
  return getActiveArtworkVocabulary().artworkSynonyms.get(value) ?? value;
}

const facets = () => getActiveArtworkVocabulary().facets;
const sets = () => getActiveArtworkVocabulary().sets;

export const isArtworkCue = (value: string): boolean =>
  sets().artwork.has(value);
export const isSettingCue = (value: string): boolean =>
  facets().setting.has(value);
export const isNpcPersonCue = (value: string): boolean =>
  sets().person.has(value);
export const isNpcAncestryCue = (value: string): boolean =>
  facets().ancestry.has(value);
export const isNpcGenericRoleCue = (value: string): boolean =>
  facets()["generic-role"].has(value);
export const isNpcGenderCue = (value: string): boolean =>
  facets().gender.has(value);
export const isNpcAgeCue = (value: string): boolean => facets().age.has(value);
export const isNpcFeatureCue = (value: string): boolean =>
  facets().feature.has(value);
export const isNpcDemographicCue = (value: string): boolean =>
  sets().demographic.has(value);
export const isSceneCue = (cue: string): boolean => facets().scene.has(cue);
export const isLightingCue = (cue: string): boolean =>
  facets().lighting.has(cue);
export const isWeatherCue = (cue: string): boolean => facets().weather.has(cue);
export const isDaypartCue = (cue: string): boolean => facets().daypart.has(cue);
export const isSeasonCue = (cue: string): boolean => facets().season.has(cue);
export const isMoodCue = (cue: string): boolean => facets().mood.has(cue);
export const isTimeCue = (cue: string): boolean => sets().time.has(cue);

export function normalizeArtworkCue(raw: string): string | undefined {
  const lower = raw.trim().toLowerCase().replace(/\s+/g, " ");
  const value = resolveArtworkSynonym(lower);
  return isArtworkCue(value) ? value : undefined;
}

export function isTransientArtworkCue(raw: string): boolean {
  const cue = normalizeArtworkCue(raw);
  return cue !== undefined && (isMoodCue(cue) || isTimeCue(cue));
}

/**
 * The bundled prompt facets.
 * @deprecated Read `getActiveArtworkVocabulary().promptFacets`.
 */
export const ARTWORK_VISUAL_FACETS = bundled.promptFacets;

/** Bound and filter already player-visible structured cues, never raw narration. */
export function normalizeArtworkCues(
  values: readonly string[],
  limit = 24,
): string[] {
  const result = new Set<string>();
  for (const raw of values) {
    const value = normalizeArtworkCue(raw);
    if (value) result.add(value);
    if (result.size >= limit) break;
  }
  return [...result];
}

export {
  CREATURE_VISUAL_FACETS,
  VISUAL_CHARACTER_SUBJECTS,
  type VisualCharacterSubject,
} from "./creature-cues";
