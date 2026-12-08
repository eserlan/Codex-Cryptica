/** Public, genre-neutral creature vocabulary. These are independent of NPC ancestry
 * and role, and do not imply hostility, alignment, abilities or secret lore. */
export const CREATURE_VISUAL_FACETS = {
  species: [
    "wolf",
    "spider",
    "troll",
    "ooze",
    "dragon",
    "skeleton",
    "zombie",
    "ghost",
    "bear",
    "boar",
    "rat",
    "bat",
    "snake",
    "scorpion",
    "lizard",
    "wyvern",
    "golem",
    "demon",
    "devil",
    "hydra",
    "worm",
    "insect",
  ],
  family: [
    "creature",
    "beast",
    "undead",
    "aberration",
    "fiend",
    "construct",
    "elemental",
    "monstrosity",
    "plant",
  ],
  size: ["tiny", "small", "medium", "large", "huge", "giant", "gargantuan"],
  form: [
    "winged",
    "quadruped",
    "serpentine",
    "many-legged",
    "amorphous",
    "skeletal",
    "armoured",
    "aquatic",
    "flying",
    "swarm",
  ],
} as const;

export const VISUAL_CHARACTER_SUBJECTS = ["npc", "monster"] as const;
export type VisualCharacterSubject = (typeof VISUAL_CHARACTER_SUBJECTS)[number];

const species = new Set<string>(CREATURE_VISUAL_FACETS.species);
const families = new Set<string>(CREATURE_VISUAL_FACETS.family);
const sizes = new Set<string>(CREATURE_VISUAL_FACETS.size);
const forms = new Set<string>(CREATURE_VISUAL_FACETS.form);

export const isCreatureSpecies = (cue: string): boolean => species.has(cue);
export const isCreatureFamily = (cue: string): boolean => families.has(cue);
export const isCreatureSize = (cue: string): boolean => sizes.has(cue);
export const isCreatureForm = (cue: string): boolean => forms.has(cue);
export const isCreatureAnchor = (cue: string): boolean =>
  species.has(cue) || families.has(cue);
export const isCreatureCue = (cue: string): boolean =>
  isCreatureAnchor(cue) || sizes.has(cue) || forms.has(cue);

const aliases: Readonly<Record<string, string>> = {
  wolves: "wolf",
  spiders: "spider",
  trolls: "troll",
  oozes: "ooze",
  dragons: "dragon",
  skeletons: "skeleton",
  zombies: "zombie",
  ghosts: "ghost",
  bears: "bear",
  boars: "boar",
  rats: "rat",
  bats: "bat",
  snakes: "snake",
  scorpions: "scorpion",
  lizards: "lizard",
  wyverns: "wyvern",
  golems: "golem",
  demons: "demon",
  devils: "devil",
  hydras: "hydra",
  worms: "worm",
  insects: "insect",
  creatures: "creature",
  monster: "creature",
  monsters: "creature",
  animal: "beast",
  animals: "beast",
  beasts: "beast",
  aberrations: "aberration",
  fiends: "fiend",
  constructs: "construct",
  elementals: "elemental",
  monstrosities: "monstrosity",
  slime: "ooze",
  slimes: "ooze",
  enormous: "huge",
  armored: "armoured",
};

/** Accept only exact reviewed labels or a size + known species compound. */
export function normalizeCreatureCue(raw: string): string[] {
  const lower = raw.trim().toLowerCase().replace(/\s+/g, " ");
  const exact = aliases[lower] ?? lower;
  if (isCreatureCue(exact)) return [exact];
  const [prefix, noun, ...rest] = lower.split(/[ -]+/);
  const size = aliases[prefix ?? ""] ?? prefix;
  const kind = aliases[noun ?? ""] ?? noun;
  return !rest.length &&
    size &&
    kind &&
    isCreatureSize(size) &&
    isCreatureSpecies(kind)
    ? [kind, size]
    : [];
}
