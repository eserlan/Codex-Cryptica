import { describe, expect, it } from "vitest";
import {
  isCreatureBearingCue,
  matchArtworkWithEvidence,
  sanitizePublicGeneratorCues,
} from "../src";
import { seedArtwork } from "../src/catalogue/seed";
import { parseCatalogue, type ArtworkAsset } from "../src/catalogue";

const npc = seedArtwork.find((asset) => asset.type === "npc")!;
const BODY = ["beast", "large", "black-cat"];
const picture = {
  ...npc,
  id: "monster-fixture-01",
  type: "monster",
  genres: ["fantasy"],
  primaryCues: [...BODY, "predatory", "stalking-through-deep-snow"],
  settingCues: [],
  moodCues: [],
  timeCues: [],
  demographicCues: [],
  excludes: [],
} as ArtworkAsset;

describe("creature pose and temperament", () => {
  it.each([
    "feral",
    "stalking-low",
    "singing-in-solemn-harmony",
    "rearing-on-hind-legs",
    "resting-under-folded-wings",
  ])("recognises %s", (cue) => expect(isCreatureBearingCue(cue)).toBe(true));
  it.each([
    "stalking",
    "drifting-cloth-hems",
    "drifting-black-spores",
    "coiled-tail",
    "large",
    "black-cat",
    "sapient",
  ])("does not take %s for one", (cue) =>
    expect(isCreatureBearingCue(cue)).toBe(false),
  );

  it("never blocks a picture of the same kind of creature", () => {
    expect(parseCatalogue([picture])).toHaveLength(1);
    const match = (primaryCues: string[]) =>
      matchArtworkWithEvidence([picture], {
        type: "monster",
        genre: "fantasy",
        primaryCues,
      });
    expect(match(BODY)).toBeTruthy();
    expect(
      match([...BODY, "serene", "resting-on-warm-stones"])?.evidence.coverage,
    ).toBe("partial");
    expect(match([...picture.primaryCues])?.evidence.coverage).toBe("complete");
  });

  it("survives the cue limit when a creature has many details", () => {
    const details =
      "amber green blue red gold silver white black grey brown violet pink orange copper"
        .split(" ")
        .map((colour) => `${colour}-scales`);
    const cues = sanitizePublicGeneratorCues({
      type: "monster",
      visualCues: [...details, "feral", "coiling-around-a-pillar"],
      curatedFields: ["Natural Beast", "Large / Steed-sized"],
      limit: 16,
    });
    expect(cues).toHaveLength(16);
    expect(cues).toEqual(
      expect.arrayContaining(["feral", "coiling-around-a-pillar"]),
    );
  });
});
