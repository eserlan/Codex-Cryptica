import {
  CREATURE_ALIASES,
  CREATURE_ANCHOR_CUES,
  CREATURE_CUES,
  CREATURE_FAMILY_CUES,
  CREATURE_FORM_CUES,
  CREATURE_SIZE_CUES,
  CREATURE_SPECIES_CUES,
} from "./static-lexicon";

export const VISUAL_CHARACTER_SUBJECTS = ["npc", "monster"] as const;
export type VisualCharacterSubject = (typeof VISUAL_CHARACTER_SUBJECTS)[number];

export const isCreatureSpecies = (cue: string): boolean =>
  CREATURE_SPECIES_CUES.has(cue);
export const isCreatureFamily = (cue: string): boolean =>
  CREATURE_FAMILY_CUES.has(cue);
export const isCreatureSize = (cue: string): boolean =>
  CREATURE_SIZE_CUES.has(cue);
export const isCreatureForm = (cue: string): boolean =>
  CREATURE_FORM_CUES.has(cue);
export const isCreatureAnchor = (cue: string): boolean =>
  CREATURE_ANCHOR_CUES.has(cue);
export const isCreatureCue = (cue: string): boolean => CREATURE_CUES.has(cue);

/** Accept only exact known creature labels or a size + known species compound. */
export function normalizeCreatureCue(raw: string): string[] {
  const lower = raw.trim().toLowerCase().replace(/\s+/g, " ");
  const exact = CREATURE_ALIASES.get(lower) ?? lower;
  if (isCreatureCue(exact)) return [exact];
  const [prefix, noun, ...rest] = lower.split(/[ -]+/);
  const size = CREATURE_ALIASES.get(prefix ?? "") ?? prefix;
  const kind = CREATURE_ALIASES.get(noun ?? "") ?? noun;
  return !rest.length &&
    size &&
    kind &&
    isCreatureSize(size) &&
    isCreatureSpecies(kind)
    ? [kind, size]
    : [];
}
