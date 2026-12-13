import type { ArtworkVocabularyDocument } from "./schema";

/**
 * The reviewed vocabulary shipped in the code: today's cue words, facets and
 * synonyms as data. Any edit changes the fingerprint and therefore needs an
 * ARTWORK_MATCHER_VERSION bump (see tests/vocabulary.test.ts). Data only.
 */
export const BUNDLED_ARTWORK_VOCABULARY_FINGERPRINT =
  "7978b55d1c32cf5db7fa5834a334d81225d29d2fa25f267d5536436d59bba59a";

export const BUNDLED_ARTWORK_VOCABULARY: ArtworkVocabularyDocument = {
  kind: "codex-cryptica.artwork-vocabulary",
  schemaVersion: 1,
  label: "bundled-m10",
  fingerprint:
    "7978b55d1c32cf5db7fa5834a334d81225d29d2fa25f267d5536436d59bba59a",
  entries: [
    {
      word: "forest",
      facets: ["setting"],
      synonyms: ["forests"],
    },
    {
      word: "woodland",
      facets: ["setting"],
      synonyms: ["woods", "woodlands"],
    },
    {
      word: "mountain",
      facets: ["setting"],
      synonyms: ["mountains"],
    },
    {
      word: "hills",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "plains",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "desert",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "swamp",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "river",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "coast",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "ocean",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "island",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "tundra",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "snow",
      facets: ["setting", "weather"],
      synonyms: ["snowy"],
    },
    {
      word: "cave",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "ruins",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "village",
      facets: ["setting"],
      synonyms: ["villages"],
    },
    {
      word: "town",
      facets: ["setting"],
      synonyms: ["towns"],
    },
    {
      word: "town-hall",
      facets: ["setting"],
      synonyms: [
        "town hall",
        "town halls",
        "town-halls",
        "city hall",
        "city-hall",
      ],
    },
    {
      word: "city",
      facets: ["setting"],
      synonyms: ["cities"],
    },
    {
      word: "harbour",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "road",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "castle",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "temple",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "tavern",
      facets: ["setting"],
      synonyms: ["inns"],
    },
    {
      word: "market",
      facets: ["setting"],
      synonyms: ["markets"],
    },
    {
      word: "farm",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "space-station",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "starship",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "laboratory",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "industrial",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "urban",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "rural",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "wilderness",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "interior",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "exterior",
      facets: ["setting"],
      synonyms: [],
    },
    {
      word: "traveller",
      facets: ["generic-role"],
      synonyms: ["travelers", "traveler", "travellers"],
    },
    {
      word: "merchant",
      facets: ["specific-role"],
      synonyms: ["merchants"],
    },
    {
      word: "guard",
      facets: ["specific-role"],
      synonyms: ["guards"],
    },
    {
      word: "scholar",
      facets: ["specific-role"],
      synonyms: ["scholars"],
    },
    {
      word: "explorer",
      facets: ["specific-role"],
      synonyms: [],
    },
    {
      word: "worker",
      facets: ["generic-role"],
      synonyms: ["workers"],
    },
    {
      word: "human",
      facets: ["ancestry"],
      synonyms: ["humans"],
    },
    {
      word: "elf",
      facets: ["ancestry"],
      synonyms: ["elves", "elven"],
    },
    {
      word: "dwarf",
      facets: ["ancestry"],
      synonyms: ["dwarves", "dwarven"],
    },
    {
      word: "halfling",
      facets: ["ancestry"],
      synonyms: ["halflings"],
    },
    {
      word: "half-elf",
      facets: ["ancestry"],
      synonyms: ["half elf"],
    },
    {
      word: "half-orc",
      facets: ["ancestry"],
      synonyms: ["half orc"],
    },
    {
      word: "orc",
      facets: ["ancestry"],
      synonyms: ["orcs", "orcish"],
    },
    {
      word: "tiefling",
      facets: ["ancestry"],
      synonyms: [],
    },
    {
      word: "dragonborn",
      facets: ["ancestry"],
      synonyms: [],
    },
    {
      word: "gnome",
      facets: ["ancestry"],
      synonyms: ["gnomes"],
    },
    {
      word: "fighter",
      facets: ["specific-role"],
      synonyms: ["fighters"],
    },
    {
      word: "paladin",
      facets: ["specific-role"],
      synonyms: [],
    },
    {
      word: "ranger",
      facets: ["specific-role"],
      synonyms: ["rangers"],
    },
    {
      word: "rogue",
      facets: ["specific-role"],
      synonyms: ["rogues", "thief"],
    },
    {
      word: "wizard",
      facets: ["specific-role"],
      synonyms: ["wizards"],
    },
    {
      word: "cleric",
      facets: ["specific-role"],
      synonyms: ["clerics", "priest", "priestess"],
    },
    {
      word: "bard",
      facets: ["specific-role"],
      synonyms: ["minstrel"],
    },
    {
      word: "druid",
      facets: ["specific-role"],
      synonyms: [],
    },
    {
      word: "barbarian",
      facets: ["specific-role"],
      synonyms: [],
    },
    {
      word: "warlock",
      facets: ["specific-role"],
      synonyms: [],
    },
    {
      word: "monk",
      facets: ["specific-role"],
      synonyms: [],
    },
    {
      word: "noble",
      facets: ["specific-role"],
      synonyms: [],
    },
    {
      word: "elder",
      facets: ["specific-role"],
      synonyms: ["reeve"],
    },
    {
      word: "witch",
      facets: ["specific-role"],
      synonyms: [
        "seer",
        "oracle",
        "fortuneteller",
        "fortune-teller",
        "fortune teller",
      ],
    },
    {
      word: "cultist",
      facets: ["specific-role"],
      synonyms: [],
    },
    {
      word: "bandit",
      facets: ["specific-role"],
      synonyms: ["outlaw", "highwayman"],
    },
    {
      word: "official",
      facets: ["specific-role"],
      synonyms: ["magistrate", "judge", "guildmaster"],
    },
    {
      word: "urchin",
      facets: ["specific-role"],
      synonyms: ["street child", "street-child", "beggar"],
    },
    {
      word: "goblin",
      facets: ["ancestry"],
      synonyms: ["goblins"],
    },
    {
      word: "necromancer",
      facets: ["specific-role"],
      synonyms: [],
    },
    {
      word: "innkeeper",
      facets: ["specific-role"],
      synonyms: [
        "inn-keeper",
        "tavern keeper",
        "tavernkeeper",
        "barkeep",
        "barkeeper",
      ],
    },
    {
      word: "healer",
      facets: ["specific-role"],
      synonyms: ["healers", "medic", "paramedic", "herbalist"],
    },
    {
      word: "smith",
      facets: ["specific-role"],
      synonyms: ["blacksmiths", "smiths", "blacksmith"],
    },
    {
      word: "informant",
      facets: ["specific-role"],
      synonyms: [],
    },
    {
      word: "ambush",
      facets: ["scene"],
      synonyms: ["ambushed"],
    },
    {
      word: "camp",
      facets: ["scene"],
      synonyms: ["campfire", "camping"],
    },
    {
      word: "council",
      facets: ["scene"],
      synonyms: [],
    },
    {
      word: "ritual",
      facets: ["scene"],
      synonyms: [],
    },
    {
      word: "delve",
      facets: ["scene"],
      synonyms: [],
    },
    {
      word: "trade",
      facets: ["scene"],
      synonyms: [],
    },
    {
      word: "celebration",
      facets: ["scene"],
      synonyms: [],
    },
    {
      word: "torchlit",
      facets: ["lighting"],
      synonyms: ["torchlight"],
    },
    {
      word: "candlelit",
      facets: ["lighting"],
      synonyms: ["candlelight"],
    },
    {
      word: "firelit",
      facets: ["lighting"],
      synonyms: [],
    },
    {
      word: "moonlit",
      facets: ["lighting"],
      synonyms: ["moonlight"],
    },
    {
      word: "sunlit",
      facets: ["lighting"],
      synonyms: ["sunlight"],
    },
    {
      word: "neon-lit",
      facets: ["lighting"],
      synonyms: [],
    },
    {
      word: "emergency-lighting",
      facets: ["lighting"],
      synonyms: [],
    },
    {
      word: "starlit",
      facets: ["lighting"],
      synonyms: ["starlight"],
    },
    {
      word: "storm",
      facets: ["weather"],
      synonyms: ["thunderstorm"],
    },
    {
      word: "quiet",
      facets: ["mood"],
      synonyms: [],
    },
    {
      word: "busy",
      facets: ["mood"],
      synonyms: [],
    },
    {
      word: "ominous",
      facets: ["mood"],
      synonyms: [],
    },
    {
      word: "hopeful",
      facets: ["mood"],
      synonyms: [],
    },
    {
      word: "mysterious",
      facets: ["mood"],
      synonyms: [],
    },
    {
      word: "day",
      facets: ["daypart"],
      synonyms: ["daylight"],
    },
    {
      word: "night",
      facets: ["daypart"],
      synonyms: [],
    },
    {
      word: "dawn",
      facets: ["daypart"],
      synonyms: [],
    },
    {
      word: "dusk",
      facets: ["daypart"],
      synonyms: [],
    },
    {
      word: "rain",
      facets: ["weather"],
      synonyms: ["rainy"],
    },
    {
      word: "fog",
      facets: ["weather"],
      synonyms: ["foggy", "misty", "mist"],
    },
    {
      word: "winter",
      facets: ["season"],
      synonyms: [],
    },
    {
      word: "summer",
      facets: ["season"],
      synonyms: [],
    },
    {
      word: "female",
      facets: ["gender"],
      synonyms: ["woman", "lady", "girl"],
    },
    {
      word: "male",
      facets: ["gender"],
      synonyms: ["man", "gentleman", "boy"],
    },
    {
      word: "androgynous",
      facets: ["gender"],
      synonyms: ["nonbinary", "non-binary"],
    },
    {
      word: "young",
      facets: ["age"],
      synonyms: ["youth", "teen", "teenager"],
    },
    {
      word: "adult",
      facets: ["age"],
      synonyms: ["middle-aged", "middleaged"],
    },
    {
      word: "aged",
      facets: ["age"],
      synonyms: ["elderly", "old", "ancient"],
    },
    {
      word: "wolf",
      facets: ["creature-species"],
      synonyms: ["wolves"],
    },
    {
      word: "spider",
      facets: ["creature-species"],
      synonyms: ["spiders"],
    },
    {
      word: "troll",
      facets: ["creature-species"],
      synonyms: ["trolls"],
    },
    {
      word: "ooze",
      facets: ["creature-species"],
      synonyms: ["oozes", "slime", "slimes"],
    },
    {
      word: "dragon",
      facets: ["creature-species"],
      synonyms: ["dragons"],
    },
    {
      word: "skeleton",
      facets: ["creature-species"],
      synonyms: ["skeletons"],
    },
    {
      word: "zombie",
      facets: ["creature-species"],
      synonyms: ["zombies"],
    },
    {
      word: "ghost",
      facets: ["creature-species"],
      synonyms: ["ghosts"],
    },
    {
      word: "bear",
      facets: ["creature-species"],
      synonyms: ["bears"],
    },
    {
      word: "boar",
      facets: ["creature-species"],
      synonyms: ["boars"],
    },
    {
      word: "rat",
      facets: ["creature-species"],
      synonyms: ["rats"],
    },
    {
      word: "bat",
      facets: ["creature-species"],
      synonyms: ["bats"],
    },
    {
      word: "snake",
      facets: ["creature-species"],
      synonyms: ["snakes"],
    },
    {
      word: "scorpion",
      facets: ["creature-species"],
      synonyms: ["scorpions"],
    },
    {
      word: "lizard",
      facets: ["creature-species"],
      synonyms: ["lizards"],
    },
    {
      word: "wyvern",
      facets: ["creature-species"],
      synonyms: ["wyverns"],
    },
    {
      word: "golem",
      facets: ["creature-species"],
      synonyms: ["golems"],
    },
    {
      word: "demon",
      facets: ["creature-species"],
      synonyms: ["demons"],
    },
    {
      word: "devil",
      facets: ["creature-species"],
      synonyms: ["devils"],
    },
    {
      word: "hydra",
      facets: ["creature-species"],
      synonyms: ["hydras"],
    },
    {
      word: "worm",
      facets: ["creature-species"],
      synonyms: ["worms"],
    },
    {
      word: "insect",
      facets: ["creature-species"],
      synonyms: ["insects"],
    },
    {
      word: "creature",
      facets: ["creature-family"],
      synonyms: ["creatures", "monster", "monsters"],
    },
    {
      word: "beast",
      facets: ["creature-family"],
      synonyms: ["animal", "animals", "beasts"],
    },
    {
      word: "undead",
      facets: ["creature-family"],
      synonyms: [],
    },
    {
      word: "aberration",
      facets: ["creature-family"],
      synonyms: ["aberrations"],
    },
    {
      word: "fiend",
      facets: ["creature-family"],
      synonyms: ["fiends"],
    },
    {
      word: "construct",
      facets: ["creature-family"],
      synonyms: ["constructs"],
    },
    {
      word: "elemental",
      facets: ["creature-family"],
      synonyms: ["elementals"],
    },
    {
      word: "monstrosity",
      facets: ["creature-family"],
      synonyms: ["monstrosities"],
    },
    {
      word: "plant",
      facets: ["creature-family"],
      synonyms: [],
    },
    {
      word: "tiny",
      facets: ["creature-size"],
      synonyms: [],
    },
    {
      word: "small",
      facets: ["creature-size"],
      synonyms: [],
    },
    {
      word: "medium",
      facets: ["creature-size"],
      synonyms: [],
    },
    {
      word: "large",
      facets: ["creature-size"],
      synonyms: [],
    },
    {
      word: "huge",
      facets: ["creature-size"],
      synonyms: ["enormous"],
    },
    {
      word: "giant",
      facets: ["creature-size"],
      synonyms: [],
    },
    {
      word: "gargantuan",
      facets: ["creature-size"],
      synonyms: [],
    },
    {
      word: "winged",
      facets: ["creature-form"],
      synonyms: [],
    },
    {
      word: "quadruped",
      facets: ["creature-form"],
      synonyms: [],
    },
    {
      word: "serpentine",
      facets: ["creature-form"],
      synonyms: [],
    },
    {
      word: "many-legged",
      facets: ["creature-form"],
      synonyms: [],
    },
    {
      word: "amorphous",
      facets: ["creature-form"],
      synonyms: [],
    },
    {
      word: "skeletal",
      facets: ["creature-form"],
      synonyms: [],
    },
    {
      word: "armoured",
      facets: ["creature-form"],
      synonyms: ["armored"],
    },
    {
      word: "aquatic",
      facets: ["creature-form"],
      synonyms: [],
    },
    {
      word: "flying",
      facets: ["creature-form"],
      synonyms: [],
    },
    {
      word: "swarm",
      facets: ["creature-form"],
      synonyms: [],
    },
  ],
};
