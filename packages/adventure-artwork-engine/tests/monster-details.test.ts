import { describe, expect, it } from "vitest";
import { matchArtworkWithEvidence, partitionVisualCues } from "../src";
import { seedArtwork } from "../src/catalogue/seed";
import { parseCatalogue, type ArtworkAsset } from "../src/catalogue";
import { classifyMonsterCue } from "../src/monster-anatomy";
import { monsterKind } from "../src/monster-details";

const npc = seedArtwork.find((asset) => asset.type === "npc")!;
const picture = (primaryCues: string[], settingCues: string[] = []) =>
  ({
    ...npc,
    id: "monster-fixture-01",
    type: "monster",
    genres: ["fantasy"],
    primaryCues,
    settingCues,
    moodCues: [],
    timeCues: [],
    demographicCues: [],
    excludes: [],
  }) as ArtworkAsset;

const CAT = [
  "beast",
  "large",
  "horse-sized-feline",
  "four-legged-predator",
  "hearth-ember-eyes",
  "wide-furred-paws",
  "retractile-hooked-claws",
  "long-balancing-tail",
  "pale-twitching-whiskers",
  "snowbound-mountain-roads",
  "pitch-black-dense-fur",
];
const catPicture = picture(CAT, ["mountain"]);
const match = (primaryCues: string[], asset = catPicture) =>
  matchArtworkWithEvidence([asset], {
    type: "monster",
    genre: "fantasy",
    primaryCues,
  });

describe("creature details rank pictures but do not block them", () => {
  it.each([
    "hearth-ember-eyes",
    "retractile-hooked-claws",
    "long-balancing-tail",
    "snowbound-mountain-roads",
    "deep-jungle-canopy",
  ])("treats %s as a detail", (cue) =>
    expect(classifyMonsterCue(cue)).toBe("preferred"),
  );

  it.each([
    "three-eyes",
    "six-glowing-eyes",
    "four-compound-eyes",
    "stalked-eyes",
    "scorpion-tail",
    "serpent-headed-tail",
    "prehensile-tail",
    "bone-antlers",
    "feathered-wings",
    "mountain-lion",
  ])("keeps %s as defining anatomy", (cue) =>
    expect(classifyMonsterCue(cue)).toBe("required"),
  );

  it("keeps every detail for the picture prompt", () => {
    expect(partitionVisualCues("monster", CAT).primaryCues.sort()).toEqual(
      [...CAT].sort(),
    );
  });
});

describe("monsterKind", () => {
  it.each([
    ["horse-sized-feline", "feline"],
    ["giant-black-cat", "feline"],
    ["four-legged-predator", "quadruped"],
    ["winged-cat", "winged-feline"],
    ["bone-antlers", "bone-antlers"],
    ["large", "large"],
  ])("%s is %s", (cue, kind) => expect(monsterKind(cue)).toBe(kind));
});

describe("one creature's picture serves similar creatures", () => {
  it("accepts the catalogue entry and matches its own creature fully", () => {
    expect(parseCatalogue([catPicture])).toHaveLength(1);
    expect(match([...CAT, "mountain"])?.evidence.coverage).toBe("complete");
  });

  it("matches another giant cat described in other words, as a partial match", () => {
    const other = match([
      "beast",
      "large",
      "giant-black-cat",
      "quadruped",
      "amber-eyes",
      "hooked-claws",
      "dark-pine-forest",
    ]);
    expect(other?.evidence.coverage).toBe("partial");
  });

  it("still matches when the place is not among the picture's cues", () => {
    const withoutPlace = picture(CAT.filter((cue) => !cue.endsWith("-roads")));
    expect(match(CAT, withoutPlace)).not.toBeNull();
  });

  it.each([
    ["another animal", ["beast", "large", "horse-sized-hound"]],
    ["another size", ["beast", "small", "small-black-cat"]],
    ["wings", ["beast", "large", "black-cat", "feathered-wings"]],
    ["a winged kind", ["beast", "large", "winged-cat"]],
    ["extra eyes", ["beast", "large", "black-cat", "three-eyes"]],
    ["another family", ["undead", "large", "black-cat"]],
    ["another species", ["beast", "large", "wolf"]],
    ["no kind at all", ["beast", "large", "amber-eyes"]],
    ["an unstated size", ["beast", "mouse-sized-feline"]],
  ])("refuses %s", (_reason, cues) => expect(match(cues)).toBeFalsy());

  it("refuses a picture showing anatomy nobody asked for", () => {
    const antlered = picture([...CAT, "bone-antlers"]);
    expect(match(["beast", "large", "black-cat"], antlered)).toBeFalsy();
    expect(match([...CAT, "bone-antlers"], antlered)).toBeTruthy();
  });

  it("prefers the picture whose details fit best", () => {
    const green = {
      ...picture(["beast", "large", "black-cat", "green-eyes"]),
      id: "monster-fixture-green",
    };
    const amber = {
      ...picture(["beast", "large", "black-cat", "amber-eyes"]),
      id: "monster-fixture-amber",
    };
    const best = matchArtworkWithEvidence([green, amber], {
      type: "monster",
      genre: "fantasy",
      primaryCues: ["beast", "large", "black-cat", "amber-eyes"],
    });
    expect(best?.asset.id).toBe(amber.id);
  });
});
