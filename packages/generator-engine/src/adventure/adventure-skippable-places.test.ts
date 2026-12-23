import { describe, expect, it } from "vitest";
import type { Skeleton } from "./adventure-skeleton";
import {
  skippablePlaces,
  skippablePlacesLine,
  skippedBeatProblems,
} from "./adventure-skippable-places";

const place = (id: string, role: string, act = 2) => ({
  id,
  kind: "location",
  role,
  purpose: id,
  act,
});

/** n1 leads to the climax n4 directly, or the long way through n2 and n3. */
const skeleton = (extra: Partial<Skeleton> = {}): Skeleton =>
  ({
    shape: "hub-and-spokes",
    nodes: [
      place("n1", "entry", 1),
      place("n2", "waypoint"),
      place("n3", "approach"),
      place("n4", "objective", 3),
    ],
    links: [
      { from: "n1", to: "n4", cost: 2 },
      { from: "n1", to: "n2", cost: 1 },
      { from: "n2", to: "n3", cost: 1 },
      { from: "n3", to: "n4", cost: 1 },
    ],
    clock: { unit: "stages", length: 3 },
    conclusions: [{ id: "k1", statement: "Who sold the route" }],
    clues: [{ id: "c1", at: "n2", supports: "k1", foreshadowsMidpoint: true }],
    midpoint: { trigger: { kind: "conclusion", ref: "k1" } },
    climax: { at: "n4", objectiveNeeds: "the seed" },
    ...extra,
  }) as unknown as Skeleton;

const NAMES = new Map([
  ["n1", "Serein District"],
  ["n2", "Null Annex"],
  ["n3", "Pendulum Terminus"],
  ["n4", "Glasswake Plaza"],
]);

const beats = (trigger: string, consequence: string) => ({
  escalationBeats: [{ phase: "Act III", trigger, consequence }],
});

describe("places the party can go around (#6247)", () => {
  it("lists the places a route to the climax leaves out, never the entry or climax", () => {
    expect(skippablePlaces(skeleton())).toEqual(["n2", "n3"]);
  });

  it("does not list a place on the only road, or one that holds the only key", () => {
    const [direct, ...long] = skeleton().links;
    expect(skippablePlaces(skeleton({ links: long }))).toEqual([]);
    expect(
      skippablePlaces(
        skeleton({ links: [{ ...direct!, gatedBy: "c1" }, ...long] }),
      ),
    ).toEqual(["n3"]);
  });

  it("names them for stage 3, and says nothing when there are none", () => {
    const line = skippablePlacesLine(skeleton(), NAMES);
    expect(line).toContain('"Null Annex", "Pendulum Terminus"');
    expect(line).not.toContain("Glasswake Plaza");
    const linear = skeleton({ links: skeleton().links.slice(1) });
    expect(skippablePlacesLine(linear, NAMES)).toBe("");
  });

  it("flags a beat at one of them that has no word on a skip", () => {
    const d = beats(
      "At Pendulum Terminus, the rival crew storms the platform.",
      "They demand terms before releasing the track.",
    );
    expect(skippedBeatProblems(d, skeleton(), NAMES)).toEqual([
      expect.stringContaining(
        'escalationBeats[0] is set at "Pendulum Terminus"',
      ),
    ]);
  });

  it("accepts a beat that covers the skip, or is set where everyone goes", () => {
    const covered = beats(
      "At Pendulum Terminus, the rival crew storms the platform.",
      "They demand terms. If they never go there, the crew sells the track to the company.",
    );
    const onTheRoad = beats(
      "At Glasswake Plaza, the recovery teams advance.",
      "The relay spine arcs.",
    );
    expect(skippedBeatProblems(covered, skeleton(), NAMES)).toEqual([]);
    expect(skippedBeatProblems(onTheRoad, skeleton(), NAMES)).toEqual([]);
    // A climax beat may name a side place as a way in.
    const wayIn = beats(
      "The party enters Glasswake Plaza by the route from Pendulum Terminus.",
      "The relay spine arcs.",
    );
    expect(skippedBeatProblems(wayIn, skeleton(), NAMES)).toEqual([]);
    expect(skippedBeatProblems({}, skeleton(), NAMES)).toEqual([]);
  });
});
