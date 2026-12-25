import { describe, expect, it } from "vitest";
import {
  classifyMonsterCue,
  matchArtworkWithEvidence,
  sanitizePublicGeneratorCues,
} from "../src";
import { seedArtwork } from "../src/catalogue/seed";
import type { ArtworkAsset } from "../src/catalogue";
import { monsterGroupSize, monsterKind } from "../src/monster-details";

const npc = seedArtwork.find((asset) => asset.type === "npc")!;
const picture = (primaryCues: string[]) =>
  ({
    ...npc,
    id: "monster-fixture-01",
    type: "monster",
    genres: ["fantasy"],
    primaryCues,
    settingCues: [],
    moodCues: [],
    timeCues: [],
    demographicCues: [],
    excludes: [],
  }) as ArtworkAsset;
const match = (primaryCues: string[], asset: ArtworkAsset) =>
  matchArtworkWithEvidence([asset], {
    type: "monster",
    genre: "fantasy",
    primaryCues,
  });

const TRIO = [
  "undead",
  "medium",
  "three-human-sized-wraiths",
  "ragged-rime-stiff-garments",
  "blue-grey-frostbitten-faces",
  "ice-rimed-translucent-fingers",
  "mist-trailing-hems",
  "frosted-door-latch",
  "hollow-amber-eyes",
];

describe("group size", () => {
  it.each([
    ["three-human-sized-wraiths", 3],
    ["two-ragged-ghouls", 2],
    ["three-human-sized-spirits", 3],
    ["six-wolves", 6],
    ["three-gaunt-figures", 3],
    ["three-heads-total", undefined],
    ["two-headed-dogs", undefined],
    ["four-broad-paddles", undefined],
    ["one-wraith", undefined],
    ["black-cat", undefined],
  ])("%s shows %s", (cue, size) => expect(monsterGroupSize(cue)).toBe(size));

  it("names the same kind whatever the number", () => {
    expect(monsterKind("three-human-sized-wraiths")).toBe("wraith");
    expect(monsterKind("pale-wraith")).toBe("wraith");
  });
});

describe("the privacy filter keeps what a creature is", () => {
  const scrub = (visualCues: string[], text: string, title = "The Vigil") =>
    sanitizePublicGeneratorCues({
      type: "monster",
      visualCues,
      title,
      userText: [text],
      generatedText: [text],
    });

  it("does not take a common creature word for a name", () => {
    expect(
      scrub(["three-human-sized-wraiths"], "Beware the Wassail Wraiths."),
    ).toEqual(["three-human-sized-wraiths"]);
    expect(scrub(["pale-wraith"], "A tale.", "The Frost Wraith")).toEqual([
      "pale-wraith",
    ]);
  });

  it("keeps the animal when the title names it", () => {
    expect(
      scrub(["giant-river-otter"], "A tale.", "Lanternwake River Otter"),
    ).toEqual(["giant-river-otter"]);
  });

  it("keeps title words the write-up uses as ordinary words", () => {
    const cues = ["singing-outside-tavern-door", "frost-crusted-fingers"];
    const text = "Each frozen door is rimed with frost.";
    expect(scrub(cues, text, "Frost at the Door")).toEqual(cues);
    // Never used as an ordinary word, so it may be a name.
    expect(scrub(["frost-crusted-fingers"], "A tale.", "Aldric Frost")).toEqual(
      [],
    );
    expect(
      sanitizePublicGeneratorCues({
        type: "monster",
        visualCues: ["frost-crusted-fingers"],
        generatedText: [text],
        blockedNames: ["Aldric Frost"],
      }),
    ).toEqual([]);
  });

  it("removes an invented name but keeps the count", () => {
    expect(
      scrub(["three-gaunt-vexlings"], "Beware the Dread Vexlings."),
    ).toEqual(["three-gaunt-figures"]);
  });

  it.each(["gaunt-aldric", "two-headed-aldric", "aldric-scarred-face"])(
    "still drops the personal name in %s",
    (cue) => expect(scrub([cue], "It serves Aldric Vane.")).toEqual([]),
  );

  it("does not relax the filter for people", () => {
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        visualCues: ["raven"],
        userText: ["Her name is Raven."],
      }),
    ).toEqual([]);
  });
});

describe("group pictures", () => {
  it.each([
    "ragged-rime-stiff-garments",
    "blue-grey-frostbitten-faces",
    "ice-rimed-translucent-fingers",
    "mist-trailing-hems",
    "frosted-door-latch",
    "rimed-village-thresholds",
    "midnight-tavern-doors",
    "hypnotic-three-part-carol",
    "low-pulsing-calls",
  ])("treats %s as a detail", (cue) =>
    expect(classifyMonsterCue(cue)).toBe("preferred"),
  );

  it.each(["three-faces", "skull-face", "wolf-face", "webbed-hands"])(
    "keeps %s as defining",
    (cue) => expect(classifyMonsterCue(cue)).toBe("required"),
  );

  it("matches its own trio fully and a similar trio partly", () => {
    expect(match(TRIO, picture(TRIO))?.evidence.coverage).toBe("complete");
    expect(
      match(
        ["undead", "medium", "three-gaunt-wraiths", "tattered-robes"],
        picture(TRIO),
      )?.evidence.coverage,
    ).toBe("partial");
  });

  it.each([
    ["one wraith", ["undead", "medium", "pale-wraith"]],
    ["two wraiths", ["undead", "medium", "two-pale-wraiths"]],
    ["three ghouls", ["undead", "medium", "three-pale-ghouls"]],
    ["no stated kind", ["undead", "medium", "hollow-amber-eyes"]],
  ])("does not show the trio for %s", (_name, cues) =>
    expect(match(cues, picture(TRIO))).toBeFalsy(),
  );

  it("does not show a single wraith for a trio", () => {
    expect(
      match(TRIO, picture(["undead", "medium", "pale-wraith"])),
    ).toBeFalsy();
  });
});

describe("a request that never says what the creature is", () => {
  const vague = ["beast", "large", "four-legged-predator", "amber-eyes"];
  it("is not shown a picture of a particular animal", () => {
    expect(match(vague, picture([...vague, "horse-sized-feline"]))).toBeFalsy();
  });
  it("needs the same details", () => {
    expect(match(vague, picture(vague))).toBeTruthy();
    expect(
      match(vague, picture([...vague.slice(0, 3), "green-eyes"])),
    ).toBeFalsy();
  });
});
