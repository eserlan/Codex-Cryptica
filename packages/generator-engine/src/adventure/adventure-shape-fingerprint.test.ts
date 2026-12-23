import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import {
  type LockPosition,
  type ShapeFingerprint,
  SHAPE_RULES,
  matchesShape,
  matchingShapes,
  shapeFingerprint,
} from "./adventure-shape-fingerprint";
import { buildRandomSkeleton, buildSkeleton } from "./adventure-shapes";
import {
  type Skeleton,
  type SkeletonShapeId,
  SKELETON_SHAPE_IDS,
  SkeletonSchema,
  independentRoutesIntoClimax,
  skeletonAdjacency,
  validateSkeleton,
} from "./adventure-skeleton";
import { reachableFrom } from "./adventure-skeleton-graph";
import type { AdventureScaleId } from "./adventure-scale";

/** Every size a shape can be built at, with a scale that allows it. */
const SIZES: readonly [AdventureScaleId, number][] = [
  ["one-shot", 3],
  ["short-arc", 3],
  ["short-arc", 4],
  ["campaign-arc", 4],
  ["campaign-arc", 5],
  ["campaign-arc", 6],
];
const SCALE_FOR: Record<number, AdventureScaleId> = {
  3: "one-shot",
  4: "short-arc",
  5: "campaign-arc",
  6: "campaign-arc",
};

type Row = [
  shape: SkeletonShapeId,
  places: number,
  cycles: number,
  maxDegree: number,
  maxTwoWayDegree: number,
  lanes: number,
  lock: LockPosition,
  locks: number,
  twoWayShare: number,
  longestChain: number,
];

/**
 * Golden fingerprints. A fingerprint depends only on the shape and the number
 * of places, never on the seed or the scale, so this table is the review
 * surface for any change to a topology.
 */
const GOLDEN: Row[] = [
  // Three places: a triangle for every shape.
  ["clue-web", 3, 0, 2, 2, 2, "none", 0, 67, 1],
  ["hub-and-spokes", 3, 0, 2, 1, 2, "last-door", 1, 33, 1],
  ["funnel", 3, 0, 2, 0, 2, "last-door", 1, 0, 2],
  ["loop", 3, 1, 2, 2, 2, "none", 0, 100, 0],
  ["race", 3, 0, 2, 0, 2, "none", 0, 0, 2],
  ["siege", 3, 0, 2, 0, 2, "none", 0, 0, 2],
  ["heist", 3, 0, 2, 1, 2, "front-door", 1, 33, 2],
  ["layered-descent", 3, 0, 2, 0, 2, "last-door", 1, 0, 2],
  // Four places.
  ["clue-web", 4, 0, 3, 1, 2, "none", 0, 20, 2],
  ["hub-and-spokes", 4, 0, 3, 2, 2, "last-door", 1, 40, 2],
  ["funnel", 4, 0, 2, 0, 2, "last-door", 1, 0, 2],
  ["loop", 4, 1, 2, 2, 2, "none", 0, 100, 0],
  ["race", 4, 0, 2, 0, 2, "none", 0, 0, 3],
  ["siege", 4, 0, 3, 0, 3, "none", 0, 0, 2],
  ["heist", 4, 0, 3, 1, 2, "front-door", 1, 20, 2],
  ["layered-descent", 4, 0, 3, 0, 2, "near-climax", 1, 0, 3],
  // Five places.
  ["clue-web", 5, 1, 4, 2, 3, "none", 0, 33, 2],
  ["hub-and-spokes", 5, 0, 4, 3, 2, "last-door", 1, 50, 2],
  ["funnel", 5, 0, 3, 0, 2, "last-door", 1, 0, 3],
  ["loop", 5, 1, 2, 2, 2, "none", 0, 100, 0],
  ["race", 5, 0, 2, 0, 2, "none", 0, 0, 4],
  ["siege", 5, 0, 4, 0, 4, "none", 0, 0, 2],
  ["heist", 5, 0, 3, 1, 2, "front-door", 1, 33, 2],
  ["layered-descent", 5, 0, 4, 0, 2, "near-climax", 1, 0, 4],
  // Six places.
  ["clue-web", 6, 3, 5, 3, 3, "none", 0, 50, 2],
  ["hub-and-spokes", 6, 0, 5, 4, 2, "last-door", 1, 57, 2],
  ["funnel", 6, 0, 3, 0, 2, "last-door", 1, 0, 4],
  ["loop", 6, 1, 2, 2, 2, "none", 0, 100, 0],
  ["race", 6, 0, 2, 0, 2, "none", 0, 0, 5],
  ["siege", 6, 0, 5, 0, 4, "none", 0, 0, 2],
  ["heist", 6, 0, 3, 1, 2, "front-door", 1, 29, 3],
  ["layered-descent", 6, 0, 4, 0, 2, "near-climax", 1, 0, 5],
];

const fingerprintOf = ([
  shape,
  ,
  cycles,
  maxDegree,
  maxTwoWayDegree,
  lanes,
  lock,
  locks,
  twoWayShare,
  longestChain,
]: Row): ShapeFingerprint => ({
  cycles,
  twoWayRing: shape === "loop",
  maxDegree,
  maxTwoWayDegree,
  lanes,
  lock,
  locks,
  twoWayShare,
  longestChain,
});

const build = (shape: SkeletonShapeId, places: number, seed: number) =>
  buildSkeleton(shape, SCALE_FOR[places]!, seeded(seed), {
    locations: places,
  });

/** At three places the links are a triangle: these pairs cannot be told apart by links. */
const TRIANGLE_TWINS = [
  ["race", "siege"],
  ["funnel", "layered-descent"],
];

describe("golden fingerprints", () => {
  it("lists every shape at every size", () => {
    expect(GOLDEN).toHaveLength(SKELETON_SHAPE_IDS.length * 4);
  });

  for (const row of GOLDEN) {
    const [shape, places] = row;
    it(`${shape} with ${places} places keeps its fingerprint for any seed`, () => {
      for (const seed of [1, 2, 3, 7, 42, 99]) {
        expect(shapeFingerprint(build(shape, places, seed))).toEqual(
          fingerprintOf(row),
        );
      }
    });
  }
});

describe("shape topologies", () => {
  for (const [scale, places] of SIZES) {
    describe(`${scale} with ${places} places`, () => {
      it("tells every pair of shapes apart", () => {
        const twins: string[][] = [];
        const prints = SKELETON_SHAPE_IDS.map((id) => ({
          id,
          print: JSON.stringify(
            shapeFingerprint(
              buildSkeleton(id, scale, seeded(5), { locations: places }),
            ),
          ),
        }));
        for (let i = 0; i < prints.length; i++) {
          for (let j = i + 1; j < prints.length; j++) {
            if (prints[i]!.print === prints[j]!.print) {
              twins.push([prints[i]!.id, prints[j]!.id].sort());
            }
          }
        }
        const expected =
          places === 3 ? TRIANGLE_TWINS.map((p) => [...p].sort()) : [];
        expect(twins.sort()).toEqual(expected.sort());
      });

      it("matches each skeleton to its own shape, and to another only as a triangle twin", () => {
        for (const id of SKELETON_SHAPE_IDS) {
          const s = buildSkeleton(id, scale, seeded(5), { locations: places });
          const matches = matchingShapes(shapeFingerprint(s), places);
          expect(matches).toContain(id);
          const allowed = TRIANGLE_TWINS.filter((p) => p.includes(id)).flat();
          for (const other of matches) {
            expect(
              other === id || (places === 3 && allowed.includes(other)),
            ).toBe(true);
          }
        }
      });
    });
  }

  it("makes the loop a ring the party can travel all the way round", () => {
    for (const [scale, places] of SIZES) {
      const s = buildSkeleton("loop", scale, seeded(3), { locations: places });
      expect(shapeFingerprint(s).cycles).toBe(1);
      const adj = skeletonAdjacency(s);
      for (const n of s.nodes) {
        expect(reachableFrom(adj, n.id).size).toBe(places);
      }
    }
  });

  it("keeps a clue web whose every link is two-way a clue web, not a loop", () => {
    for (const [scale, places] of SIZES) {
      if (places < 4) continue;
      const s = buildSkeleton("clue-web", scale, seeded(5), {
        locations: places,
      });
      for (const l of s.links) l.twoWay = true;
      const fp = shapeFingerprint(s);
      expect(fp.twoWayShare).toBe(100);
      expect(matchingShapes(fp, places)).toEqual(["clue-web"]);
    }
  });

  it("does not count a single two-way ring as a clue web", () => {
    const s = buildSkeleton("loop", "short-arc", seeded(3), { locations: 4 });
    expect(matchingShapes(shapeFingerprint(s), 4)).toEqual(["loop"]);
  });

  it("rejects a loop with a place attached as a spur", () => {
    const s = buildSkeleton("loop", "short-arc", seeded(3), {
      locations: 4,
    });
    s.links = [
      { from: "n1", to: "n2", cost: 1, twoWay: true },
      { from: "n2", to: "n4", cost: 1, twoWay: true },
      { from: "n4", to: "n1", cost: 1, twoWay: true },
      { from: "n2", to: "n3", cost: 1, twoWay: true },
    ];
    expect(shapeFingerprint(s).cycles).toBe(1);
    expect(shapeFingerprint(s).twoWayShare).toBe(100);
    expect(matchesShape("loop", shapeFingerprint(s), 4)).toBe(false);
  });

  it("keeps the direct route cheaper than the comparison route", () => {
    for (const [shape, scale, places] of [
      ["race", "one-shot", 3],
      ["race", "short-arc", 4],
      ["loop", "one-shot", 3],
      ["loop", "short-arc", 4],
    ] as const) {
      for (let seed = 1; seed <= 50; seed++) {
        const s = buildSkeleton(shape, scale, seeded(seed), {
          locations: places,
        });
        const direct = s.links.find(
          (l) => l.from === "n1" && l.to === `n${places}`,
        )!;
        const chain = s.links.filter((l) => {
          const from = Number(l.from.slice(1));
          const to = Number(l.to.slice(1));
          return to === from + 1;
        });
        expect(direct.cost).toBeLessThan(
          chain.reduce((total, link) => total + link.cost!, 0),
        );
      }
    }
  });

  it("lets the party return to the hub from every spoke", () => {
    for (const places of [4, 5, 6]) {
      const s = build("hub-and-spokes", places, 3);
      const hub = s.nodes.find((n) => n.role === "hub")!;
      const adj = skeletonAdjacency(s);
      const spokes = s.links
        .filter((l) => l.twoWay)
        .flatMap((l) => [l.from, l.to])
        .filter((id) => id !== hub.id && id !== "n1");
      expect(spokes.length).toBeGreaterThan(0);
      for (const id of spokes) expect(adj.get(id)!.has(hub.id)).toBe(true);
    }
  });

  it("gives the heist a short locked front way and a longer open back way", () => {
    const s = build("heist", 5, 3);
    const locked = s.links.filter((l) => l.gatedBy);
    expect(locked).toHaveLength(1);
    expect(locked[0]!.from).toBe("n1");
    expect(independentRoutesIntoClimax(s)).toBe(2);
    const back = s.links.filter((l) => l.to === "n5" && l.from !== "n2");
    expect(back.every((l) => !l.gatedBy)).toBe(true);
  });
});

describe("generated skeletons (property tests)", () => {
  const SEEDS = 200;

  it(`builds ${SEEDS} seeds × 8 shapes × 6 sizes that pass validation and match their shape`, () => {
    let built = 0;
    for (const [scale, places] of SIZES) {
      for (const id of SKELETON_SHAPE_IDS) {
        for (let seed = 1; seed <= SEEDS; seed++) {
          const s = buildSkeleton(id, scale, seeded(seed), {
            locations: places,
          });
          const problems = validateSkeleton(s, scale).map((p) => p.message);
          if (problems.length > 0) {
            throw new Error(
              `${id} ${scale} ${places} seed ${seed}: ${problems}`,
            );
          }
          expect(matchesShape(id, shapeFingerprint(s), places)).toBe(true);
          expect(SkeletonSchema.safeParse(s).success).toBe(true);
          built++;
        }
      }
    }
    expect(built).toBe(SEEDS * 8 * SIZES.length);
  }, 30_000);

  it("gives the same seed byte-identical output and different seeds different costs", () => {
    const costs = new Set<string>();
    for (const [scale, places] of SIZES) {
      for (const id of SKELETON_SHAPE_IDS) {
        for (let seed = 1; seed <= 25; seed++) {
          const make = () =>
            JSON.stringify(
              buildSkeleton(id, scale, seeded(seed), { locations: places }),
            );
          expect(make()).toBe(make());
          costs.add(`${id}${places}${make()}`);
        }
      }
    }
    expect(costs.size).toBeGreaterThan(SIZES.length * 8 * 10);
  });

  it("builds valid random skeletons at every scale, with the shape and size from the seed", () => {
    for (const scale of ["one-shot", "short-arc", "campaign-arc"] as const) {
      const shapes = new Set<string>();
      for (let seed = 1; seed <= SEEDS; seed++) {
        const a = buildRandomSkeleton(scale, seeded(seed));
        expect(validateSkeleton(a, scale)).toEqual([]);
        expect(JSON.stringify(buildRandomSkeleton(scale, seeded(seed)))).toBe(
          JSON.stringify(a),
        );
        shapes.add(a.shape);
      }
      expect(shapes.size).toBe(SKELETON_SHAPE_IDS.length);
    }
  });
});

describe("shape-mismatch", () => {
  const codes = (s: Skeleton, scale: AdventureScaleId) =>
    validateSkeleton(s, scale).map((p) => p.code);

  it("rejects a loop that is a line", () => {
    const s = build("loop", 4, 1);
    s.links = s.links.filter((l) => !(l.from === "n1" && l.to === "n4"));
    expect(codes(s, "short-arc")).toContain("shape-mismatch");
  });

  it("rejects a loop whose links are all one-way", () => {
    const s = build("loop", 4, 1);
    for (const l of s.links) delete l.twoWay;
    expect(codes(s, "short-arc")).toContain("shape-mismatch");
  });

  it("rejects a hub-and-spokes that is only parallel lanes", () => {
    const s = { ...build("siege", 5, 1), shape: "hub-and-spokes" as const };
    expect(codes(s, "campaign-arc")).toContain("shape-mismatch");
  });

  it("rejects every shape declared over every other shape's links", () => {
    for (const places of [4, 5, 6]) {
      for (const built of SKELETON_SHAPE_IDS) {
        for (const declared of SKELETON_SHAPE_IDS) {
          if (declared === built) continue;
          const s = { ...build(built, places, 2), shape: declared };
          expect(codes(s, SCALE_FOR[places]!)).toContain("shape-mismatch");
        }
      }
    }
  });

  it("names what the declared shape needs", () => {
    const s = { ...build("siege", 4, 1), shape: "loop" as const };
    const problem = validateSkeleton(s, "short-arc").find(
      (p) => p.code === "shape-mismatch",
    );
    expect(problem?.message).toContain(SHAPE_RULES.loop.needs);
  });

  it("accepts a skeleton whose links match", () => {
    for (const id of SKELETON_SHAPE_IDS) {
      expect(codes(build(id, 4, 1), "short-arc")).not.toContain(
        "shape-mismatch",
      );
    }
  });
});

describe("links without twoWay (backward compatibility)", () => {
  /** A skeleton as it was built before #6119: every link one-way, two lanes. */
  const OLD: Skeleton = {
    shape: "siege",
    nodes: [
      { id: "n1", kind: "location", role: "entry", purpose: "a", act: 1 },
      { id: "n2", kind: "location", role: "approach", purpose: "b", act: 2 },
      { id: "n3", kind: "location", role: "approach", purpose: "c", act: 2 },
      { id: "n4", kind: "location", role: "objective", purpose: "d", act: 3 },
    ],
    links: [
      { from: "n1", to: "n2", cost: 2 },
      { from: "n2", to: "n4", cost: 2 },
      { from: "n1", to: "n3", cost: 3 },
      { from: "n3", to: "n4", cost: 2 },
      { from: "n1", to: "n4", cost: 3 },
    ],
    clock: { unit: "watches", length: 8 },
    conclusions: [
      { id: "k1", statement: "x" },
      { id: "k2", statement: "y" },
    ],
    clues: [
      { id: "c1", at: "n1", supports: "k1", foreshadowsMidpoint: true },
      { id: "c2", at: "n2", supports: "k1", foreshadowsMidpoint: false },
      { id: "c3", at: "n2", supports: "k2", foreshadowsMidpoint: true },
      { id: "c4", at: "n3", supports: "k2", foreshadowsMidpoint: false },
    ],
    midpoint: { trigger: { kind: "conclusion", ref: "k1" } },
    climax: { at: "n4", objectiveNeeds: "proof" },
  };

  it("routes only forward, as before", () => {
    const adj = skeletonAdjacency(OLD);
    expect([...adj].map(([id, to]) => [id, [...to]])).toEqual([
      ["n1", ["n2", "n3", "n4"]],
      ["n2", ["n4"]],
      ["n3", ["n4"]],
      ["n4", []],
    ]);
    expect(independentRoutesIntoClimax(OLD)).toBe(2);
    expect(reachableFrom(adj, "n4").size).toBe(1);
  });

  it("parses and validates with no problems", () => {
    expect(SkeletonSchema.safeParse(OLD).success).toBe(true);
    expect(validateSkeleton(OLD, "short-arc")).toEqual([]);
  });

  it("treats a two-way link as travel in both directions", () => {
    const tw = structuredClone(OLD);
    tw.links[0]!.twoWay = true;
    const adj = skeletonAdjacency(tw);
    expect(adj.get("n2")!.has("n1")).toBe(true);
    expect(adj.get("n1")!.has("n2")).toBe(true);
    expect(skeletonAdjacency(OLD).get("n2")!.has("n1")).toBe(false);
  });
});
