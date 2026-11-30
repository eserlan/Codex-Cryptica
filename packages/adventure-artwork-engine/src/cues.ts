/** Public catalogue vocabulary. Add terms deliberately alongside reviewed assets. */
export const ARTWORK_CUES = [
  "forest",
  "woodland",
  "mountain",
  "hills",
  "plains",
  "desert",
  "swamp",
  "river",
  "coast",
  "ocean",
  "island",
  "tundra",
  "snow",
  "cave",
  "ruins",
  "village",
  "town",
  "town-hall",
  "city",
  "harbour",
  "road",
  "castle",
  "temple",
  "tavern",
  "market",
  "farm",
  "space-station",
  "starship",
  "laboratory",
  "industrial",
  "urban",
  "rural",
  "wilderness",
  "interior",
  "exterior",
  "traveller",
  "merchant",
  "guard",
  "scholar",
  "explorer",
  "worker",
  "human",
  "elf",
  "dwarf",
  "halfling",
  "half-elf",
  "half-orc",
  "orc",
  "tiefling",
  "dragonborn",
  "gnome",
  "fighter",
  "paladin",
  "ranger",
  "rogue",
  "wizard",
  "cleric",
  "bard",
  "druid",
  "barbarian",
  "warlock",
  "monk",
  "noble",
  "elder",
  "witch",
  "cultist",
  "bandit",
  "official",
  "urchin",
  "goblin",
  "necromancer",
  "innkeeper",
  "healer",
  "smith",
  "informant",
  "quiet",
  "busy",
  "ominous",
  "hopeful",
  "mysterious",
  "day",
  "night",
  "dawn",
  "dusk",
  "rain",
  "fog",
  "winter",
  "summer",
  "female",
  "male",
  "androgynous",
  "young",
  "adult",
  "aged",
] as const;

const allowed = new Set<string>(ARTWORK_CUES);

const SETTING_CUES = new Set<string>([
  "forest",
  "woodland",
  "mountain",
  "hills",
  "plains",
  "desert",
  "swamp",
  "river",
  "coast",
  "ocean",
  "island",
  "tundra",
  "snow",
  "cave",
  "ruins",
  "village",
  "town",
  "town-hall",
  "city",
  "harbour",
  "road",
  "castle",
  "temple",
  "tavern",
  "market",
  "farm",
  "space-station",
  "starship",
  "laboratory",
  "industrial",
  "urban",
  "rural",
  "wilderness",
  "interior",
  "exterior",
]);

const NPC_ANCESTRY_CUES = new Set<string>([
  "human",
  "elf",
  "dwarf",
  "halfling",
  "half-elf",
  "half-orc",
  "orc",
  "tiefling",
  "dragonborn",
  "gnome",
  "goblin",
]);

const NPC_GENDER_CUES = new Set<string>(["female", "male", "androgynous"]);

const NPC_AGE_CUES = new Set<string>(["young", "adult", "aged"]);

const NPC_GENERIC_ROLE_CUES = new Set<string>(["worker", "traveller"]);

const NPC_PERSON_CUES = new Set<string>([
  "traveller",
  "merchant",
  "guard",
  "scholar",
  "explorer",
  "worker",
  ...NPC_ANCESTRY_CUES,
  "fighter",
  "paladin",
  "ranger",
  "rogue",
  "wizard",
  "cleric",
  "bard",
  "druid",
  "barbarian",
  "warlock",
  "monk",
  "noble",
  "elder",
  "witch",
  "cultist",
  "bandit",
  "official",
  "urchin",
  "necromancer",
  "innkeeper",
  "healer",
  "smith",
  "informant",
]);

export const CUE_SYNONYMS: Readonly<Record<string, string>> = {
  "town hall": "town-hall",
  "town halls": "town-hall",
  "town-halls": "town-hall",
  "city hall": "town-hall",
  "city-hall": "town-hall",
  forests: "forest",
  woods: "woodland",
  woodlands: "woodland",
  mountains: "mountain",
  villages: "village",
  towns: "town",
  cities: "city",
  markets: "market",
  foggy: "fog",
  misty: "fog",
  mist: "fog",
  rainy: "rain",
  snowy: "snow",
  daylight: "day",
  "half elf": "half-elf",
  "half orc": "half-orc",
  elves: "elf",
  elven: "elf",
  dwarves: "dwarf",
  dwarven: "dwarf",
  orcs: "orc",
  orcish: "orc",
  humans: "human",
  halflings: "halfling",
  gnomes: "gnome",
  goblins: "goblin",
  wizards: "wizard",
  blacksmiths: "smith",
  smiths: "smith",
  guards: "guard",
  reeve: "elder",
  seer: "witch",
  oracle: "witch",
  fortuneteller: "witch",
  "fortune-teller": "witch",
  "fortune teller": "witch",
  magistrate: "official",
  judge: "official",
  guildmaster: "official",
  "street child": "urchin",
  "street-child": "urchin",
  beggar: "urchin",
  priest: "cleric",
  priestess: "cleric",
  medic: "healer",
  paramedic: "healer",
  herbalist: "healer",
  outlaw: "bandit",
  highwayman: "bandit",
  "inn-keeper": "innkeeper",
  "tavern keeper": "innkeeper",
  tavernkeeper: "innkeeper",
  barkeep: "innkeeper",
  barkeeper: "innkeeper",
  blacksmith: "smith",
  thief: "rogue",
  minstrel: "bard",
  woman: "female",
  lady: "female",
  girl: "female",
  man: "male",
  gentleman: "male",
  boy: "male",
  nonbinary: "androgynous",
  "non-binary": "androgynous",
  youth: "young",
  teen: "young",
  teenager: "young",
  "middle-aged": "adult",
  middleaged: "adult",
  elderly: "aged",
  old: "aged",
  ancient: "aged",
};

export function isArtworkCue(value: string): boolean {
  return allowed.has(value);
}

export function isSettingCue(value: string): boolean {
  return SETTING_CUES.has(value);
}

export function isNpcPersonCue(value: string): boolean {
  return NPC_PERSON_CUES.has(value);
}

export function isNpcAncestryCue(value: string): boolean {
  return NPC_ANCESTRY_CUES.has(value);
}

export function isNpcGenericRoleCue(value: string): boolean {
  return NPC_GENERIC_ROLE_CUES.has(value);
}

export function isNpcGenderCue(value: string): boolean {
  return NPC_GENDER_CUES.has(value);
}

export function isNpcAgeCue(value: string): boolean {
  return NPC_AGE_CUES.has(value);
}

export function isNpcDemographicCue(value: string): boolean {
  return NPC_GENDER_CUES.has(value) || NPC_AGE_CUES.has(value);
}

/** Bound and filter already player-visible structured cues, never raw narration. */
export function normalizeArtworkCues(
  values: readonly string[],
  limit = 24,
): string[] {
  const result = new Set<string>();
  for (const raw of values) {
    const lower = raw.trim().toLowerCase();
    const value = CUE_SYNONYMS[lower] ?? lower;
    if (isArtworkCue(value)) result.add(value);
    if (result.size >= limit) break;
  }
  return [...result];
}
