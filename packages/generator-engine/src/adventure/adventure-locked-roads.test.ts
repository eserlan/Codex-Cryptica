import { describe, expect, it } from "vitest";
import { ensureFindBeat } from "./adventure-find-target";
import {
  easeLockedRoads,
  locksCanBeRefused,
  turnedAwayCost,
} from "./adventure-locked-roads";
import {
  ADVENTURE_SCALE_PROFILES,
  type AdventureScaleId,
} from "./adventure-scale";
import { buildRandomSkeleton } from "./adventure-shapes";
import { type Skeleton, validateSkeleton } from "./adventure-skeleton";
import { shortestRouteCost } from "./adventure-skeleton-graph";
import { clockRoom } from "./adventure-skeleton-quality";
import {
  buildFillCandidates,
  fitPlanToClock,
} from "./adventure-structure-fill";

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const place = (id: string, role: string) => ({
  id,
  kind: "location",
  role,
  purpose: id,
  act: 1,
});

/** The map of "The Bell That Kept a Man": the bell is taken at the vault. */
const bell = (extra: Partial<Skeleton> = {}): Skeleton =>
  ({
    shape: "layered-descent",
    nodes: [
      place("stall", "entry"),
      place("vault", "waypoint"),
      place("yards", "objective"),
    ],
    links: [
      { from: "stall", to: "vault", cost: 1 },
      { from: "vault", to: "yards", cost: 0.5, gatedBy: "c1" },
      { from: "stall", to: "yards", cost: 2, long: true },
    ],
    clock: { unit: "stages", length: 3, moves: "time" },
    conclusions: [],
    clues: [
      { id: "c1", at: "vault", supports: "k", foreshadowsMidpoint: false },
    ],
    midpoint: { trigger: { kind: "action", ref: "x" } },
    climax: { at: "yards", objectiveNeeds: "the bell" },
    findAt: "vault",
    ...extra,
  }) as unknown as Skeleton;

const lockOf = (s: Skeleton) => s.links.find((l) => l.gatedBy)!;

/**
 * Locked maps on short deadlines. A target behind the only lock is left out:
 * it has to be fetched through it.
 */
function fittedMaps(scale: AdventureScaleId): Skeleton[] {
  const profile = ADVENTURE_SCALE_PROFILES[scale];
  const seeds = Array.from({ length: 40 }, (_, i) => (i + 1) * 7919);
  return [3, 7]
    .flatMap((length) =>
      seeds
        .flatMap((seed) => buildFillCandidates(profile, seeded(seed), 0))
        .map((p) => ensureFindBeat(p.skeleton))
        .map((s) => fitPlanToClock(s, { length, unit: "stages" }, profile)),
    )
    .filter((s) => s !== undefined)
    .filter((s) => lockOf(s) && turnedAwayCost(s, lockOf(s)) < Infinity);
}

describe("a locked road the party can do without (#6353)", () => {
  it("finds that being turned away at the vault cost the whole adventure", () => {
    expect(turnedAwayCost(bell(), lockOf(bell()))).toBe(4);
    expect(locksCanBeRefused(bell())).toBe(false);
  });

  it("leaves time to go round, with the quickest route as long as before", () => {
    const s = easeLockedRoads(bell(), 0.25);
    expect(turnedAwayCost(s, lockOf(s))).toBeLessThan(3);
    expect(locksCanBeRefused(s)).toBe(true);
    expect(shortestRouteCost(s)).toBe(1.5);
    expect(clockRoom(s)).toBeGreaterThanOrEqual(clockRoom(bell()));
    // The lock is still the quicker way: opening it is worth something.
    const open = { ...s, links: s.links.filter((l) => !l.gatedBy) };
    expect(shortestRouteCost(open)).toBeGreaterThan(1.5);
  });

  it("counts fetching the target after being turned away", () => {
    const s = bell({
      nodes: [...bell().nodes, place("mill", "waypoint")] as Skeleton["nodes"],
      links: [
        ...bell().links,
        { from: "stall", to: "mill", cost: 1, twoWay: true },
      ],
      findAt: "mill",
    });
    expect(turnedAwayCost(s, lockOf(s))).toBe(6);
  });

  it("changes nothing without a lock, or when there is time already", () => {
    const unlocked = bell({
      links: bell().links.map(({ gatedBy: _, ...l }) => l),
    });
    expect(easeLockedRoads(unlocked, 0.5)).toBe(unlocked);
    const roomy = bell({ clock: { unit: "stages", length: 9 } });
    expect(easeLockedRoads(roomy, 0.5)).toBe(roomy);
  });

  it("leaves a lock with no way round alone: no travel time can mend it", () => {
    const vaultOnly = bell({ links: bell().links.slice(0, 2) });
    expect(easeLockedRoads(vaultOnly, 0.5)).toBe(vaultOnly);
    expect(locksCanBeRefused(vaultOnly)).toBe(false);
    const inside = bell({
      links: [
        { from: "stall", to: "vault", cost: 1, gatedBy: "c1" },
        { from: "vault", to: "yards", cost: 0.5 },
        { from: "stall", to: "yards", cost: 2, long: true },
      ],
    });
    expect(turnedAwayCost(inside, lockOf(inside))).toBe(Infinity);
    expect(easeLockedRoads(inside, 0.5)).toBe(inside);
  });

  it.each(["one-shot", "short-arc", "campaign-arc"] as const)(
    "holds for nearly every map the generator fits to a deadline: %s",
    (scale) => {
      const maps = fittedMaps(scale);
      const stuck = maps.filter((s) => !locksCanBeRefused(s)).length;
      expect(maps.length).toBeGreaterThan(50);
      expect(stuck / maps.length).toBeLessThan(0.1);
    },
  );

  it("holds on the maps the one-pass and offline routes use", () => {
    let locked = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = buildRandomSkeleton("one-shot", seeded(seed * 7919));
      if (!lockOf(s)) continue;
      locked++;
      expect(locksCanBeRefused(s), `seed ${seed}`).toBe(true);
      expect(validateSkeleton(s, ADVENTURE_SCALE_PROFILES["one-shot"])).toEqual(
        [],
      );
    }
    expect(locked).toBeGreaterThan(10);
  });
});
