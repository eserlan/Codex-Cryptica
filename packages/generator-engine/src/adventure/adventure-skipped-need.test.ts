import { describe, expect, it } from "vitest";
import type { Skeleton } from "./adventure-skeleton";
import {
  skippedNeedHint,
  skippedNeedLine,
  skippedNeedProblems,
} from "./adventure-skipped-need";

const place = (id: string, role: string, act = 2) => ({
  id,
  kind: "location",
  role,
  purpose: id,
  act,
});

/** The inn leads straight to the ring, or the long way through the cut and the camp. */
const skeleton = (extra: Partial<Skeleton> = {}): Skeleton =>
  ({
    nodes: [
      place("n1", "entry", 1),
      place("n2", "waypoint"),
      place("n3", "approach"),
      place("n4", "objective", 3),
    ],
    links: [
      { from: "n1", to: "n4", cost: 1.5 },
      { from: "n1", to: "n2", cost: 0.5 },
      { from: "n2", to: "n3", cost: 0.5 },
      { from: "n3", to: "n4", cost: 1 },
    ],
    clock: { unit: "stages", length: 3 },
    conclusions: [],
    clues: [],
    midpoint: { trigger: { kind: "conclusion", ref: "k1" } },
    climax: { at: "n4", objectiveNeeds: "the measure" },
    ...extra,
  }) as unknown as Skeleton;

const NAMES = new Map([
  ["n1", "Crossroads Inn"],
  ["n2", "Thawcut"],
  ["n3", "Lower Stone Camp"],
  ["n4", "Thawline Ring"],
]);

const NEEDS_IT =
  "The party needs the full return measure Nima Ordel teaches at Thawcut, and must persuade both fiddlers to perform it together here.";
const NEEDS_MEASURE =
  "The party needs the full return measure Nima Ordel teaches.";

const draft = (skip: string, situation: string, trigger = "At Thawcut,") => ({
  escalationBeats: [
    { trigger: `${trigger} the strings hum.`, consequence: `It hums. ${skip}` },
  ],
  climaxSetPieces: [{ location: "Thawline Ring", situation }],
});

const check = (skip: string, situation = NEEDS_MEASURE, s = skeleton()) =>
  skippedNeedProblems(draft(skip, situation), s, NAMES);

describe("an ending that survives a skipped place (#6375)", () => {
  it("flags what the shared adventure lost on the direct road", () => {
    for (const skip of [
      "If they never go to Thawcut, they can still reach Thawline Ring directly, but miss Nima Ordel’s teaching of the full return measure.",
      "If they never go to Thawcut, they can still reach Thawline Ring by the direct route, but they lack the full pattern Nima teaches.",
      "If they never go there, they cannot complete the rite.",
      "If they never go there, they cannot complete the rite or win the crowd.",
      "If they never go to Thawcut, they do not learn the method, and the rite cannot be completed.",
    ]) {
      expect(check(skip)).toEqual([
        expect.stringContaining('only at "Thawcut", which they can go around'),
      ]);
    }
  });

  it("flags a final scene that names the place as the only source", () => {
    const skip = "If they never go to Thawcut, the banks slump.";
    expect(check(skip, NEEDS_IT)).toHaveLength(1);
  });

  it("accepts a loss the ending does not hang on, or another way to it", () => {
    for (const skip of [
      "If they never go to Thawcut, they miss Nima's warning about the slope.",
      "If they never go to Thawcut, they miss Nima's teaching of the return measure, but the carvings at Thawline Ring give it at a cost.",
      "If they never go to Thawcut, they cannot perform the measure cleanly; instead they sing it, and someone's hands go numb.",
    ]) {
      expect(check(skip)).toEqual([]);
    }
    expect(
      check(
        "If they never go to Thawcut, the banks slump.",
        "The party needs the measure, taught at Thawcut or cut into the stones here.",
      ),
    ).toEqual([]);
    expect(skippedNeedProblems({}, skeleton(), NAMES)).toEqual([]);
  });

  it("leaves alone the place where the target is taken, and places on the only road", () => {
    const skip =
      "If they never go to Thawcut, they cannot take the crown and cannot complete the objective.";
    expect(check(skip, NEEDS_IT, skeleton({ findAt: "n2" }))).toEqual([]);
    const oneRoad = skeleton({ links: skeleton().links.slice(1) });
    expect(check(skip, NEEDS_IT, oneRoad)).toEqual([]);
  });

  it("tells stage 3 and the final check, and says nothing when all is well", () => {
    const line = skippedNeedLine(skeleton({ findAt: "n2" }), NAMES);
    expect(line).toContain('never go to "Lower Stone Camp".');
    expect(line).not.toContain("Thawcut");
    const oneRoad = skeleton({ links: skeleton().links.slice(1) });
    expect(skippedNeedLine(oneRoad, NAMES)).toBe("");

    const lost = draft("If they never go there, the rite is lost.", NEEDS_IT);
    expect(skippedNeedHint(lost, skeleton(), NAMES)).toContain(
      "resolution failure",
    );
    const fine = draft("If they never go there, the banks slump.", "It ends.");
    expect(skippedNeedHint(fine, skeleton(), NAMES)).toBe("");
  });
});
