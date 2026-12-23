import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import { buildSkeleton } from "./adventure-shapes";
import {
  type Skeleton,
  type SkeletonProblemCode,
  validateSkeleton,
} from "./adventure-skeleton";
import {
  CLOCK_FIT,
  fitClockLength,
  balanceRoutes,
} from "./adventure-skeleton-quality";
import { shortestRouteCost } from "./adventure-skeleton-graph";
import type { AdventureScaleId } from "./adventure-scale";

const make = (
  shape: Parameters<typeof buildSkeleton>[0],
  scale: AdventureScaleId,
  locations: number,
) => buildSkeleton(shape, scale, seeded(1), { locations });

const codes = (s: Skeleton, scale: AdventureScaleId) =>
  validateSkeleton(s, scale).map((p) => p.code);

/** The validator names the fault. */
function expectFlagged(
  broken: Skeleton,
  scale: AdventureScaleId,
  code: SkeletonProblemCode,
) {
  expect(codes(broken, scale)).toContain(code);
}

describe("clock-fit", () => {
  const siege = () => make("siege", "short-arc", 4);

  it("passes when the shortest route takes about half the clock", () => {
    const s = siege();
    const share = shortestRouteCost(s)! / s.clock.length;
    expect(share).toBeGreaterThanOrEqual(CLOCK_FIT.min);
    expect(share).toBeLessThanOrEqual(CLOCK_FIT.max);
    expect(codes(s, "short-arc")).not.toContain("clock-fit");
  });

  it("fails when the clock is so long there is no pressure", () => {
    const s = siege();
    s.clock.length = shortestRouteCost(s)! * 5;
    expect(codes(s, "short-arc")).toContain("clock-fit");
  });

  it("fails when the clock leaves no slack", () => {
    const s = siege();
    s.clock.length = shortestRouteCost(s)!;
    const problem = validateSkeleton(s, "short-arc").find(
      (p) => p.code === "clock-fit",
    );
    expect(problem?.message).toContain("100%");
  });

  it("measures the shortest route with two-way links in both directions", () => {
    const s = make("loop", "short-arc", 4);
    expect(shortestRouteCost(s)).toBe(
      Math.min(
        s.links.find((l) => l.from === "n1" && l.to === "n4")!.cost!,
        s.links
          .filter((l) => l.to !== "n4" && l.from !== "n4")
          .reduce((sum, l) => sum + l.cost!, 0),
      ),
    );
  });

  it("fits any route cost inside the band", () => {
    for (let route = 1; route <= 200; route++) {
      const share = route / fitClockLength(route);
      expect(share).toBeGreaterThanOrEqual(CLOCK_FIT.min);
      expect(share).toBeLessThanOrEqual(CLOCK_FIT.max);
    }
  });
});

describe("long-way", () => {
  const withLongCost = (s: Skeleton, cost: number): Skeleton => ({
    ...s,
    links: s.links.map((l) => (l.long ? { ...l, cost } : l)),
  });

  it("flags a way round a lock that is as quick as the locked way", () => {
    const heist = make("heist", "one-shot", 3);
    expect(codes(heist, "one-shot")).toEqual([]);
    const front = heist.links
      .filter((l) => !l.long)
      .reduce((sum, l) => sum + l.cost!, 0);
    expectFlagged(withLongCost(heist, front), "one-shot", "long-way");
    expect(codes(withLongCost(heist, front + 1), "one-shot")).toEqual([]);
  });

  it("lengthens a quick way round and shortens one that misses the clock", () => {
    const heist = make("heist", "one-shot", 3);
    for (const cost of [1, 500]) {
      const fitted = balanceRoutes(withLongCost(heist, cost));
      expect(codes(fitted, "one-shot")).toEqual([]);
      expect(fitted.links.find((l) => l.long)!.cost).toBeLessThanOrEqual(
        fitted.clock.length,
      );
    }
  });

  it("leaves a plan with no long way alone", () => {
    const web = make("clue-web", "short-arc", 5);
    expect(balanceRoutes(web)).toBe(web);
  });
});

describe("act-order", () => {
  const race = () => make("race", "short-arc", 4);

  it("passes when acts never go down along a one-way link", () => {
    expect(codes(race(), "short-arc")).not.toContain("act-order");
  });

  it("fails when a one-way link goes back an act", () => {
    const s = race();
    s.nodes[1]!.act = 3;
    s.nodes[2]!.act = 2;
    const problem = validateSkeleton(s, "short-arc").find(
      (p) => p.code === "act-order",
    );
    expect(problem?.message).toContain("n2 to n3");
  });

  it("ignores two-way links", () => {
    const s = make("loop", "short-arc", 4);
    s.nodes[1]!.act = 3;
    s.nodes[2]!.act = 1;
    expect(codes(s, "short-arc")).not.toContain("act-order");
  });

  it("flags a one-way link back towards the entry", () => {
    const s = race();
    s.links.push({ from: "n3", to: "n2", cost: 1 });
    s.nodes[1]!.act = 2;
    s.nodes[2]!.act = 1;
    expect(codes(s, "short-arc")).toContain("act-order");
    expectFlagged(s, "short-arc", "act-order");
  });
});

describe("dead-end", () => {
  const siege = () => make("siege", "campaign-arc", 5);

  it("passes when every place leads on to the climax", () => {
    expect(codes(siege(), "campaign-arc")).not.toContain("dead-end");
  });

  it("allows a reward dead end that holds a clue", () => {
    const s = siege();
    s.links = s.links.filter((l) => !(l.from === "n3" && l.to === "n5"));
    expect(s.clues.some((c) => c.at === "n3")).toBe(true);
    expect(codes(s, "campaign-arc")).not.toContain("dead-end");
  });

  it("fails for a place with no way on and no clue", () => {
    const s = siege();
    s.links = s.links.filter((l) => !(l.from === "n3" && l.to === "n5"));
    s.clues.filter((c) => c.at === "n3").forEach((c) => (c.at = "n2"));
    const problem = validateSkeleton(s, "campaign-arc").find(
      (p) => p.code === "dead-end",
    );
    expect(problem?.message).toContain("n3 leads nowhere");
  });

  it("does not call a place a dead end when a two-way link leads back", () => {
    const s = make("hub-and-spokes", "campaign-arc", 5);
    s.clues.filter((c) => c.at === "n3").forEach((c) => (c.at = "n2"));
    expect(codes(s, "campaign-arc")).not.toContain("dead-end");
  });

  it("fails for a place nothing leads to, even with a clue", () => {
    const s = siege();
    s.links = s.links.filter((l) => !(l.from === "n1" && l.to === "n3"));
    const problem = validateSkeleton(s, "campaign-arc").find(
      (p) => p.code === "dead-end",
    );
    expect(problem?.message).toContain("cannot be reached");
  });

  it("is flagged", () => {
    const s = siege();
    s.links = s.links.filter((l) => !(l.from === "n3" && l.to === "n5"));
    s.clues.filter((c) => c.at === "n3").forEach((c) => (c.at = "n2"));
    expectFlagged(s, "campaign-arc", "dead-end");
  });
});

describe("no-choice", () => {
  const siege = () => make("siege", "short-arc", 4);

  it("passes when a place offers ways that differ", () => {
    expect(codes(siege(), "short-arc")).not.toContain("no-choice");
  });

  it("fails when every way on is the same cost, unlocked and clueless", () => {
    const s = siege();
    for (const l of s.links) l.cost = 2;
    s.clues.forEach((c) => (c.at = "n1"));
    expect(codes(s, "short-arc")).toContain("no-choice");
  });

  it("passes when equal ways differ only in their clues", () => {
    const s = siege();
    for (const l of s.links) l.cost = 2;
    expect(codes(s, "short-arc")).not.toContain("no-choice");
  });

  it("fails for a single line of places", () => {
    const s = make("race", "short-arc", 4);
    s.links = s.links.filter((l) => l.from !== "n1" || l.to !== "n4");
    expect(codes(s, "short-arc")).toContain("no-choice");
  });

  it("is flagged", () => {
    const s = siege();
    for (const l of s.links) l.cost = 2;
    s.clues.forEach((c) => (c.at = "n1"));
    expectFlagged(s, "short-arc", "no-choice");
  });
});

describe("objective-clues", () => {
  const siege = () => make("siege", "short-arc", 4);

  /** k1's clues at n2 and the climax: two places, but only one reachable first. */
  const strandedOne = () => {
    const s = siege();
    const k1 = s.clues.filter((c) => c.supports === "k1");
    k1[0]!.at = "n2";
    k1[1]!.at = "n4";
    return s;
  };

  it("passes when each conclusion's clues can be found before the climax", () => {
    expect(codes(siege(), "short-arc")).not.toContain("objective-clues");
  });

  it("fails when a clue is only at the climax", () => {
    const s = strandedOne();
    expect(codes(s, "short-arc")).toContain("objective-clues");
    const problem = validateSkeleton(s, "short-arc").find(
      (p) => p.code === "objective-clues",
    )!;
    expect(problem.message).toContain("conclusion k1");
    expect(problem.message).toContain(s.climax.objectiveNeeds);
  });
});

describe("role-position", () => {
  it("passes for built skeletons of every shape", () => {
    for (const shape of [
      "hub-and-spokes",
      "heist",
      "clue-web",
      "siege",
    ] as const) {
      expect(codes(make(shape, "short-arc", 4), "short-arc")).not.toContain(
        "role-position",
      );
    }
  });

  it("fails when a one-way link leads into the entry", () => {
    const s = make("race", "short-arc", 4);
    s.links.push({ from: "n3", to: "n1", cost: 1 });
    const problem = validateSkeleton(s, "short-arc").find(
      (p) => p.code === "role-position",
    );
    expect(problem?.message).toContain("leading into it");
  });

  it("allows a two-way link into the entry", () => {
    const s = make("heist", "short-arc", 4);
    s.links.push({ from: "n1", to: "n3", cost: 1, twoWay: true });
    expect(codes(s, "short-arc")).not.toContain("role-position");
  });

  it("fails when a one-way link leads out of the objective", () => {
    const s = make("race", "short-arc", 4);
    s.links.push({ from: "n4", to: "n2", cost: 1 });
    const problem = validateSkeleton(s, "short-arc").find(
      (p) => p.code === "role-position",
    );
    expect(problem?.message).toContain("leading out of it");
  });

  it("fails when the hub is not the best-connected place", () => {
    const s = make("hub-and-spokes", "campaign-arc", 5);
    s.nodes.find((n) => n.role === "hub")!.role = "waypoint";
    s.nodes[2]!.role = "hub";
    s.nodes[3]!.role = "waypoint";
    const problem = validateSkeleton(s, "campaign-arc").find(
      (p) => p.code === "role-position",
    );
    expect(problem?.message).toContain("the hub n3");
  });

  it("fails when the gate is not next to a lock", () => {
    const s = make("heist", "short-arc", 4);
    for (const l of s.links) delete l.gatedBy;
    const problem = validateSkeleton(s, "short-arc").find(
      (p) => p.code === "role-position",
    );
    expect(problem?.message).toContain("the gate n2");
  });

  it("is flagged", () => {
    const s = make("race", "short-arc", 4);
    s.links.push({ from: "n3", to: "n1", cost: 1 });
    expectFlagged(s, "short-arc", "role-position");
  });
});

describe("shape-mismatch", () => {
  it("flags links that make two shapes at once", () => {
    // Three places in a one-way triangle make both a race and a siege.
    const s = { ...make("race", "one-shot", 3), shape: "loop" as const };
    expectFlagged(s, "one-shot", "shape-mismatch");
  });

  it("flags links that make no shape", () => {
    const s = make("loop", "short-arc", 4);
    // A two-way line with a locked front door: no shape has that.
    s.links = s.links.filter((l) => !(l.from === "n1" && l.to === "n4"));
    s.links[0]!.gatedBy = s.clues[0]!.id;
    expectFlagged(s, "short-arc", "shape-mismatch");
  });
});
