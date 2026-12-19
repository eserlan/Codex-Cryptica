import { describe, expect, it } from "vitest";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import {
  adventureUserText,
  projectAdventureCoverSubjects,
} from "./generator-adventure-cover";
import { captureGenerator } from "./generator-artwork-subjects";

function stagedOutput(overrides: Partial<GeneratorOutput> = {}) {
  return {
    title: "The Drowned Lantern",
    summary: "Smugglers hide a stolen relic beneath the harbour.",
    content:
      "## Overview\nCaptain Orsa Pell runs the quays at Saltmere Docks.\n## Climax\nThe tide turns.",
    lore: "Only Pell knows the truth.",
    labels: ["adventure"],
    status: "draft",
    coverLocation: "Saltmere Docks",
    visualCues: ["fog-bound harbour quays", "moonlit ruined temple", "dusk"],
    adventureScenario: {
      locations: [{ name: "Saltmere Docks" }, { name: "Lantern Temple" }],
      npcs: [{ name: "Orsa Pell" }, { name: "Brother Ash" }],
    },
    ...overrides,
  } as unknown as GeneratorOutput;
}

const forms = (adventure: Record<string, unknown> = {}) =>
  ({ adventure: { genre: "Fantasy", seed: "", ...adventure } }) as never;

describe("adventure cover image signal (#6072)", () => {
  it.each(["adventure-generator", "adventure-idea-generator"] as const)(
    "%s projects exactly one location subject with genre and cover cues",
    (slug) => {
      const batch = captureGenerator(slug, forms(), "fantasy")!(
        stagedOutput(),
      )!;
      expect(batch.genre).toBe("Fantasy");
      expect(batch.subjects).toEqual([
        {
          type: "location",
          // "moonlit ruined temple" is dropped: "Temple" is in a location name.
          cues: ["fog-bound-harbour-quays", "dusk"],
          demographicCues: [],
        },
      ]);
    },
  );

  it("sends whole cover phrases, including words the library does not know yet", () => {
    const [subject] = projectAdventureCoverSubjects(
      stagedOutput({
        visualCues: [
          "fog-bound harbour quays",
          "crumbling stone lighthouse",
          "barnacled-hull-graveyard",
        ],
      }),
      [],
    );
    expect(subject?.cues).toEqual([
      "fog-bound-harbour-quays",
      "crumbling-stone-lighthouse",
      "barnacled-hull-graveyard",
    ]);
  });

  // Counterexample table: each row is a name that must never leave the page.
  it.each([
    ["title word", { title: "Harbour of Ghosts" }, "harbour"],
    ["cover location word", { coverLocation: "Moonlit Quays" }, "moonlit"],
    [
      "location name",
      {
        adventureScenario: {
          locations: [{ name: "Dusk Hollow" }],
          npcs: [],
        },
      },
      "dusk",
    ],
    [
      "NPC name",
      {
        visualCues: ["Ash's harbour", "ash-grey stone"],
        adventureScenario: { locations: [], npcs: [{ name: "Brother Ash" }] },
      },
      "ash",
    ],
    [
      "capitalised prose name",
      {
        visualCues: ["Pell's watchtower", "Pell harbour"],
        content: "Captain Pell watches the harbour.",
      },
      "pell",
    ],
  ] as const)("scrubs a %s from the cues", (_label, overrides, blocked) => {
    const subjects = projectAdventureCoverSubjects(
      stagedOutput(overrides as Partial<GeneratorOutput>),
      [],
    );
    const cues = subjects.flatMap((s) => s.cues);
    expect(cues).not.toContain(blocked);
    expect(cues.some((cue) => cue.includes(blocked))).toBe(false);
  });

  it("drops a whole phrase that contains a name, such as Pell's harbour", () => {
    const [subject] = projectAdventureCoverSubjects(
      stagedOutput({
        visualCues: [
          "Pell's harbour",
          "Saltmere docks",
          "crumbling stone lighthouse",
        ],
      }),
      [],
    );
    expect(subject?.cues).toEqual(["crumbling-stone-lighthouse"]);
    const text = JSON.stringify(subject);
    for (const name of ["pell", "saltmere", "drowned", "lantern", "orsa"]) {
      expect(text.toLowerCase()).not.toContain(name);
    }
  });

  it("scrubs words the user typed into the adventure seed", () => {
    const batch = captureGenerator(
      "adventure-generator",
      forms({ seed: "a heist in the harbour", campaignContext: "dusk court" }),
      "fantasy",
    )!(
      stagedOutput({
        visualCues: [
          "fog-bound harbour quays",
          "crumbling stone lighthouse",
          "dusk",
        ],
      }),
    )!;
    expect(batch.subjects[0]?.cues).toEqual(["crumbling-stone-lighthouse"]);
    expect(adventureUserText({ seed: 3, campaignContext: "x" })).toEqual(["x"]);
    expect(adventureUserText(undefined)).toEqual([]);
  });

  it("yields no subject when the output has no usable cues (one-pass and local routes)", () => {
    const capture = captureGenerator(
      "adventure-generator",
      forms(),
      "fantasy",
    )!;
    for (const visualCues of [
      undefined,
      [],
      ["", "   "],
      [42, null, { cue: "harbour" }],
      "harbour",
      ["x".repeat(61) + " harbour"],
      ["Saltmere quays"],
    ]) {
      const batch = capture(
        stagedOutput({
          visualCues: visualCues as never,
          coverLocation: undefined,
        }),
      );
      expect(batch?.subjects).toEqual([]);
    }
  });

  it("reads at most five cover phrases", () => {
    const [subject] = projectAdventureCoverSubjects(
      stagedOutput({
        visualCues: ["mist", "mist", "mist", "mist", "mist", "harbour"],
      }),
      [],
    );
    expect(subject?.cues).toEqual(["fog"]);
  });

  it("yields nothing for an output without a title or content", () => {
    const capture = captureGenerator(
      "adventure-idea-generator",
      forms(),
      "fantasy",
    )!;
    expect(capture(stagedOutput({ title: "  " }))).toBeUndefined();
    expect(capture(stagedOutput({ content: "" }))).toBeUndefined();
  });

  it("captures nothing when the form has no genre", () => {
    expect(
      captureGenerator("adventure-generator", forms({ genre: 7 }), "fantasy"),
    ).toBeUndefined();
  });
});
