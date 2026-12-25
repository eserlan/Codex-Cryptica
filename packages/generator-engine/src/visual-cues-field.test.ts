import { describe, expect, it } from "vitest";
import {
  MAX_CREATURE_VISUAL_CUE_CHARS,
  MAX_CREATURE_VISUAL_CUE_WORDS,
  MAX_CREATURE_VISUAL_CUES,
  MAX_VISUAL_CUES,
  creatureVisualCuesField,
  parseCategorizedVisualCues,
  parseCreatureVisualCues,
  parseVisualCues,
  visualCuesField,
} from "./visual-cues-field";

describe("visual-cues-field", () => {
  it("accepts up to 16 bounded visual cues (<= 24 chars, <= 2 words) for NPC and non-creature generators", () => {
    expect(MAX_VISUAL_CUES).toBe(16);
    expect(
      parseVisualCues([
        " scarred ",
        "tavern",
        "half-elf",
        "three-heads-total",
        "x".repeat(25),
        "too many words",
        "guard",
        "hooded",
        "bearded",
        "young",
        "noble",
        "female",
        "lantern",
        "rainy",
        "night",
        "cloak",
        "leather",
        "tense",
        "seventeenth-cue",
      ]),
    ).toEqual([
      "scarred",
      "tavern",
      "half-elf",
      "three-heads-total",
      "guard",
      "hooded",
      "bearded",
      "young",
      "noble",
      "female",
      "lantern",
      "rainy",
      "night",
      "cloak",
      "leather",
      "tense",
    ]);
    expect(visualCuesField(["bad:cue"])).toEqual({});
    expect(visualCuesField(["scarred"])).toEqual({ visualCues: ["scarred"] });
  });

  it("parses categorized NPC visualCues objects into visualCueGroups and flattened deduplicated visualCues", () => {
    const raw = {
      primary: [" Nomad ", "human", "nomad", "bad:cue", 42],
      demographics: ["Male", "adult"],
      features: ["oil-stained", "scarred", "Toma Zoric of the Culverts"],
      setting: ["culvert", "alley"],
      mood: ["tense"],
      time: ["night", "rain"],
      unknownCategory: ["ignored"],
    };

    expect(parseCategorizedVisualCues(raw)).toEqual({
      primary: ["nomad", "human"],
      demographics: ["male", "adult"],
      features: ["oil-stained", "scarred"],
      setting: ["culvert", "alley"],
      mood: ["tense"],
      time: ["night", "rain"],
    });

    expect(parseVisualCues(raw)).toEqual([
      "nomad",
      "human",
      "male",
      "adult",
      "oil-stained",
      "scarred",
      "culvert",
      "alley",
      "tense",
      "night",
      "rain",
    ]);

    expect(visualCuesField(raw)).toEqual({
      visualCues: [
        "nomad",
        "human",
        "male",
        "adult",
        "oil-stained",
        "scarred",
        "culvert",
        "alley",
        "tense",
        "night",
        "rain",
      ],
      visualCueGroups: {
        primary: ["nomad", "human"],
        demographics: ["male", "adult"],
        features: ["oil-stained", "scarred"],
        setting: ["culvert", "alley"],
        mood: ["tense"],
        time: ["night", "rain"],
      },
    });
  });

  it("caps flattened categorized visualCues at 16, deduplicates across groups, and omits empty/invalid objects", () => {
    expect(parseCategorizedVisualCues(["flat"])).toBeUndefined();
    expect(
      parseCategorizedVisualCues({ primary: [], features: [123, "bad:cue"] }),
    ).toBeUndefined();
    expect(visualCuesField({ primary: ["bad:cue"], setting: [] })).toEqual({});

    const capped = visualCuesField({
      primary: ["nomad", "courier", "scout", "driver"],
      demographics: ["male", "adult"],
      features: ["oil-stained", "scarred", "hooded", "goggles", "nomad"],
      setting: ["culvert", "alley", "highway", "garage"],
      mood: ["tense", "gritty"],
      time: ["night", "rain"],
    });
    expect(capped.visualCues).toHaveLength(16);
    expect(capped.visualCues).toContain("nomad");
    expect(capped.visualCues).not.toContain("rain");
    expect(capped.visualCueGroups?.time).toEqual(["night", "rain"]);
  });

  it("normalises safe 2-word cues to kebab-case while rejecting apostrophes, digits, and >2 words, and prunes covered primary tokens", () => {
    expect(
      parseVisualCues([
        "wire glasses",
        "alley wall",
        "neon lit",
        "Alaric's horn",
        "guard 2",
        "too many words",
      ]),
    ).toEqual(["wire-glasses", "alley-wall", "neon-lit"]);

    const parsed = parseCategorizedVisualCues({
      primary: [
        "corporate agent",
        "agent",
        "corporate-clone",
        "clone",
        "half-elf",
        "elf",
        "reagent",
        "elf-ranger",
      ],
      features: ["wire glasses", "Alaric's ring", "three word phrase"],
      setting: ["alley wall"],
      mood: ["neon lit"],
    });
    expect(parsed).toEqual({
      primary: [
        "corporate-agent",
        "corporate-clone",
        "half-elf",
        "reagent",
        "elf-ranger",
      ],
      features: ["wire-glasses"],
      setting: ["alley-wall"],
      mood: ["neon-lit"],
    });
  });

  it("supports 6-16 compact lowercase kebab-case relational creature cues up to 64 chars and 6 words", () => {
    expect(MAX_CREATURE_VISUAL_CUES).toBe(16);
    expect(MAX_CREATURE_VISUAL_CUE_CHARS).toBe(64);
    expect(MAX_CREATURE_VISUAL_CUE_WORDS).toBe(6);

    const mirageInput = [
      "chimera",
      "large",
      "quadruped",
      "three-heads-total",
      "Lioness Main Head",
      "ibex shoulder head",
      "serpent headed tail",
      "feline-forebody",
      "Split Hind Hooves",
      "pale-feathered-spine",
      "desert",
      "tawny-fur",
      "pebbled-flanks",
      "heat-shimmer",
      "sapient",
      "observant",
      "seventeenth-cue-overflow",
    ];

    const parsed = parseCreatureVisualCues(mirageInput);
    expect(parsed).toEqual([
      "chimera",
      "large",
      "quadruped",
      "three-heads-total",
      "lioness-main-head",
      "ibex-shoulder-head",
      "serpent-headed-tail",
      "feline-forebody",
      "split-hind-hooves",
      "pale-feathered-spine",
      "desert",
      "tawny-fur",
      "pebbled-flanks",
      "heat-shimmer",
      "sapient",
      "observant",
    ]);
    expect(parsed).toHaveLength(16);
  });

  it("drops digits, punctuation, >6 words, >64 chars, duplicates, and non-strings in parseCreatureVisualCues", () => {
    expect(
      parseCreatureVisualCues([
        "3-heads-total",
        "two 2 heads",
        "one two three four five six seven",
        "a".repeat(65),
        "x",
        "Alaric's horn",
        "bad:punct",
        "",
        "   ",
        42,
        null,
        "split-hind-hooves",
        "Split Hind Hooves",
        "a".repeat(64),
      ]),
    ).toEqual(["split-hind-hooves", "a".repeat(64)]);
    expect(creatureVisualCuesField(["3-heads", "bad:punct"])).toEqual({});
    expect(creatureVisualCuesField(["wolf", "quadruped"])).toEqual({
      visualCues: ["wolf", "quadruped"],
    });
  });

  it("keeps longer poses in mood only and still drops overlong or malformed ones (#6371)", () => {
    const long = "standing-behind-market-stall";
    expect(
      parseCategorizedVisualCues({
        features: [long],
        mood: [
          "Turning from shrine door",
          long,
          "a".repeat(40),
          "a".repeat(41),
          "ring-2",
          "bad!",
          7,
        ],
      }),
    ).toEqual({ mood: ["turning-from-shrine-door", long, "a".repeat(40)] });
  });
});
