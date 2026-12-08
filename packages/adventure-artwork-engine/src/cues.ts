/** Shared provider, persistence and projection bounds. */
export const MAX_VISUAL_CUES = 8;
export const MAX_FACT_VISUAL_CUE_CHARS = 40;
export const MAX_PLACE_VISUAL_CUE_CHARS = 32;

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
  "ambush",
  "camp",
  "council",
  "ritual",
  "delve",
  "trade",
  "celebration",
  "torchlit",
  "candlelit",
  "firelit",
  "moonlit",
  "sunlit",
  "neon-lit",
  "emergency-lighting",
  "starlit",
  "storm",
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
  campfire: "camp",
  camping: "camp",
  ambushed: "ambush",
  candlelight: "candlelit",
  torchlight: "torchlit",
  moonlight: "moonlit",
  sunlight: "sunlit",
  starlight: "starlit",
  thunderstorm: "storm",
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
  rangers: "ranger",
  rogues: "rogue",
  merchants: "merchant",
  clerics: "cleric",
  scholars: "scholar",
  fighters: "fighter",
  workers: "worker",
  travelers: "traveller",
  traveler: "traveller",
  travellers: "traveller",
  healers: "healer",
  inns: "tavern",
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

const MOOD_CUES = new Set([
  "quiet",
  "busy",
  "ominous",
  "hopeful",
  "mysterious",
]);
const SCENE_CUES = new Set([
  "ambush",
  "camp",
  "council",
  "ritual",
  "delve",
  "trade",
  "celebration",
]);
const LIGHTING_CUES = new Set([
  "torchlit",
  "candlelit",
  "firelit",
  "moonlit",
  "sunlit",
  "neon-lit",
  "emergency-lighting",
  "starlit",
]);
const WEATHER_CUES = new Set(["rain", "fog", "snow", "storm"]);
const DAYPART_CUES = new Set(["day", "night", "dawn", "dusk"]);
const SEASON_CUES = new Set(["winter", "summer"]);

export const isSceneCue = (cue: string): boolean => SCENE_CUES.has(cue);
export const isLightingCue = (cue: string): boolean => LIGHTING_CUES.has(cue);
export const isWeatherCue = (cue: string): boolean => WEATHER_CUES.has(cue);
export const isDaypartCue = (cue: string): boolean => DAYPART_CUES.has(cue);
export const isSeasonCue = (cue: string): boolean => SEASON_CUES.has(cue);

const TIME_CUES = new Set([
  "day",
  "night",
  "dawn",
  "dusk",
  "rain",
  "fog",
  "winter",
  "summer",
  "snow",
  "storm",
  ...LIGHTING_CUES,
]);

export function isMoodCue(cue: string): boolean {
  return MOOD_CUES.has(cue);
}

export function isTimeCue(cue: string): boolean {
  return TIME_CUES.has(cue);
}

export function normalizeArtworkCue(raw: string): string | undefined {
  const lower = raw.trim().toLowerCase().replace(/\s+/g, " ");
  const value = CUE_SYNONYMS[lower] ?? lower;
  return isArtworkCue(value) ? value : undefined;
}

export function isTransientArtworkCue(raw: string): boolean {
  const cue = normalizeArtworkCue(raw);
  return cue !== undefined && (isMoodCue(cue) || isTimeCue(cue));
}

/** The prompt uses the same reviewed vocabulary that the matcher recognises. */
export const ARTWORK_VISUAL_FACETS = {
  ancestry: ARTWORK_CUES.filter(isNpcAncestryCue),
  role: ARTWORK_CUES.filter(
    (cue) => isNpcPersonCue(cue) && !isNpcAncestryCue(cue),
  ),
  presentation: ARTWORK_CUES.filter(isNpcGenderCue),
  age: ARTWORK_CUES.filter(isNpcAgeCue),
  place: ARTWORK_CUES.filter(
    (cue) => isSettingCue(cue) && !isTransientArtworkCue(cue),
  ),
  scene: ARTWORK_CUES.filter(isSceneCue),
  mood: ARTWORK_CUES.filter(isMoodCue),
  lighting: ARTWORK_CUES.filter(isLightingCue),
  weather: ARTWORK_CUES.filter(isWeatherCue),
  time: ARTWORK_CUES.filter((cue) => isDaypartCue(cue) || isSeasonCue(cue)),
} as const;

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
