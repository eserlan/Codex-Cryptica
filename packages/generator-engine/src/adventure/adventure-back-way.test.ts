import { describe, expect, it } from "vitest";
import { withBackWay } from "./adventure-back-way";
import { ensureFindBeat } from "./adventure-find-target";
import { locksCanBeRefused } from "./adventure-locked-roads";
import { placeStoryPeople } from "./adventure-plan-cast";
import {
  ADVENTURE_SCALE_PROFILES,
  type AdventureScaleId,
} from "./adventure-scale";
import { buildScenarioGraphFromStages } from "./adventure-scenario-graph";
import { buildSkeleton } from "./adventure-shapes";
import { type Skeleton, validateSkeleton } from "./adventure-skeleton";
import { shortestRouteCost } from "./adventure-skeleton-graph";
import {
  buildFillCandidates,
  fitPlanToClock,
  runFillStage,
} from "./adventure-structure-fill";
import {
  applyStructureToCast,
  castStructureBlock,
  checkCastSlots,
  routesLine,
  structureOf,
} from "./adventure-structure-slots";

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const ONE_SHOT = ADVENTURE_SCALE_PROFILES["one-shot"];
const heist = (seed = 3, places = 3): Skeleton =>
  ensureFindBeat(
    buildSkeleton(
      "heist",
      places > 3 ? "short-arc" : "one-shot",
      seeded(seed),
      {
        locations: places,
      },
    ),
  );
const NAMES = new Map([
  ["n1", "Sootstall"],
  ["n2", "Emberdeep Vault"],
  ["n3", "Cinder Yards"],
]);
const SITUATION = {
  primaryObjective: "Steal the Name-Bell and bring it to the Cinder Yards.",
  delivery: { what: "Name-Bell", to: "Cinder Yards" },
};
const timed = (s: Skeleton): Skeleton =>
  fitPlanToClock(
    { ...s, clock: { ...s.clock, moves: "time" } },
    { length: 3, unit: "stages" },
    ONE_SHOT,
  )!;

describe("a back way to what the heist is after (#6355)", () => {
  it("adds a slower open way in, and keeps the lock the quick one", () => {
    const before = heist();
    const s = withBackWay(before);
    expect(locksCanBeRefused(before)).toBe(false);
    expect(s.links).toHaveLength(before.links.length + 1);
    const [front, back] = [s.links[0]!, s.links.at(-1)!];
    expect(back).toMatchObject({ from: front.from, to: front.to, long: true });
    expect(back.gatedBy).toBeUndefined();
    expect(back.cost).toBeGreaterThan(front.cost!);
    const open = { ...s, links: s.links.filter((l) => !l.gatedBy) };
    expect(shortestRouteCost(open)).toBeGreaterThan(shortestRouteCost(s)!);
  });

  it("changes nothing when the item has an open road, or nothing is fetched", () => {
    const four = heist(3, 4);
    expect(withBackWay(four)).toBe(four);
    const { findAt: _, ...nothing } = heist();
    expect(withBackWay(nothing)).toBe(nothing);
  });

  it.each(["one-shot", "short-arc", "campaign-arc"] as const)(
    "leaves no item reachable only through the lock: %s",
    (scale: AdventureScaleId) => {
      const profile = ADVENTURE_SCALE_PROFILES[scale];
      let heists = 0;
      for (let seed = 1; seed <= 60; seed++) {
        for (const p of buildFillCandidates(profile, seeded(seed * 7919), 0)) {
          if (p.skeleton.shape !== "heist") continue;
          heists++;
          const { skeleton } = placeStoryPeople(p, SITUATION, profile.npcs.max);
          for (const length of [3, 7]) {
            const s = fitPlanToClock(
              skeleton,
              { length, unit: "stages" },
              profile,
            );
            // A few campaign maps fit no short deadline, with or without a back way.
            if (!s) continue;
            expect(locksCanBeRefused(s), `seed ${seed} of ${length}`).toBe(
              true,
            );
            expect(validateSkeleton(s, profile)).toEqual([]);
          }
        }
      }
      expect(heists).toBeGreaterThan(5);
    },
  );
});

describe("the back way on the page (#6355)", () => {
  const s = timed(withBackWay(heist()));
  const cast = (vault: string) => ({
    keyLocations: [...NAMES].map(([slot, name]) => ({
      slot,
      name,
      description: slot === "n1" ? vault : "A place.",
    })),
  });

  it("is named in the routes and the prompt, apart from the locked road", () => {
    const line = routesLine(s, NAMES);
    expect(line).toMatch(
      /Sootstall ↔ Emberdeep Vault, [^;]+ \(locked\);.*Sootstall ↔ Emberdeep Vault, [^;]+ \(another way in, not locked\)/,
    );
    expect(castStructureBlock(s)).toContain("another way in, slower");
    expect(routesLine(timed(heist()), NAMES)).not.toContain("another way in");
  });

  it("is offered to the model when it picks a plan", async () => {
    const messages: string[] = [];
    for (let seed = 1; seed <= 8; seed++) {
      await runFillStage({
        complete: async (_system, message) => {
          messages.push(message);
          return "";
        },
        system: "",
        briefing: "",
        contextPrefix: "",
        situation: SITUATION,
        profile: ONE_SHOT,
        minPlaces: 0,
        rng: seeded(seed * 7919),
      });
    }
    expect(messages.join("\n")).toContain(
      "n1 → n2 (another way in, slower and not locked)",
    );
  });

  it("lists the place once, and does not call it locked", () => {
    const places = applyStructureToCast(cast("A stall."), s).keyLocations as {
      connectsTo: string[];
      gatedBy: string;
    }[];
    expect(places[0]!.connectsTo.sort()).toEqual([
      "Cinder Yards",
      "Emberdeep Vault",
    ]);
    expect(places[1]!.gatedBy).toBe("");
  });

  it("is one line on the canvas, with both times", () => {
    expect(structureOf(s, NAMES).links).toHaveLength(s.links.length - 1);
    const written = applyStructureToCast(cast("A stall."), s);
    const { edges, nodes } = buildScenarioGraphFromStages(
      {},
      written,
      {},
      ONE_SHOT,
      structureOf(s, NAMES),
    );
    const id = (name: string) => nodes.find((n) => n.title === name)!.id;
    const between = edges.filter(
      (e) => e.from === id("Sootstall") && e.to === id("Emberdeep Vault"),
    );
    expect(between).toHaveLength(1);
    expect(between[0]!.label).toMatch(/ · locked, or .+ by another way in$/);
  });

  it("lets the text say there is an open way, only where there is one", () => {
    const text = cast("An open drain leads to the Emberdeep Vault.");
    const calledOpen = (map: Skeleton) =>
      checkCastSlots(text, map).filter((p) =>
        p.includes("as open or passable"),
      );
    expect(calledOpen(s)).toEqual([]);
    expect(calledOpen(timed(heist()))).toHaveLength(1);
  });
});
