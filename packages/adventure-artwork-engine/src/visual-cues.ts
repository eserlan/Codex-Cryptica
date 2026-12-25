import { MAX_CATEGORY_CUES } from "./gaps-contract";
import type { ArtworkAsset } from "./catalogue";
import {
  isKnownArtworkCue,
  isMoodCue,
  isNpcAncestryCue,
  isNpcDemographicCue,
  isNpcFeatureCue,
  isNpcGenericRoleCue,
  isSceneCue,
  isSettingCue,
  isTimeCue,
  isTransientArtworkCue,
  isNpcPersonCue,
  lookupArtworkAlias,
  MAX_VISUAL_CUES,
  normalizeArtworkCue,
  normalizeArtworkCues,
  resolveArtworkSynonym,
  type ArtworkAliases,
} from "./cues";
import { isCreatureCue } from "./creature-cues";
import {
  classifyMonsterCue,
  compareMonsterCuePriority,
  normalizeMonsterCue,
} from "./monster-anatomy";
import { ARTWORK_PHRASE_PATTERN, KNOWN_ROLE_CUES } from "./static-lexicon";

const framing = new Set([
  "interior",
  "exterior",
  "urban",
  "rural",
  "wilderness",
]);
const settlements = new Set(["village", "town", "city"]);

const NON_LOCATION_PREDICATES: readonly ((cue: string) => boolean)[] = [
  isTimeCue,
  isMoodCue,
  isSceneCue,
  isCreatureCue,
  isNpcDemographicCue,
  isNpcFeatureCue,
  isNpcAncestryCue,
  isNpcGenericRoleCue,
  (cue) => KNOWN_ROLE_CUES.has(cue),
];

function isLocationCue(cue: string): boolean {
  if (isSettingCue(cue)) return !isTimeCue(cue);
  if (NON_LOCATION_PREDICATES.some((matches) => matches(cue))) return false;
  return !isKnownArtworkCue(cue);
}

/** Extract cue tokens from already visible text, preserving known compounds. */
export function extractVisualCueTokens(
  sources: readonly (string | undefined)[],
  aliases?: ArtworkAliases,
): string[] {
  const tokens: string[] = [];
  for (const source of sources) {
    if (!source) continue;
    const text = source
      .toLowerCase()
      .replace(ARTWORK_PHRASE_PATTERN, (match) => {
        const normalized = match.replace(/[\s-]+/g, " ");
        tokens.push(
          lookupArtworkAlias(match, aliases) ??
            lookupArtworkAlias(normalized, aliases) ??
            match,
        );
        return " ";
      });
    for (const token of text.match(/[a-z]+(?:-[a-z]+)*/g) ?? []) {
      const parts = token.split("-");
      // Split only entirely recognised compounds; dwarf-friend is not a dwarf.
      if (
        !isKnownArtworkCue(token) &&
        parts.length > 1 &&
        parts.every((part) =>
          isKnownArtworkCue(resolveArtworkSynonym(part, aliases)),
        )
      ) {
        tokens.push(...parts);
      } else {
        tokens.push(token);
      }
    }
  }
  return tokens;
}

export interface TypedVisualCues {
  primaryCues: string[];
  settingCues: string[];
  moodCues: string[];
  timeCues: string[];
  demographicCues: string[];
  /** NPC visual features such as "scarred". Present only when there are any. */
  featureCues?: string[];
  /** Monster preferred aesthetic/effect/temperament cues. Present only when there are any. */
  preferredCues?: string[];
}

function partitionMonsterVisualCues(
  values: readonly string[],
  aliases?: ArtworkAliases,
): TypedVisualCues {
  const normalized = [
    ...new Set(values.flatMap((value) => normalizeMonsterCue(value, aliases))),
  ];
  const settingCues = normalized
    .filter(
      (cue) => isSettingCue(cue) && !isCreatureCue(cue) && !isTimeCue(cue),
    )
    .slice(0, 24);
  const moodCues = normalized.filter(isMoodCue).slice(0, 24);
  const timeCues = normalized.filter(isTimeCue).slice(0, 24);
  const primaryCues = normalized
    .filter(
      (cue) =>
        !isSettingCue(cue) &&
        !isMoodCue(cue) &&
        !isTimeCue(cue) &&
        (!isKnownArtworkCue(cue) ||
          isCreatureCue(cue) ||
          classifyMonsterCue(cue) === "preferred"),
    )
    .sort(compareMonsterCuePriority)
    .slice(0, 24);
  const preferredCues = primaryCues.filter(
    (cue) => classifyMonsterCue(cue) === "preferred",
  );
  return {
    primaryCues,
    settingCues,
    moodCues,
    timeCues,
    demographicCues: [],
    ...(preferredCues.length ? { preferredCues } : {}),
  };
}

/** Atmosphere has mood/weather anchors; elsewhere those cues only describe context. */
export function partitionVisualCues(
  type: ArtworkAsset["type"],
  values: readonly string[],
  aliases?: ArtworkAliases,
): TypedVisualCues {
  if (type === "monster") {
    return partitionMonsterVisualCues(values, aliases);
  }
  const known = normalizeArtworkCues(values, 128, aliases);
  const featureCues =
    type === "npc"
      ? known.filter(isNpcFeatureCue).slice(0, MAX_CATEGORY_CUES)
      : [];
  const moodCues = known.filter(isMoodCue);
  const timeCues = known.filter(isTimeCue);
  const locationCues = known.filter(
    type === "location"
      ? isLocationCue
      : (cue) => isSettingCue(cue) && !isTimeCue(cue),
  );
  const specific = locationCues.some(
    (cue) => !framing.has(cue) && !settlements.has(cue),
  );
  const primaryCues =
    type === "npc"
      ? known.filter(isNpcPersonCue)
      : type === "atmosphere"
        ? known.filter((cue) => isMoodCue(cue) || isTimeCue(cue))
        : type === "scene"
          ? known.filter(isSceneCue)
          : locationCues.filter(
              (cue) => !framing.has(cue) && !(specific && settlements.has(cue)),
            );
  return {
    primaryCues: primaryCues.slice(0, 24),
    settingCues: locationCues
      .filter((cue) => !primaryCues.includes(cue))
      .slice(0, 24),
    moodCues: moodCues.slice(0, 24),
    timeCues: timeCues.slice(0, 24),
    demographicCues:
      type === "npc" ? known.filter(isNpcDemographicCue).slice(0, 24) : [],
    ...(featureCues.length ? { featureCues } : {}),
  };
}

export interface VisibleArtworkContext {
  location?: { placeId?: string; cues?: readonly string[] };
  situation?: { placeId?: string; cues?: readonly string[] };
}

function activeContextCues(
  placeId: string | undefined,
  fact: { placeId?: string; cues?: readonly string[] } | undefined,
): readonly string[] | undefined {
  return fact && (!fact.placeId || fact.placeId === placeId)
    ? fact.cues
    : undefined;
}

/** An explicit empty cue list clears stale place weather and mood.
 * Non-empty situation cues merge with active location cues. */
export function currentVisualContextCues(
  placeId: string | undefined,
  state: VisibleArtworkContext | undefined,
): readonly string[] | undefined {
  const situationCues = activeContextCues(placeId, state?.situation);
  const locationCues = activeContextCues(placeId, state?.location);
  if (situationCues === undefined) return locationCues;
  if (situationCues.length === 0) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of [...situationCues, ...(locationCues ?? [])]) {
    const key = normalizeArtworkCue(raw) ?? raw.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(raw);
    if (result.length >= MAX_VISUAL_CUES) break;
  }
  return result;
}

export function applyCurrentVisualContext(
  tokens: readonly string[],
  context: readonly string[] | undefined,
): readonly string[] {
  return context === undefined
    ? tokens
    : [...tokens.filter((cue) => !isTransientArtworkCue(cue)), ...context];
}
