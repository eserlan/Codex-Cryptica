import { describe, expect, it } from "vitest";
import {
  MAX_VISUAL_CUES,
  normalizeArtworkCue,
  normalizeKnownArtworkCue,
} from "../src/cues";
import { projectEnvironmentVisualCues } from "../src/environment-visual-cues";
import {
  currentVisualContextCues,
  partitionVisualCues,
} from "../src/visual-cues";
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

  it("normalizes multi-word structured cues to kebab-case while keeping normalizeKnownArtworkCue strict", () => {
    expect(normalizeArtworkCue("stone bridge")).toBe("stone-bridge");
    expect(normalizeArtworkCue("  Stone   Bridge  ")).toBe("stone-bridge");
    expect(normalizeArtworkCue("Tavern Keeper")).toBe("innkeeper");
    expect(normalizeArtworkCue("stone bridge!")).toBeUndefined();
    expect(normalizeArtworkCue("")).toBeUndefined();
    expect(normalizeArtworkCue("table card")).toBeUndefined();
    expect(normalizeArtworkCue("a".repeat(65))).toBeUndefined();
    expect(normalizeKnownArtworkCue("stone bridge")).toBeUndefined();
    expect(normalizeKnownArtworkCue("Tavern Keeper")).toBe("innkeeper");
  });

  it("merges non-empty situation.cues with location.cues while preserving explicit empty clear and undefined fallback", () => {
    const merged = projectEnvironmentVisualCues(place, {
      location: {
        text: "By the stone bridge",
        placeId: "p1",
        cues: ["dusk", "mist"],
      },
      situation: {
        text: "Mist thickens",
        placeId: "p1",
        cues: ["mist", "storm"],
      },
    });
    expect(merged.atmosphere).toMatchObject({
      rawCues: ["mist", "storm", "dusk"],
      cues: {
        primaryCues: ["fog", "storm", "dusk"],
        timeCues: ["fog", "storm", "dusk"],
      },
    });

    const cleared = projectEnvironmentVisualCues(place, {
      location: { text: "By the stone bridge", placeId: "p1", cues: ["dusk"] },
      situation: { text: "Skies clear", placeId: "p1", cues: [] },
    });
    expect(cleared.atmosphere).toBeUndefined();

    const fallback = projectEnvironmentVisualCues(place, {
      location: { text: "By the stone bridge", placeId: "p1", cues: ["dusk"] },
      situation: { text: "You wait", placeId: "p1" },
    });
    expect(fallback.atmosphere?.rawCues).toEqual(["dusk"]);

    const capped = projectEnvironmentVisualCues(place, {
      location: {
        text: "Stormy bridge",
        placeId: "p1",
        cues: Array.from({ length: 12 }, (_, i) => `loc-mood-${i}`),
      },
      situation: {
        text: "More weather",
        placeId: "p1",
        cues: Array.from({ length: 12 }, (_, i) => `sit-mood-${i}`),
      },
    });
    expect(capped.atmosphere?.rawCues).toHaveLength(MAX_VISUAL_CUES);

    const partitioned = partitionVisualCues("location", [
      "stone bridge",
      "interior",
      "exterior",
    ]);
    expect(partitioned.primaryCues).toEqual(["stone-bridge"]);
    expect(partitioned.settingCues).toEqual(["interior", "exterior"]);
  });

  it("merges active situation and location cues in currentVisualContextCues while preserving clears", () => {
    expect(
      currentVisualContextCues("p1", {
        location: { placeId: "p1", cues: ["night", "stone bridge"] },
        situation: { placeId: "p1", cues: ["mist", "stone-bridge"] },
      }),
    ).toEqual(["mist", "stone-bridge", "night"]);

    expect(
      currentVisualContextCues("p1", {
        location: { placeId: "p1", cues: ["night"] },
        situation: { placeId: "p1", cues: [] },
      }),
    ).toEqual([]);

    expect(
      currentVisualContextCues("p1", {
        location: { placeId: "p1", cues: ["dusk"] },
        situation: { placeId: "other", cues: ["storm"] },
      }),
    ).toEqual(["dusk"]);

    const capped = currentVisualContextCues("p1", {
      location: {
        placeId: "p1",
        cues: Array.from({ length: 10 }, (_, i) => `loc-${i}`),
      },
      situation: {
        placeId: "p1",
        cues: Array.from({ length: 12 }, (_, i) => `sit-${i}`),
      },
    });
    expect(capped).toHaveLength(MAX_VISUAL_CUES);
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
