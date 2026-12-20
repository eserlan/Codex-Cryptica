import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import {
  type AdventurePlan,
  buildAdventurePlan,
  validateAdventurePlan,
} from "./adventure-plan";
import { ADVENTURE_SCALE_PROFILES } from "./adventure-scale";
import { locationNodes } from "./adventure-skeleton-graph";

const SEEDS = Array.from({ length: 150 }, (_, i) => i + 1);
const SCALES = ["one-shot", "short-arc", "campaign-arc"] as const;
const codes = (plan: AdventurePlan, scale = "campaign-arc" as const) =>
  validateAdventurePlan(plan, scale).map((p) => p.code);

describe("buildAdventurePlan", () => {
  for (const scale of SCALES) {
    it(`builds a sound graph at ${scale}, for every seed`, () => {
      for (const seed of SEEDS) {
        expect(
          validateAdventurePlan(buildAdventurePlan(scale, seeded(seed)), scale),
        ).toEqual([]);
      }
    });
  }

  it("gives the same plan for the same seed", () => {
    expect(buildAdventurePlan("short-arc", seeded(11))).toEqual(
      buildAdventurePlan("short-arc", seeded(11)),
    );
  });

  it("puts the threat's antagonist at the climax and the patron's ally at the entry", () => {
    for (const seed of [1, 2, 3]) {
      const { skeleton, factions, npcs } = buildAdventurePlan(
        "campaign-arc",
        seeded(seed),
      );
      const threat = factions.find((f) => f.stance === "threat")!;
      const patron = factions.find((f) => f.stance === "patron")!;
      expect(npcs).toContainEqual(
        expect.objectContaining({
          faction: threat.id,
          role: "antagonist",
          home: skeleton.climax.at,
        }),
      );
      const entry = locationNodes(skeleton).find((n) => n.role === "entry")!.id;
      expect(npcs).toContainEqual(
        expect.objectContaining({
          faction: patron.id,
          role: "ally",
          home: entry,
        }),
      );
    }
  });

  it("varies places, people and factions within each scale's ranges", () => {
    for (const scale of ["short-arc", "campaign-arc"] as const) {
      const plans = SEEDS.map((seed) =>
        buildAdventurePlan(scale, seeded(seed)),
      );
      const { npcs } = ADVENTURE_SCALE_PROFILES[scale];
      expect(
        new Set(plans.map((p) => locationNodes(p.skeleton).length)).size,
      ).toBe(3);
      expect(new Set(plans.map((p) => p.npcs.length))).toEqual(
        new Set(
          Array.from(
            { length: npcs.max - npcs.min + 1 },
            (_, i) => npcs.min + i,
          ),
        ),
      );
    }
    const short = SEEDS.map((seed) =>
      buildAdventurePlan("short-arc", seeded(seed)),
    );
    expect(new Set(short.map((p) => p.factions.length))).toEqual(
      new Set([2, 3]),
    );
  });

  it("makes informants the source of a clue found where they live", () => {
    const { skeleton, npcs } = buildAdventurePlan("campaign-arc", seeded(5));
    const holders = npcs.filter((p) => p.holds);
    expect(holders.length).toBeGreaterThan(0);
    for (const p of holders) {
      expect(skeleton.clues.find((c) => c.id === p.holds)!.at).toBe(p.home);
    }
    expect(new Set(holders.map((p) => p.holds)).size).toBe(holders.length);
  });

  it("honours the asked places and people", () => {
    const plan = buildAdventurePlan("short-arc", seeded(2), {
      places: 5,
      npcs: 3,
    });
    expect(locationNodes(plan.skeleton)).toHaveLength(5);
    expect(plan.npcs).toHaveLength(3);
  });
});

describe("validateAdventurePlan", () => {
  const good = () => buildAdventurePlan("campaign-arc", seeded(7));

  it("finds a faction without a second stake or without people", () => {
    const plan = good();
    plan.factions[2] = {
      ...plan.factions[2]!,
      stakes: [plan.factions[2]!.stakes[0]!],
    };
    plan.npcs = plan.npcs.filter((p) => p.faction !== plan.factions[1]!.id);
    expect(codes(plan)).toEqual(
      expect.arrayContaining(["faction-stakes", "faction-without-npc"]),
    );
  });

  it("finds a threat without an antagonist, and two threats", () => {
    const plan = good();
    plan.npcs = plan.npcs.map((p) =>
      p.role === "antagonist" ? { ...p, role: "rival" } : p,
    );
    expect(codes(plan)).toContain("threat");
    const two = good();
    two.factions = two.factions.map((f) => ({ ...f, stance: "threat" }));
    expect(codes(two)).toContain("threat");
  });

  it("finds a person nobody can meet before the climax", () => {
    const plan = good();
    plan.npcs.push({
      id: "p9",
      faction: "f2",
      role: "informant",
      home: plan.skeleton.climax.at,
    });
    expect(codes(plan)).toContain("npc-unreachable");
  });

  it("finds a clue held away from its place, a clue held twice and a bad reference", () => {
    const plan = good();
    const elsewhere = plan.skeleton.clues.find(
      (c) => c.at !== plan.npcs[0]!.home,
    )!;
    plan.npcs[0] = { ...plan.npcs[0]!, holds: elsewhere.id };
    expect(codes(plan)).toContain("clue-holder");
    const twice = good();
    const holder = twice.npcs.find((p) => p.holds)!;
    twice.npcs.push({ ...holder, id: "p9" });
    expect(codes(twice)).toContain("clue-holder");
    const ref = good();
    ref.npcs[0] = { ...ref.npcs[0]!, home: "nowhere" };
    expect(codes(ref)).toContain("npc-ref");
  });

  it("finds too many people and factions for the scale", () => {
    const plan = good();
    plan.npcs.push({ ...plan.npcs.at(-1)!, id: "p9", holds: undefined });
    plan.factions.push({
      id: "f4",
      stance: "rival",
      stakes: plan.factions[2]!.stakes,
    });
    expect(codes(plan)).toEqual(
      expect.arrayContaining(["npc-count", "faction-count"]),
    );
  });
});
