import type { ArtworkAsset } from "./catalogue";
import {
  resolveArtworkSynonym,
  isArtworkCue,
  isMoodCue,
  isTimeCue,
  isTransientArtworkCue,
  isNpcDemographicCue,
  isNpcFeatureCue,
  isNpcPersonCue,
  isSettingCue,
  isSceneCue,
  normalizeArtworkCues,
} from "./cues";

import { isCreatureCue, normalizeCreatureCue } from "./creature-cues";
import { getActiveArtworkVocabulary } from "./vocabulary/active";

const framing = new Set([
  "interior",
  "exterior",
  "urban",
  "rural",
  "wilderness",
]);
const settlements = new Set(["village", "town", "city"]);

/** Extract only reviewed vocabulary from already visible text, preserving compounds. */
export function extractVisualCueTokens(
  sources: readonly (string | undefined)[],
): string[] {
  const { phrasePattern, artworkSynonyms: synonyms } =
    getActiveArtworkVocabulary();
  const tokens: string[] = [];
  for (const source of sources) {
    if (!source) continue;
    const text = source.toLowerCase().replace(phrasePattern, (match) => {
      const normalized = match.replace(/[\s-]+/g, " ");
      tokens.push(synonyms.get(match) ?? synonyms.get(normalized) ?? match);
      return " ";
    });
    for (const token of text.match(/[a-z]+(?:-[a-z]+)*/g) ?? []) {
      const parts = token.split("-");
      // Split only entirely recognised compounds; dwarf-friend is not a dwarf.
      if (
        !isArtworkCue(token) &&
        parts.length > 1 &&
        parts.every((part) => isArtworkCue(resolveArtworkSynonym(part)))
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
}

/** Atmosphere has mood/weather anchors; elsewhere those cues only describe context. */
export function partitionVisualCues(
  type: ArtworkAsset["type"],
  values: readonly string[],
): TypedVisualCues {
  const known = normalizeArtworkCues(
    values,
    getActiveArtworkVocabulary().words.length,
  );
  if (type === "monster")
    return {
      primaryCues: [...new Set(values.flatMap(normalizeCreatureCue))].slice(
        0,
        24,
      ),
      settingCues: known
        .filter(
          (cue) => isSettingCue(cue) && !isCreatureCue(cue) && !isTimeCue(cue),
        )
        .slice(0, 24),
      moodCues: known.filter(isMoodCue).slice(0, 24),
      timeCues: known.filter(isTimeCue).slice(0, 24),
      demographicCues: [],
    };
  const featureCues =
    type === "npc" ? known.filter(isNpcFeatureCue).slice(0, 4) : [];
  const moodCues = known.filter((cue) => isMoodCue(cue));
  const timeCues = known.filter((cue) => isTimeCue(cue));
  const locationCues = known.filter(
    (cue) => isSettingCue(cue) && !isTimeCue(cue),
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

/** An explicit empty cue list clears stale place weather and mood. */
export function currentVisualContextCues(
  placeId: string | undefined,
  state: VisibleArtworkContext | undefined,
): readonly string[] | undefined {
  for (const fact of [state?.situation, state?.location]) {
    if (
      fact &&
      (!fact.placeId || fact.placeId === placeId) &&
      fact.cues !== undefined
    )
      return fact.cues;
  }
  return undefined;
}

export function applyCurrentVisualContext(
  tokens: readonly string[],
  context: readonly string[] | undefined,
): readonly string[] {
  return context === undefined
    ? tokens
    : [...tokens.filter((cue) => !isTransientArtworkCue(cue)), ...context];
}
