import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as cues from "../src/cues";
import * as creature from "../src/creature-cues";
import {
  extractVisualCueTokens,
  partitionVisualCues,
} from "../src/visual-cues";

/**
 * Frozen from the code before the vocabulary became data (#5883). With the
 * bundled document active, every helper must answer exactly as it did then.
 * Regenerate only on purpose (and bump ARTWORK_MATCHER_VERSION):
 * UPDATE_VOCABULARY_BASELINE=1 bun test tests/vocabulary-baseline.test.ts
 */
const FIXTURE = fileURLToPath(
  new URL("./fixtures/vocabulary-baseline.json", import.meta.url),
);

const extraProbes = [
  "",
  " ",
  "Forest",
  "  FOREST  ",
  "Town   Hall",
  "town hall",
  "Fortune Teller",
  "street  child",
  "Half Elf",
  "half-orc",
  "dwarf-friend",
  "elfish",
  "large wolf",
  "Huge-Dragon",
  "giant spider",
  "tiny rat extra",
  "small",
  "medium bear",
  "gargantuan hydra",
  "huge",
  "creature",
  "monsters",
  "armored",
  "sensitive",
  "kobold",
  "name-with-hyphen",
  "a",
  "123",
  "torch-lit",
  "moon lit",
];

const texts = [
  "A half elf ranger by moonlight in the town hall",
  "The Fortune-Teller and a street child met in a rainy village",
  "dwarf-friend traveller at the city-hall",
  "foggy mountains, snowy hills and a torchlit cave",
  "Three Goblins ambushed the merchants at dawn",
  "An elderly woman and a young man by the harbour",
  "Nothing reviewed here at all",
  "town halls and town-halls and city halls",
  "",
];

const probes = (): string[] => {
  const all = new Set<string>(extraProbes);
  for (const word of cues.ARTWORK_CUES) all.add(word);
  for (const key of Object.keys(cues.CUE_SYNONYMS)) all.add(key);
  for (const list of Object.values(creature.CREATURE_VISUAL_FACETS))
    for (const word of list) all.add(word);
  for (const word of cues.ARTWORK_CUES) all.add(word.toUpperCase());
  return [...all].sort();
};

const predicates = {
  isArtworkCue: cues.isArtworkCue,
  isSettingCue: cues.isSettingCue,
  isNpcPersonCue: cues.isNpcPersonCue,
  isNpcAncestryCue: cues.isNpcAncestryCue,
  isNpcGenericRoleCue: cues.isNpcGenericRoleCue,
  isNpcGenderCue: cues.isNpcGenderCue,
  isNpcAgeCue: cues.isNpcAgeCue,
  isNpcDemographicCue: cues.isNpcDemographicCue,
  isSceneCue: cues.isSceneCue,
  isLightingCue: cues.isLightingCue,
  isWeatherCue: cues.isWeatherCue,
  isDaypartCue: cues.isDaypartCue,
  isSeasonCue: cues.isSeasonCue,
  isMoodCue: cues.isMoodCue,
  isTimeCue: cues.isTimeCue,
  isTransientArtworkCue: cues.isTransientArtworkCue,
  isCreatureSpecies: creature.isCreatureSpecies,
  isCreatureFamily: creature.isCreatureFamily,
  isCreatureSize: creature.isCreatureSize,
  isCreatureForm: creature.isCreatureForm,
  isCreatureAnchor: creature.isCreatureAnchor,
  isCreatureCue: creature.isCreatureCue,
} as const;

function snapshot() {
  const list = probes();
  const types = ["location", "npc", "scene", "atmosphere", "monster"] as const;
  const mixed = [
    "forest",
    "Town Hall",
    "elf",
    "wizard",
    "female",
    "moonlit",
    "ominous",
    "rain",
    "large wolf",
    "undead",
    "winged",
    "village",
    "city",
    "interior",
    "ambush",
    "snow",
    "kobold",
  ];
  return {
    probes: list,
    predicates: Object.fromEntries(
      Object.entries(predicates).map(([name, fn]) => [
        name,
        list.filter((probe) => fn(probe)),
      ]),
    ),
    normalizeArtworkCue: list.map((p) => cues.normalizeArtworkCue(p) ?? null),
    normalizeCreatureCue: list.map((p) => creature.normalizeCreatureCue(p)),
    extractVisualCueTokens: texts.map((t) => extractVisualCueTokens([t])),
    extractAll: extractVisualCueTokens(texts),
    partition: types.map((type) => partitionVisualCues(type, mixed)),
    ARTWORK_CUES: [...cues.ARTWORK_CUES],
    ARTWORK_VISUAL_FACETS: cues.ARTWORK_VISUAL_FACETS,
    CREATURE_VISUAL_FACETS: creature.CREATURE_VISUAL_FACETS,
    CUE_SYNONYMS: cues.CUE_SYNONYMS,
  };
}

describe("vocabulary baseline", () => {
  it("matches the frozen pre-refactor behaviour", () => {
    // JSON round trip drops readonly and undefined, as the fixture does.
    const actual = JSON.parse(JSON.stringify(snapshot()));
    if (process.env.UPDATE_VOCABULARY_BASELINE === "1") {
      writeFileSync(FIXTURE, JSON.stringify(actual, null, 1) + "\n");
    }
    expect(actual).toEqual(JSON.parse(readFileSync(FIXTURE, "utf8")));
  });

  it("detects a changed answer", () => {
    const frozen = JSON.parse(readFileSync(FIXTURE, "utf8"));
    const changed = JSON.parse(JSON.stringify(snapshot()));
    changed.predicates.isSettingCue.pop();
    expect(changed).not.toEqual(frozen);
  });
});
