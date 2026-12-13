import {
  getActiveArtworkVocabulary,
  getBundledArtworkVocabulary,
} from "./vocabulary/active";

/** Public, genre-neutral creature vocabulary. These are independent of NPC ancestry
 * and role, and do not imply hostility, alignment, abilities or secret lore.
 * @deprecated Read `getActiveArtworkVocabulary().creatureFacets`; this is the bundled list.
 */
export const CREATURE_VISUAL_FACETS =
  getBundledArtworkVocabulary().creatureFacets;

export const VISUAL_CHARACTER_SUBJECTS = ["npc", "monster"] as const;
export type VisualCharacterSubject = (typeof VISUAL_CHARACTER_SUBJECTS)[number];

const facets = () => getActiveArtworkVocabulary().facets;

export const isCreatureSpecies = (cue: string): boolean =>
  facets()["creature-species"].has(cue);
export const isCreatureFamily = (cue: string): boolean =>
  facets()["creature-family"].has(cue);
export const isCreatureSize = (cue: string): boolean =>
  facets()["creature-size"].has(cue);
export const isCreatureForm = (cue: string): boolean =>
  facets()["creature-form"].has(cue);
export const isCreatureAnchor = (cue: string): boolean =>
  getActiveArtworkVocabulary().sets.creatureAnchor.has(cue);
export const isCreatureCue = (cue: string): boolean =>
  getActiveArtworkVocabulary().sets.creature.has(cue);

/** Accept only exact reviewed labels or a size + known species compound. */
export function normalizeCreatureCue(raw: string): string[] {
  const lower = raw.trim().toLowerCase().replace(/\s+/g, " ");
  const aliases = getActiveArtworkVocabulary().creatureAliases;
  const exact = aliases.get(lower) ?? lower;
  if (isCreatureCue(exact)) return [exact];
  const [prefix, noun, ...rest] = lower.split(/[ -]+/);
  const size = aliases.get(prefix ?? "") ?? prefix;
  const kind = aliases.get(noun ?? "") ?? noun;
  return !rest.length &&
    size &&
    kind &&
    isCreatureSize(size) &&
    isCreatureSpecies(kind)
    ? [kind, size]
    : [];
}
