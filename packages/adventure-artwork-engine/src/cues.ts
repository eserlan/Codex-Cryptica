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
  PORTRAIT_EXPRESSION_CUES,
  NON_CUE_META_LABELS,
  SCENE_CUES,
  SEASON_CUES,
  SETTING_CUES,
  TIME_CUES,
  WEATHER_CUES,
} from "./static-lexicon";

/** Shared provider, persistence and projection bounds. */
export const MAX_VISUAL_CUES = 16;
export const MAX_FACT_VISUAL_CUE_CHARS = 40;
export const MAX_PLACE_VISUAL_CUE_CHARS = 32;

/** Known non-creature cue words from the static lexicon (used by coverage tooling). */
export const ARTWORK_CUES: readonly string[] = [...KNOWN_ARTWORK_CUES];

export { ARTWORK_CUE_PATTERN, isArtworkCue };
export { NON_CUE_META_LABELS };

export type ArtworkAliases =
  | ReadonlyMap<string, string>
  | Readonly<Record<string, string>>;

function readRuntimeAlias(
  aliases: ArtworkAliases,
  key: string,
): string | undefined {
  if (aliases instanceof Map) {
    return aliases.get(key);
  }
  if (typeof (aliases as ReadonlyMap<string, string>).get === "function") {
    return (aliases as ReadonlyMap<string, string>).get(key);
  }
  const record = aliases as Readonly<Record<string, string>>;
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** Looks up a cue in optional runtime aliases (collapsed & slug forms) before static ARTWORK_ALIASES. */
export function lookupArtworkAlias(
  value: string,
  aliases?: ArtworkAliases,
): string | undefined {
  const collapsed = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (!collapsed) return undefined;
  const slug = collapsed.replace(/ /g, "-");
  if (aliases && typeof aliases === "object") {
    const runtimeHit =
      readRuntimeAlias(aliases, collapsed) ??
      (slug !== collapsed ? readRuntimeAlias(aliases, slug) : undefined);
    if (runtimeHit !== undefined) return runtimeHit;
  }
  return (
    ARTWORK_ALIASES.get(collapsed) ??
    (slug !== collapsed ? ARTWORK_ALIASES.get(slug) : undefined)
  );
}

/** Filters an untrusted object into sorted, single-hop kebab-case cue aliases. */
export function parseArtworkAliases(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== "string") continue;
    if (
      isArtworkCue(key) &&
      isArtworkCue(value) &&
      key !== value &&
      !NON_CUE_META_LABELS.has(value)
    ) {
      entries.push([key, value]);
    }
  }
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const result: Record<string, string> = {};
  for (const [alias, target] of entries) {
    result[alias] = target;
  }
  return result;
}

/** Maps a lower-cased label to its canonical alias, or returns it unchanged. */
export function resolveArtworkSynonym(value: string): string;
export function resolveArtworkSynonym(
  value: string,
  aliases: ArtworkAliases | undefined,
): string;
export function resolveArtworkSynonym(
  value: string,
  aliases?: ArtworkAliases,
): string {
  return lookupArtworkAlias(value, aliases) ?? value;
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
const expressionCues: ReadonlySet<string> = new Set(PORTRAIT_EXPRESSION_CUES);

/** Whether the cue names a portrait expression from the studio's list (#6365). */
export const isPortraitExpressionCue = (cue: string): boolean =>
  expressionCues.has(cue);

export { PORTRAIT_EXPRESSION_CUES };
export {
  CREATURE_POSE_WORDS,
  CREATURE_TEMPERAMENT_CUES,
} from "./creature-bearing";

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
export function normalizeArtworkCue(raw: string): string | undefined;
export function normalizeArtworkCue(
  raw: string,
  aliases: ArtworkAliases | undefined,
): string | undefined;
export function normalizeArtworkCue(
  raw: string,
  aliases?: ArtworkAliases,
): string | undefined {
  const collapsed = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!collapsed) return undefined;
  const aliased = lookupArtworkAlias(collapsed, aliases);
  if (aliased !== undefined) {
    const target = aliased.trim().toLowerCase();
    return !isArtworkCue(target) || NON_CUE_META_LABELS.has(target)
      ? undefined
      : target;
  }
  const slug = collapsed.replace(/ /g, "-");
  if (!isArtworkCue(slug) || NON_CUE_META_LABELS.has(slug)) {
    return undefined;
  }
  return slug;
}

/** Strict static-lexicon normalization for noisy prose, names, and untrusted UI labels. */
export function normalizeKnownArtworkCue(raw: string): string | undefined;
export function normalizeKnownArtworkCue(
  raw: string,
  aliases: ArtworkAliases | undefined,
): string | undefined;
export function normalizeKnownArtworkCue(
  raw: string,
  aliases?: ArtworkAliases,
): string | undefined {
  const cue = normalizeArtworkCue(raw, aliases);
  return cue !== undefined && KNOWN_ARTWORK_CUES.has(cue) ? cue : undefined;
}

export function isTransientArtworkCue(raw: string): boolean;
export function isTransientArtworkCue(
  raw: string,
  aliases: ArtworkAliases | undefined,
): boolean;
export function isTransientArtworkCue(
  raw: string,
  aliases?: ArtworkAliases,
): boolean {
  const cue = normalizeArtworkCue(raw, aliases);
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
  aliases?: ArtworkAliases,
): string[] {
  return collectNormalizedCues(
    values,
    (raw) => normalizeArtworkCue(raw, aliases),
    limit,
  );
}

/** Bound and filter cues against the static known lexicon (for prose/names/untrusted labels). */
export function normalizeKnownArtworkCues(
  values: readonly string[],
  limit = 24,
  aliases?: ArtworkAliases,
): string[] {
  return collectNormalizedCues(
    values,
    (raw) => normalizeKnownArtworkCue(raw, aliases),
    limit,
  );
}

export {
  VISUAL_CHARACTER_SUBJECTS,
  type VisualCharacterSubject,
} from "./creature-cues";
