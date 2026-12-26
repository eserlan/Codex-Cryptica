import { describe, expect, it } from "vitest";
import type { AdventurePlan } from "./adventure-plan";
import type { Skeleton } from "./adventure-skeleton";
import { mergeDuplicateCastEntries } from "./adventure-cast-repair";
import {
  hasSeparateRivalryPairs,
  hasThreeActorWeb,
  opposesComponentSizes,
} from "./adventure-opposition-web";

type Json = Record<string, unknown>;

const SKELETON: Skeleton = {
  shape: "hub-and-spokes",
  nodes: [
    { id: "n1", kind: "location", role: "entry", purpose: "Start", act: 1 },
    { id: "n2", kind: "location", role: "waypoint", purpose: "Clues", act: 2 },
    { id: "n3", kind: "location", role: "objective", purpose: "End", act: 3 },
  ],
  links: [
    { from: "n1", to: "n2", cost: 1, twoWay: true },
    { from: "n2", to: "n3", cost: 2, gatedBy: "c2" },
    { from: "n1", to: "n3", cost: 3 },
  ],
  clock: { unit: "hours", length: 6, moves: "time" },
  conclusions: [{ id: "k1", statement: "Truth" }],
  clues: [{ id: "c1", at: "n1", supports: "k1", foreshadowsMidpoint: false }],
  midpoint: { trigger: { kind: "conclusion", ref: "k1" } },
  climax: { at: "n3", objectiveNeeds: "proof" },
};

const PLAN: AdventurePlan = {
  skeleton: SKELETON,
  factions: [
    { id: "f1", stance: "threat", stakes: ["Control the prison"] },
    { id: "f2", stance: "patron", stakes: ["Protect the witness"] },
    { id: "f3", stance: "rival", stakes: ["Seize the contraband"] },
  ],
  npcs: [
    {
      id: "p1",
      faction: "f1",
      role: "antagonist",
      home: "n3",
      name: "Oren Pell",
    },
    { id: "p2", faction: "f2", role: "ally", home: "n1" },
    { id: "p3", faction: "f3", role: "rival", home: "n2" },
  ],
};

const SITUATION: Json = {
  villain: "Oren Pell",
  keyPeople: [{ name: "Mira Tallow", part: "protect", meet: "start" }],
  assets: [
    {
      name: "Seal",
      status: "essential",
      place: "Grinwell Prison Canteen",
      heldBy: "Sera Rook",
    },
  ],
};

describe("opposes topology helpers", () => {
  const makeAdj = (pairs: [string, string][]) => {
    const adj = new Map<string, Set<string>>();
    for (const [a, b] of pairs) {
      if (!adj.has(a)) adj.set(a, new Set());
      if (!adj.has(b)) adj.set(b, new Set());
      adj.get(a)!.add(b);
      adj.get(b)!.add(a);
    }
    return adj;
  };

  it("handles empty graph, single pair, separate pairs, and 3+ actor web", () => {
    const empty = makeAdj([]);
    expect(opposesComponentSizes(empty)).toEqual([]);
    expect(hasThreeActorWeb(empty)).toBe(false);
    expect(hasSeparateRivalryPairs(empty)).toBe(false);

    const singlePair = makeAdj([["a", "b"]]);
    expect(opposesComponentSizes(singlePair)).toEqual([2]);
    expect(hasThreeActorWeb(singlePair)).toBe(false);
    expect(hasSeparateRivalryPairs(singlePair)).toBe(false);

    const twoPairs = makeAdj([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(opposesComponentSizes(twoPairs)).toEqual([2, 2]);
    expect(hasThreeActorWeb(twoPairs)).toBe(false);
    expect(hasSeparateRivalryPairs(twoPairs)).toBe(true);

    const chain = makeAdj([
      ["a", "b"],
      ["b", "c"],
    ]);
    expect(opposesComponentSizes(chain)).toEqual([3]);
    expect(hasThreeActorWeb(chain)).toBe(true);
    expect(hasSeparateRivalryPairs(chain)).toBe(false);

    const webPlusPair = makeAdj([
      ["a", "b"],
      ["b", "c"],
      ["d", "e"],
    ]);
    expect(hasThreeActorWeb(webPlusPair)).toBe(true);
    expect(hasSeparateRivalryPairs(webPlusPair)).toBe(false);
  });
});

describe("mergeDuplicateCastEntries", () => {
  it("returns the original cast reference when nothing is merged", () => {
    const cast: Json = {
      keyLocations: [
        {
          name: "Lantern Gate",
          slot: "n1",
          isEntry: true,
          description: "Entry.",
        },
        { name: "Grinwell Prison Canteen", slot: "n2", description: "Mess." },
      ],
      npcs: [
        { name: "Oren Pell", slot: "p1", role: "Boss", goal: "Rule" },
        { name: "Mira Tallow", slot: "p2", role: "Clerk", goal: "Survive" },
      ],
    };
    const merged = mergeDuplicateCastEntries(cast, SITUATION, SKELETON, PLAN);
    expect(merged).toBe(cast);
  });

  it("merges duplicate keyLocations, preserves Stage 1 spelling, merges fields, and rewrites connectsTo and operatesAt", () => {
    const cast: Json = {
      keyLocations: [
        {
          name: "The Grinwell Prison Canteen",
          slot: "n2",
          isEntry: true,
          description: "Longer canteen description with iron tables.",
          hazard: "",
          connectsTo: ["Lantern Gate", "Grinwell Prison Canteen"],
        },
        {
          name: "Grinwell Prison Canteen",
          slot: "",
          description: "Short.",
          hazard: "Boiling soup kettles.",
          leverage: "Bribe the cook.",
          connectsTo: ["Yard"],
        },
        {
          name: "Lantern Gate",
          slot: "n1",
          description: "Gatehouse.",
          connectsTo: [
            "The Grinwell Prison Canteen",
            "Grinwell Prison Canteen",
          ],
        },
        {
          name: "Yard",
          slot: "n3",
          description: "Outer yard.",
          connectsTo: ["The Grinwell Prison Canteen"],
        },
      ],
      npcs: [
        {
          name: "Sera Rook",
          slot: "p3",
          role: "Quartermaster",
          goal: "Keep the seal",
          operatesAt: "The Grinwell Prison Canteen",
        },
      ],
    };
    const snapshot = structuredClone(cast);
    const merged = mergeDuplicateCastEntries(cast, SITUATION, SKELETON, PLAN);
    expect(cast).toEqual(snapshot);

    const locs = merged.keyLocations as Json[];
    expect(locs).toHaveLength(3);
    const canteen = locs.find((l) => l.name === "Grinwell Prison Canteen")!;
    expect(canteen).toBeDefined();
    expect(canteen.slot).toBe("n2");
    expect(canteen.isEntry).toBe(true);
    expect(canteen.description).toBe("Short.");
    expect(canteen.hazard).toBe("Boiling soup kettles.");
    expect(canteen.leverage).toBe("Bribe the cook.");
    // Self-loops stripped and targets deduped (winner's targets first)
    expect(canteen.connectsTo).toEqual(["Yard", "Lantern Gate"]);

    const gate = locs.find((l) => l.name === "Lantern Gate")!;
    expect(gate.connectsTo).toEqual(["Grinwell Prison Canteen"]);

    const yard = locs.find((l) => l.name === "Yard")!;
    expect(yard.connectsTo).toEqual(["Grinwell Prison Canteen"]);

    const sera = (merged.npcs as Json[])[0]!;
    expect(sera.operatesAt).toBe("Grinwell Prison Canteen");
  });

  it("uses Stage 1 verbatim spelling when all variants only match by normName and folds 3+ variants in one pass", () => {
    const cast: Json = {
      keyLocations: [
        { name: "the Grinwell Prison Canteen", slot: "n2", description: "A" },
        { name: "Grinwell Prison Canteen.", slot: "", description: "B" },
        { name: "GRINWELL PRISON CANTEEN!", slot: "", hazard: "Steam" },
      ],
      npcs: [],
    };
    const merged = mergeDuplicateCastEntries(cast, SITUATION, SKELETON, PLAN);
    const locs = merged.keyLocations as Json[];
    expect(locs).toHaveLength(1);
    expect(locs[0]!.name).toBe("Grinwell Prison Canteen");
    expect(locs[0]!.slot).toBe("n2");
    expect(locs[0]!.hazard).toBe("Steam");
  });

  it("merges duplicate npcs, prefers Stage 1 fixed names and matching plan slots, rewrites opposes, and clears self-opposition", () => {
    const cast: Json = {
      keyLocations: [
        { name: "Grinwell Prison Canteen", slot: "n1", description: "Mess." },
      ],
      npcs: [
        {
          name: "the Oren Pell",
          slot: "p1",
          role: "Guildmaster",
          goal: "Seize ford",
          opposes: "Mira Tallow",
        },
        {
          name: "Oren Pell",
          slot: "",
          role: "",
          goal: "",
          tactic: "Bribes guards",
          opposes: "the Oren Pell",
        },
        {
          name: "Mira Tallow",
          slot: "p2",
          role: "Inspector",
          goal: "Audit guild",
          opposes: "the Oren Pell",
        },
      ],
    };
    const merged = mergeDuplicateCastEntries(cast, SITUATION, SKELETON, PLAN);
    const npcs = merged.npcs as Json[];
    expect(npcs).toHaveLength(2);
    const oren = npcs.find((n) => n.name === "Oren Pell")!;
    expect(oren.slot).toBe("p1");
    expect(oren.role).toBe("Guildmaster");
    expect(oren.tactic).toBe("Bribes guards");
    // Winner's `opposes` pointed to the merged loser ("the Oren Pell") -> cleared to ""
    expect(oren.opposes).toBe("");

    const mira = npcs.find((n) => n.name === "Mira Tallow")!;
    expect(mira.opposes).toBe("Oren Pell");
  });

  it("refuses to merge cross-list duplicates or duplicates holding two distinct valid slots", () => {
    const crossList: Json = {
      keyLocations: [{ name: "Oren Pell", slot: "n1", description: "Estate" }],
      npcs: [{ name: "the Oren Pell", slot: "p1", role: "Lord", goal: "Rule" }],
    };
    expect(
      mergeDuplicateCastEntries(crossList, SITUATION, SKELETON, PLAN),
    ).toBe(crossList);

    const distinctLocSlots: Json = {
      keyLocations: [
        { name: "Grinwell Prison Canteen", slot: "n1", description: "North" },
        {
          name: "The Grinwell Prison Canteen",
          slot: "n2",
          description: "South",
        },
      ],
      npcs: [],
    };
    expect(
      mergeDuplicateCastEntries(distinctLocSlots, SITUATION, SKELETON, PLAN),
    ).toBe(distinctLocSlots);

    const distinctNpcSlots: Json = {
      keyLocations: [],
      npcs: [
        { name: "Mira Tallow", slot: "p2", role: "Clerk", goal: "Survive" },
        { name: "the Mira Tallow", slot: "p3", role: "Spy", goal: "Flee" },
      ],
    };
    expect(
      mergeDuplicateCastEntries(distinctNpcSlots, SITUATION, SKELETON, PLAN),
    ).toBe(distinctNpcSlots);
  });

  it("leaves blank-name entries untouched so required-field checks catch them", () => {
    const blankNames: Json = {
      keyLocations: [
        { name: "", slot: "n1", description: "A" },
        { name: "   ", slot: "n2", description: "B" },
      ],
      npcs: [],
    };
    expect(
      mergeDuplicateCastEntries(blankNames, SITUATION, SKELETON, PLAN),
    ).toBe(blankNames);
  });
});
