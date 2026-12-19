import { describe, expect, it } from "vitest";
import { generateAdventureLocal } from "../packages/generator-engine/src/public-adventure";
import type { AdventureScenarioDocument } from "../packages/generator-engine/src/adventure/adventure-scenario-types";
import { seededRng } from "./adventure-eval";
import { measureAdventure, readClock } from "./adventure-eval-metrics";

const base = generateAdventureLocal(
  { themeId: "fantasy" },
  seededRng("base"),
).adventureScenario!;

interface Change {
  places?: string[];
  links?: Record<string, string[]>;
  clues?: { at: string | string[]; opens: string; midpoint?: boolean }[];
  climax?: string;
  objective?: string;
}

const locationsFor = (places: string[], links: Change["links"] = {}) =>
  places.map((name) => ({
    ...base.locations[0]!,
    name,
    gatedBy: undefined,
    connectsTo: links[name] ?? [],
  }));

const discoveriesFor = (clues: NonNullable<Change["clues"]>) =>
  clues.map((c, i) => ({
    ...base.discoveries[0]!,
    id: `clue-${i}`,
    foundAt: Array.isArray(c.at) ? c.at : [c.at],
    opens: c.opens,
    foreshadowsMidpoint: c.midpoint,
  }));

/** A document with a chosen structure, for checking each measure. */
function doc(change: Change): AdventureScenarioDocument {
  const {
    places = ["Gate", "Market", "Vault", "Tower"],
    links,
    clues = [],
    climax = "Tower",
    objective = "Free the captive within six hours.",
  } = change;
  const next = structuredClone(base);
  next.locations = locationsFor(places, links);
  next.discoveries = discoveriesFor(clues);
  next.climaxSetPieces = [{ ...base.climaxSetPieces[0]!, location: climax }];
  next.lockedTruth.primaryObjective = objective;
  return next;
}

describe("measureAdventure", () => {
  it("scores a sound structure", () => {
    const m = measureAdventure(
      doc({
        links: { Gate: ["Market", "Vault"], Market: ["Tower"] },
        clues: [
          { at: "Gate", opens: "Tower", midpoint: true },
          { at: "Market", opens: "Vault", midpoint: true },
        ],
      }),
      "",
    );
    expect(m).toMatchObject({
      locations: 4,
      linkDensity: 0.5,
      completeGraph: false,
      midpointEarned: true,
      climaxRoutes: 2, // Market by a link, Gate by a clue
      clockCounted: true,
      shape: "L4 E3 d1122 g0 c2",
    });
  });

  it("flags one clue place, a complete graph and an uncounted clock", () => {
    const m = measureAdventure(
      doc({
        links: {
          Gate: ["Market", "Vault", "Tower"],
          Market: ["Vault", "Tower"],
          Vault: ["Tower"],
        },
        clues: [
          { at: "Gate", opens: "Vault", midpoint: true },
          { at: "Gate", opens: "Market", midpoint: true },
        ],
        objective: "Stop the ritual before it is too late.",
      }),
      "",
    );
    expect(m).toMatchObject({
      completeGraph: true,
      linkDensity: 1,
      midpointClues: 2,
      midpointCluePlaces: 1,
      midpointEarned: false,
      hasClock: true,
      clockCounted: false,
    });
  });

  it("counts no climax route when nothing leads there", () => {
    expect(measureAdventure(doc({}), "").climaxRoutes).toBe(0);
  });

  it("counts every source of multi-place discoveries", () => {
    const m = measureAdventure(
      doc({
        clues: [
          { at: ["Gate", "Market"], opens: "Tower", midpoint: true },
          { at: "Gate", opens: "Tower", midpoint: true },
        ],
      }),
      "",
    );
    expect(m).toMatchObject({
      midpointCluePlaces: 2,
      midpointEarned: true,
      climaxRoutes: 2,
    });
  });
});

describe("prose measures", () => {
  it("counts repeats on the rendered page, ignoring headings", () => {
    const line = "The keeper hides the broken lantern.";
    const m = measureAdventure(
      doc({}),
      ["## Lantern lantern lantern", line, line, line, line, line].join("\n\n"),
    );
    expect(m.worstTermCount).toBe(5);
    expect(m.restatedPhrases).toBeGreaterThan(0);
    expect(m.words).toBe(34);
  });
});

describe("readClock", () => {
  it.each([
    "Act within six hours.",
    "You have three alarm stages.",
    "Deliver it before the solstice.",
    "Be gone by dawn.",
  ])("counts %s", (objective) => {
    expect(readClock(objective)).toEqual({
      hasClock: true,
      clockCounted: true,
    });
  });

  it.each([
    "Save one of the last days of the harvest.",
    "Recover one relic that the abbey has guarded for many days.",
  ])("does not count %s", (objective) => {
    expect(readClock(objective).clockCounted).toBe(false);
  });

  it("separates an uncounted clock from none at all", () => {
    expect(readClock("Each stage of the leak makes it worse.")).toEqual({
      hasClock: true,
      clockCounted: false,
    });
    expect(readClock("Earn the family's trust.")).toEqual({
      hasClock: false,
      clockCounted: false,
    });
  });
});
