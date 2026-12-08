import { describe, expect, it } from "vitest";
import { projectEnvironmentVisualCues } from "../src/environment-visual-cues";
import { matchArtwork } from "../src/matching";
import { seedArtwork } from "../src/catalogue/seed";

const place = { id: "p1", name: "Temple", cues: ["temple", "ruins"] };
const state = (text: string, sceneEvent?: string | null, cues?: string[]) => ({
  situation: { text, placeId: "p1", sceneEvent, cues },
});

describe("committed environment cues", () => {
  it("distinguishes an ordinary shrine visit from a ritual, including legacy committed text", () => {
    expect(
      projectEnvironmentVisualCues(
        place,
        state("You visit the temple. No ritual occurs."),
      ).scene,
    ).toBeUndefined();
    const scene = projectEnvironmentVisualCues(
      place,
      state("A ritual begins in the temple ruins."),
    ).scene;
    expect(scene?.event).toBe("ritual");
    expect(scene?.cues.primaryCues).toEqual(["ritual"]);
    expect(
      matchArtwork(seedArtwork, {
        type: "scene",
        genre: "fantasy",
        ...scene!.cues,
      })?.id,
    ).toBe("scene-fantasy-ritual-01");
    expect(
      matchArtwork(seedArtwork, {
        type: "scene",
        genre: "fantasy",
        primaryCues: ["temple"],
      }),
    ).toBeNull();
  });

  it("explicit clear and off-place context suppress legacy event detection", () => {
    expect(
      projectEnvironmentVisualCues(place, state("A ritual begins.", null))
        .scene,
    ).toBeUndefined();
    expect(
      projectEnvironmentVisualCues(place, {
        situation: {
          text: "An ambush erupts.",
          placeId: "other",
          sceneEvent: "ambush",
        },
      }).scene,
    ).toBeUndefined();
    expect(
      projectEnvironmentVisualCues(
        place,
        state("A ritual might begin tomorrow."),
      ).scene,
    ).toBeUndefined();
  });

  it("keeps unknown explicit event and atmosphere demand separate", () => {
    const result = projectEnvironmentVisualCues(
      place,
      state("A public announcement.", "announcement", [
        "fog",
        "night",
        "eerie glow",
      ]),
    );
    expect(result.scene).toMatchObject({
      event: "announcement",
      unmappedCues: ["announcement"],
      cues: { primaryCues: [] },
    });
    expect(result.atmosphere).toMatchObject({
      rawCues: ["fog", "night", "eerie glow"],
      cues: { primaryCues: ["fog", "night"] },
    });
    expect(
      projectEnvironmentVisualCues(
        place,
        state("A strange glow.", null, ["eerie glow"]),
      ).atmosphere?.rawCues,
    ).toEqual(["eerie glow"]);
  });

  it("uses compatible atmospheric anchors, rejects contradictory weather/time and incidental daylight", () => {
    const choose = (
      primaryCues: string[],
      genre: "fantasy" | "neutral" | "horror" = "fantasy",
    ) =>
      matchArtwork(seedArtwork, { type: "atmosphere", genre, primaryCues })?.id;
    expect(choose(["fog", "night"])).toBe("atmo-neutral-night-01");
    expect(choose(["fog", "dawn"], "neutral")).toBe("atmo-neutral-fog-01");
    expect(choose(["fog", "night"], "horror")).toBe("atmo-horror-fog-01");
    expect(choose(["busy", "day"])).toBeUndefined();
  });

  it("takes explicit atmosphere clears over mixed legacy place cues", () => {
    expect(
      projectEnvironmentVisualCues(
        { ...place, cues: ["temple", "fog"] },
        state("You pray.", null, []),
      ).atmosphere,
    ).toBeUndefined();
  });
});

it.each([
  ["A ritual begins.", "ritual"],
  ["An ambush erupts.", "ambush"],
  ["You walk along the busy market.", undefined],
  ["You recall that a ritual begins tomorrow.", undefined],
  ["The herald claims an ambush erupts nearby.", undefined],
  ["A ritual begins if the moon appears.", undefined],
  ["The ritual begins tomorrow at midnight.", undefined],
  ["The ritual begins after you return.", undefined],
  ["A ritual begins in three hours.", undefined],
  ["A ritual begins when the bell rings.", undefined],
  ["The ritual begins next to the altar.", "ritual"],
  ["You watch the altar. The ritual might begin later.", undefined],
])("legacy event assertion: %s", (text, expected) => {
  expect(projectEnvironmentVisualCues(place, state(text)).scene?.event).toBe(
    expected,
  );
});

it.each([
  ["Fog rolls across the clearing.", true],
  ["They say fog rolls across the clearing.", false],
  ["Fog might settle later.", false],
  ["Rain falls if the storm reaches you.", false],
])("legacy atmosphere assertion: %s", (text, expected) => {
  expect(
    Boolean(projectEnvironmentVisualCues(place, state(text)).atmosphere),
  ).toBe(expected);
});
