import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import {
  SIDE_TRIP_PURPOSE,
  buildVariedSkeleton,
} from "./adventure-graph-builder";
import type { AdventureScaleId } from "./adventure-scale";
import { SKELETON_SHAPE_IDS } from "./adventure-shapes";
import { validateSkeleton } from "./adventure-skeleton";
import { locationNodes } from "./adventure-skeleton-graph";
import { sideTrips } from "./adventure-skeleton-quality";
import { skeletonScore } from "./adventure-skeleton-score";

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);

const plans = (scale: AdventureScaleId) =>
  SEEDS.map((seed) => buildVariedSkeleton(scale, seeded(seed)));

describe("buildVariedSkeleton", () => {
  for (const scale of ["one-shot", "short-arc", "campaign-arc"] as const) {
    it(`passes every check at ${scale}, for every seed`, () => {
      for (const plan of plans(scale)) {
        expect(validateSkeleton(plan, scale)).toEqual([]);
      }
    });
  }

  it("gives the same plan for the same seed", () => {
    for (const seed of [1, 7, 42]) {
      expect(buildVariedSkeleton("campaign-arc", seeded(seed))).toEqual(
        buildVariedSkeleton("campaign-arc", seeded(seed)),
      );
    }
  });

  it("varies shape, routes into the climax and side trips across seeds (#6147)", () => {
    const scores = plans("campaign-arc").map((p) => ({
      p,
      score: skeletonScore(p),
    }));
    const seen = (pick: (x: (typeof scores)[number]) => unknown) =>
      new Set(scores.map(pick));
    expect(seen((x) => x.score.routesIntoClimax)).toEqual(new Set([2, 3, 4]));
    expect(seen((x) => x.score.sideTrips)).toEqual(new Set([0, 1, 2]));
    expect(seen((x) => x.p.shape).size).toBe(SKELETON_SHAPE_IDS.length);
    const distinct = seen(
      (x) =>
        `${x.p.shape}/${locationNodes(x.p).length}/${x.score.routesIntoClimax}/${x.score.sideTrips}`,
    );
    expect(distinct.size).toBeGreaterThanOrEqual(30);
    const short = plans("short-arc").map(skeletonScore);
    expect(
      new Set(short.map((s) => s.routesIntoClimax)).size,
    ).toBeGreaterThanOrEqual(2);
    expect(new Set(short.map((s) => s.sideTrips)).size).toBe(2);
  });

  it("draws the size across the scale's range, side trips included (#6147)", () => {
    const sizes = (scale: AdventureScaleId) => {
      const count = new Map<number, number>();
      for (const p of plans(scale)) {
        const n = locationNodes(p).length;
        count.set(n, (count.get(n) ?? 0) + 1);
      }
      return count;
    };
    for (const [scale, range] of [
      ["short-arc", [3, 4, 5]],
      ["campaign-arc", [4, 5, 6]],
    ] as const) {
      const count = sizes(scale);
      expect([...count.keys()].sort()).toEqual([...range]);
      // Roughly even: no size has less than a fifth of the plans.
      for (const n of range)
        expect(count.get(n)!).toBeGreaterThan(SEEDS.length / 5);
    }
  });

  it("keeps the asked size when a side trip does not fit the shape", () => {
    for (const seed of [1, 2, 3, 4]) {
      const plan = buildVariedSkeleton("campaign-arc", seeded(seed), {
        shape: "race",
        places: 6,
        sideTrips: 2,
      });
      expect(locationNodes(plan)).toHaveLength(6);
      expect(validateSkeleton(plan, "campaign-arc")).toEqual([]);
    }
  });

  it("gives a one-shot no side trip: it has no room for one", () => {
    for (const plan of plans("one-shot")) expect(sideTrips(plan)).toEqual([]);
  });

  it("builds the asked shape, routes and side trips when the shape can take them", () => {
    const plan = buildVariedSkeleton("campaign-arc", seeded(3), {
      shape: "hub-and-spokes",
      routesIntoClimax: 3,
      sideTrips: 1,
    });
    expect(plan.shape).toBe("hub-and-spokes");
    expect(skeletonScore(plan)).toMatchObject({
      shapeFit: true,
      routesIntoClimax: 3,
    });
    expect(skeletonScore(plan).sideTrips).toBeGreaterThanOrEqual(1);
  });

  it("marks an added side trip and gives it a clue", () => {
    const plan = buildVariedSkeleton("campaign-arc", seeded(1), {
      shape: "heist",
      routesIntoClimax: 2,
      sideTrips: 2,
    });
    const added = plan.nodes.filter((n) => n.purpose === SIDE_TRIP_PURPOSE);
    expect(added.length).toBeGreaterThan(0);
    for (const n of added) {
      expect(sideTrips(plan)).toContain(n.id);
      expect(plan.clues.some((c) => c.at === n.id)).toBe(true);
    }
    expect(plan.nodes.at(-1)!.id).toBe(plan.climax.at);
  });

  it("leaves out what a shape cannot take rather than break it", () => {
    // A race needs every place on its chain, so it takes no extra route or side trip.
    for (const seed of [1, 2, 3]) {
      const plan = buildVariedSkeleton("campaign-arc", seeded(seed), {
        shape: "race",
        routesIntoClimax: 4,
        sideTrips: 2,
      });
      expect(validateSkeleton(plan, "campaign-arc")).toEqual([]);
      expect(skeletonScore(plan)).toMatchObject({
        shapeFit: true,
        routesIntoClimax: 2,
        sideTrips: 0,
      });
    }
  });

  it("adds nothing when asked for the minimum", () => {
    const plan = buildVariedSkeleton("campaign-arc", seeded(5), {
      shape: "funnel",
      routesIntoClimax: 2,
      sideTrips: 0,
    });
    expect(skeletonScore(plan)).toMatchObject({
      routesIntoClimax: 2,
      sideTrips: 0,
    });
    expect(plan.nodes.some((n) => n.purpose === SIDE_TRIP_PURPOSE)).toBe(false);
  });
});
