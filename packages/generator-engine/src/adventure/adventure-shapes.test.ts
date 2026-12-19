import { describe, expect, it } from "vitest";
import {
  ADVENTURE_SCALE_PROFILES,
  type AdventureScaleId,
} from "./adventure-scale";
import {
  SKELETON_SHAPES,
  SKELETON_SHAPE_IDS,
  buildRandomSkeleton,
  buildSkeleton,
  pickSkeletonShape,
  shapeLocationRange,
} from "./adventure-shapes";
import { seeded } from "../business-test-helpers";
import { SkeletonSchema, validateSkeleton } from "./adventure-skeleton";

const SCALES = Object.keys(ADVENTURE_SCALE_PROFILES) as AdventureScaleId[];

/** What a skeleton's structure looks like, ignoring ids, costs and prose. */
function signature(s: ReturnType<typeof buildSkeleton>): string {
  const degree = new Map(s.nodes.map((n) => [n.id, 0]));
  for (const l of s.links) {
    degree.set(l.from, degree.get(l.from)! + 1);
    degree.set(l.to, degree.get(l.to)! + 1);
  }
  const degrees = [...degree.values()].sort().join(",");
  const roles = s.nodes.map((n) => n.role).join(",");
  const gated = s.links.filter((l) => l.gatedBy).length;
  return [degrees, roles, gated, s.clock.unit, s.links.length].join("|");
}

describe("skeleton shapes", () => {
  it("offers the eight shapes of the menu with a plain description", () => {
    expect(SKELETON_SHAPES.map((s) => s.id)).toEqual([...SKELETON_SHAPE_IDS]);
    expect(SKELETON_SHAPES).toHaveLength(8);
    for (const shape of SKELETON_SHAPES) {
      expect(shape.description.length).toBeGreaterThan(20);
      expect(shape.suits.length).toBeGreaterThan(0);
    }
  });

  for (const scaleId of SCALES) {
    const range = shapeLocationRange(ADVENTURE_SCALE_PROFILES[scaleId]);
    for (const shapeId of SKELETON_SHAPE_IDS) {
      for (let n = range.min; n <= range.max; n++) {
        it(`${shapeId} at ${scaleId} with ${n} places passes validation`, () => {
          const skeleton = buildSkeleton(shapeId, scaleId, seeded(7), {
            locations: n,
          });
          expect(validateSkeleton(skeleton, scaleId)).toEqual([]);
          expect(SkeletonSchema.safeParse(skeleton).success).toBe(true);
          expect(skeleton.nodes).toHaveLength(n);
          expect(skeleton.climax.at).toBe(`n${n}`);
          expect(skeleton.midpoint.trigger.kind).not.toBe("arrival");
        });
      }
    }

    it(`gives every shape its own structure at ${scaleId}`, () => {
      const target = ADVENTURE_SCALE_PROFILES[scaleId].keyLocations.target;
      const signatures = SKELETON_SHAPE_IDS.map((id) =>
        signature(buildSkeleton(id, scaleId, seeded(3), { locations: target })),
      );
      expect(new Set(signatures).size).toBe(SKELETON_SHAPE_IDS.length);
    });
  }

  it("builds the same skeleton from the same seed and varies with the seed", () => {
    for (const scaleId of SCALES) {
      const a = buildRandomSkeleton(scaleId, seeded(42));
      const b = buildRandomSkeleton(scaleId, seeded(42));
      expect(b).toEqual(a);
    }
    const costs = new Set(
      [1, 2, 3, 4, 5, 6].map((seed) =>
        JSON.stringify(
          buildSkeleton("loop", "short-arc", seeded(seed)).links.map(
            (l) => l.cost,
          ),
        ),
      ),
    );
    expect(costs.size).toBeGreaterThan(1);
  });

  it("samples at least four different shapes across seeds, none above 40%", () => {
    const counts = new Map<string, number>();
    for (let seed = 1; seed <= 200; seed++) {
      const id = pickSkeletonShape(seeded(seed));
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    expect(counts.size).toBeGreaterThanOrEqual(4);
    expect(Math.max(...counts.values()) / 200).toBeLessThanOrEqual(0.4);
  });

  it("gives every link a cost in the clock's units", () => {
    for (const id of SKELETON_SHAPE_IDS) {
      const s = buildSkeleton(id, "campaign-arc", seeded(9));
      expect(s.clock.length).toBeGreaterThan(0);
      for (const l of s.links) expect(l.cost).toBeGreaterThan(0);
    }
  });
});
