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
    { id: "n5", kind: "location", role: "approach", purpose: "e", act: 2 },
    { id: "n6", kind: "location", role: "waypoint", purpose: "f", act: 2 },
  ],
  links: [
    { from: "n1", to: "n2", cost: 2 },
    { from: "n2", to: "n4", cost: 2 },
    { from: "n1", to: "n4", cost: 5 },
    { from: "n1", to: "n3", cost: 1 },
    { from: "n3", to: "n4", cost: 2 },
    { from: "n1", to: "n5", cost: 1 },
    { from: "n5", to: "n4", cost: 2 },
    { from: "n1", to: "n6", cost: 1 },
  ],
  clock: { unit: "days", length: 10 },
  conclusions: [{ id: "k1", statement: "x" }],
  clues: [
    { id: "c1", at: "n6", supports: "k1", foreshadowsMidpoint: true },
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
      clockSlack: 0.7,
      sideTrips: 1,
      routesIntoClimax: 4,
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

  it("counts a two-way side trip the party can walk back from (#6147)", () => {
    const spur: Skeleton = {
      ...SIDE_TRIP,
      links: SIDE_TRIP.links.map((l) =>
        l.to === "n3" ? { ...l, twoWay: true } : l,
      ),
    };
    expect(skeletonScore(spur).sideTrips).toBe(1);
  });

  it("does not count a place that lies on a route to the climax", () => {
    const onRoute: Skeleton = {
      ...SIDE_TRIP,
      links: [...SIDE_TRIP.links, { from: "n6", to: "n4", cost: 2 }],
    };
    expect(skeletonScore(onRoute).sideTrips).toBe(0);
    expect(skeletonScore(onRoute).routesIntoClimax).toBe(4);
  });

  it("varies routes and side trips by shape and size (#6147)", () => {
    const score = (
      shape: (typeof SKELETON_SHAPE_IDS)[number],
      locations: number,
    ) =>
      skeletonScore(
        buildSkeleton(
          shape,
          locations === 4 ? "short-arc" : "campaign-arc",
          seeded(1),
          { locations },
        ),
      );
    expect(score("siege", 4).routesIntoClimax).toBe(3);
    expect(score("siege", 5).routesIntoClimax).toBe(4);
    expect(score("clue-web", 4).routesIntoClimax).toBe(2);
    expect(score("clue-web", 5).routesIntoClimax).toBe(3);
    expect(score("heist", 4).sideTrips).toBe(0);
    expect(score("heist", 5).sideTrips).toBe(1);
    expect(score("hub-and-spokes", 6).sideTrips).toBe(2);
    expect(score("race", 6)).toMatchObject({
      routesIntoClimax: 2,
      sideTrips: 0,
    });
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
