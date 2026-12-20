import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import { SKELETON_SHAPE_IDS, buildSkeleton } from "./adventure-shapes";
import type { Skeleton } from "./adventure-skeleton";
import { skeletonScore } from "./adventure-skeleton-score";

/** Entry n1, a side trip n3 holding a clue, and two ways into the objective n4. */
const SIDE_TRIP: Skeleton = {
  shape: "siege",
  nodes: [
    { id: "n1", kind: "location", role: "entry", purpose: "a", act: 1 },
    { id: "n2", kind: "location", role: "approach", purpose: "b", act: 2 },
    { id: "n3", kind: "location", role: "waypoint", purpose: "c", act: 2 },
    { id: "n4", kind: "location", role: "objective", purpose: "d", act: 3 },
  ],
  links: [
    { from: "n1", to: "n2", cost: 2 },
    { from: "n2", to: "n4", cost: 2 },
    { from: "n1", to: "n4", cost: 5 },
    { from: "n1", to: "n3", cost: 1 },
  ],
  clock: { unit: "days", length: 10 },
  conclusions: [{ id: "k1", statement: "x" }],
  clues: [
    { id: "c1", at: "n3", supports: "k1", foreshadowsMidpoint: true },
    { id: "c2", at: "n2", supports: "k1", foreshadowsMidpoint: true },
  ],
  midpoint: { trigger: { kind: "clue", ref: "c1" } },
  climax: { at: "n4", objectiveNeeds: "y" },
};

describe("skeletonScore", () => {
  it("measures choices, slack, side trips and routes", () => {
    expect(skeletonScore(SIDE_TRIP)).toEqual({
      shapeFit: true,
      choicePoints: 1,
      clockSlack: 0.6,
      rewardDeadEnds: 1,
      routesIntoClimax: 2,
    });
  });

  it("gives every built shape a fit, a choice and slack inside the clock band", () => {
    for (const shape of SKELETON_SHAPE_IDS) {
      for (const seed of [1, 2, 3]) {
        const score = skeletonScore(
          buildSkeleton(shape, "short-arc", seeded(seed), { locations: 4 }),
        );
        expect(score.shapeFit).toBe(true);
        expect(score.choicePoints).toBeGreaterThanOrEqual(1);
        expect(score.clockSlack).toBeGreaterThanOrEqual(0.2);
        expect(score.clockSlack).toBeLessThanOrEqual(0.7);
        expect(score.routesIntoClimax).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("reports a shape whose links do not fit", () => {
    expect(skeletonScore({ ...SIDE_TRIP, shape: "loop" }).shapeFit).toBe(false);
  });

  it("has no slack and no routes when the climax cannot be reached", () => {
    const cut = {
      ...SIDE_TRIP,
      links: SIDE_TRIP.links.filter((l) => l.to !== "n4"),
    };
    const score = skeletonScore(cut);
    expect(score.clockSlack).toBeNull();
    expect(score.routesIntoClimax).toBe(0);
  });
});
