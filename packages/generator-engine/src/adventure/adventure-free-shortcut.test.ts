import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import { closeFreeShortcut } from "./adventure-free-shortcut";
import { validateAdventurePlan } from "./adventure-plan";
import { ADVENTURE_SCALE_PROFILES } from "./adventure-scale";
import { type Skeleton, validateSkeleton } from "./adventure-skeleton";
import {
  entryNode,
  reachableFrom,
  skeletonAdjacency,
} from "./adventure-skeleton-graph";
import { castStructureBlock, routesLine } from "./adventure-structure-slots";
import { buildFillCandidates } from "./adventure-structure-fill";

const SCALES = ["one-shot", "short-arc", "campaign-arc"] as const;
const shortcuts = (s: Skeleton) => {
  const ends = [entryNode(s)!.id, s.climax.at];
  return s.links.filter((l) => ends.includes(l.from) && ends.includes(l.to));
};
/** Whether the finale can be reached by open roads other than a direct one. */
const hasOtherOpenWay = (s: Skeleton) => {
  const direct = shortcuts(s);
  const open = skeletonAdjacency(s, (l) => !l.gatedBy && !direct.includes(l));
  return reachableFrom(open, entryNode(s)!.id).has(s.climax.at);
};
const plans = SCALES.flatMap((scale) =>
  Array.from({ length: 25 }, (_, i) =>
    buildFillCandidates(ADVENTURE_SCALE_PROFILES[scale], seeded(i + 1), 0),
  )
    .flat()
    .map((plan) => ({ scale, plan })),
);
const running = (s: Skeleton, clock: Partial<Skeleton["clock"]>): Skeleton => ({
  ...s,
  clock: { ...s.clock, ...clock },
});

describe("a free direct road to the finale (#6411)", () => {
  it.each([
    ["events move the count", { moves: "events" as const }],
    [
      "every place is in one settlement",
      { moves: "time" as const, local: true },
    ],
  ])("is closed when %s, on every shape that has one", (_, clock) => {
    const shapes = new Set<string>();
    for (const { scale, plan } of plans) {
      const s = running(plan.skeleton, clock);
      if (!shortcuts(s).some((l) => !l.gatedBy)) continue;
      if (!hasOtherOpenWay(s)) continue;
      const closed = closeFreeShortcut(
        s,
        (c) => validateSkeleton(c, scale).length === 0,
      );
      shapes.add(s.shape);
      for (const l of shortcuts(closed)) {
        const key = closed.clues.find((c) => c.id === l.gatedBy);
        expect(key, s.shape).toBeDefined();
        expect([entryNode(s)!.id, s.climax.at]).not.toContain(key!.at);
      }
      expect(
        validateAdventurePlan({ ...plan, skeleton: closed }, scale),
      ).toEqual([]);
      expect(castStructureBlock(closed)).toContain(
        "the direct way, closed until the party has been to",
      );
    }
    expect(shapes).toContain("loop");
    expect(shapes).toContain("race");
    expect(shapes).toContain("siege");
  });

  it("stays open when travel takes time, or no clue can be its key", () => {
    const { plan } = plans.find(({ plan: p }) => p.skeleton.shape === "loop")!;
    const timed = running(plan.skeleton, { moves: "time" });
    expect(closeFreeShortcut(timed, () => true)).toBe(timed);
    const free = running(plan.skeleton, { moves: "events" });
    expect(closeFreeShortcut(free, () => false)).toBe(free);
  });

  it("uses a clue from the midpoint turn's place when there is one", () => {
    const { plan } = plans.find(({ plan: p }) => p.skeleton.shape === "loop")!;
    const middle = plan.skeleton.clues.filter(
      (c) =>
        ![entryNode(plan.skeleton)!.id, plan.skeleton.climax.at].includes(c.at),
    );
    const last = middle.at(-1)!;
    const closed = closeFreeShortcut(
      { ...running(plan.skeleton, { moves: "events" }), midpointAt: last.at },
      () => true,
    );
    const key = shortcuts(closed)[0]!.gatedBy;
    expect(closed.clues.find((c) => c.id === key)!.at).toBe(last.at);
  });

  it("stays open when it is the only way round a lock", () => {
    const shapes = new Set<string>();
    for (const { scale, plan } of plans) {
      const s = running(plan.skeleton, { moves: "events" });
      if (!shortcuts(s).some((l) => !l.gatedBy) || hasOtherOpenWay(s)) continue;
      shapes.add(s.shape);
      const isSound = (c: Skeleton) => validateSkeleton(c, scale).length === 0;
      expect(closeFreeShortcut(s, isSound)).toBe(s);
    }
    expect(shapes).toContain("heist");
  });

  it("tells the GM which place opens it, and never as the quickest way", () => {
    const { plan } = plans.find(({ plan: p }) => p.skeleton.shape === "loop")!;
    const closed = closeFreeShortcut(
      running(plan.skeleton, { moves: "events" }),
      () => true,
    );
    const names = new Map(closed.nodes.map((n) => [n.id, `Place ${n.id}`]));
    const key = closed.clues.find(
      (c) => c.id === shortcuts(closed)[0]!.gatedBy,
    );
    const line = routesLine(closed, names);
    expect(line).toContain(
      `(closed until the party has been to Place ${key!.at})`,
    );
    expect(line).not.toContain("(locked)");
    expect(line).not.toContain(`from Place ${entryNode(closed)!.id}.`);
  });
});
