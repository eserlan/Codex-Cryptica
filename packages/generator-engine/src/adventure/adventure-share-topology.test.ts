import { describe, expect, it } from "vitest";
import { GENERATOR_SHARE_ADVENTURE_LIMITS } from "schema";
import {
  buildAdventureBadgeView,
  projectAdventureScenarioMap,
} from "./adventure-scenario-map";
import {
  buildShareClockBadgeView,
  fromShareAdventureTopology,
  toShareAdventureTopology,
} from "./adventure-share-topology";
import type {
  AdventureClockSpec,
  AdventureRouteSummary,
  AdventureScenarioDocument,
} from "./adventure-scenario-types";

const CANARIES = [
  "GM_CANARY_HIDDEN_TRUTH",
  "GM_CANARY_VILLAIN_MOTIVE",
  "GM_CANARY_MIDPOINT_TURN",
  "GM_CANARY_INITIAL_SITUATION",
  "GM_CANARY_HORIZON_HOOK",
  "GM_CANARY_HORIZON_STAKES",
  "GM_CANARY_HORIZON_FACTION",
  "GM_CANARY_NPC_SECRET",
  "GM_CANARY_NPC_TACTIC",
  "GM_CANARY_NPC_DILEMMA",
  "GM_CANARY_CLUE_PROSE",
  "GM_CANARY_OUTCOME_NODE",
  "GM_CANARY_THREAT",
  "GM_CANARY_ESCALATION",
  "GM_CANARY_CLIMAX",
];

function makeScenario(
  params: {
    clockSpec?: AdventureClockSpec;
    routeSummary?: AdventureRouteSummary;
    overrides?: Partial<AdventureScenarioDocument>;
  } = {},
): AdventureScenarioDocument {
  const routeSummary = params.routeSummary ?? {
    hasTravelTimes: Boolean(params.clockSpec?.hasTravelTimes),
    unit: params.clockSpec?.unit,
    entryPlace: "Ash Pier",
    climaxPlace: "Tide Vault",
    fastestRouteCost: params.clockSpec?.fastestRouteCost,
    entries: [
      {
        from: "Ash Pier",
        to: "Lantern Gate",
        twoWay: true,
        cost: params.clockSpec?.hasTravelTimes ? 2 : undefined,
        unit: params.clockSpec?.hasTravelTimes
          ? params.clockSpec.unit
          : undefined,
        status: "open",
      },
      {
        from: "Lantern Gate",
        to: "Tide Vault",
        twoWay: false,
        cost: params.clockSpec?.hasTravelTimes ? 2 : undefined,
        unit: params.clockSpec?.hasTravelTimes
          ? params.clockSpec.unit
          : undefined,
        status: "locked",
        gatedBy: "Brass Tide-Key",
        pastLockCost: params.clockSpec?.hasTravelTimes ? 3 : undefined,
      },
    ],
  };

  return {
    version: 1,
    prepMode: "horizon",
    themeId: "fantasy",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    scale: "Short Arc (2-3 Sessions)",
    tone: "Heroic & High Stakes",
    title: "The Sunken Belfry",
    summary: "Save the harbour before high tide.",
    throughline: "Break the ward before midnight.",
    lockedTruth: {
      coldOpen: "Water surges across the quay.",
      initialSituation: "GM_CANARY_INITIAL_SITUATION",
      primaryObjective: "Reach the Tide Vault.",
      hiddenTruth: "GM_CANARY_HIDDEN_TRUTH",
      villainMotive: "GM_CANARY_VILLAIN_MOTIVE",
      midpointTurn: "GM_CANARY_MIDPOINT_TURN",
      ...(params.clockSpec ? { clockSpec: params.clockSpec } : {}),
      routeSummary,
      assets: [],
    },
    locations: [
      {
        id: "loc-0",
        name: "Ash Pier",
        act: 1,
        tier: "entry",
        detailState: "detailed",
        isEntry: true,
        connectsTo: ["Lantern Gate"],
        description: "Collapsed timber docks.",
      },
      {
        id: "loc-1",
        name: "Lantern Gate",
        act: 2,
        tier: "core",
        detailState: "horizon",
        connectsTo: ["Ash Pier", "Tide Vault"],
        description: "Flooded watchtower.",
        horizon: {
          hook: "GM_CANARY_HORIZON_HOOK",
          stakes: "GM_CANARY_HORIZON_STAKES",
          factionOwner: "GM_CANARY_HORIZON_FACTION",
        },
      },
      {
        id: "loc-2",
        name: "Tide Vault",
        act: 3,
        tier: "crucible",
        detailState: "detailed",
        isCrucible: true,
        gatedBy: "Brass Tide-Key",
        connectsTo: ["Lantern Gate"],
        description: "Drowned cathedral.",
      },
    ],
    npcs: [
      {
        id: "npc-0",
        name: "Warden Corin",
        act: 1,
        detailState: "detailed",
        role: "Harbour Captain",
        tactic: "GM_CANARY_NPC_TACTIC",
        secret: "GM_CANARY_NPC_SECRET",
        dilemma: "GM_CANARY_NPC_DILEMMA",
      },
    ],
    threats: [
      {
        id: "threat-0",
        title: "GM_CANARY_THREAT",
        act: 2,
        detailState: "detailed",
        text: "GM_CANARY_THREAT",
        involves: [],
      },
    ],
    discoveries: [
      {
        id: "clue-0",
        title: "Tide Ledger",
        act: 1,
        detailState: "detailed",
        text: "GM_CANARY_CLUE_PROSE",
        foundAt: ["Ash Pier"],
        opens: "Tide Vault",
        involves: ["Warden Corin"],
        foreshadowsMidpoint: true,
      },
    ],
    escalationBeats: [
      {
        phase: "Act II",
        trigger: "Hour 4",
        consequence: "GM_CANARY_ESCALATION",
      },
    ],
    climaxSetPieces: [
      {
        id: "climax-0",
        title: "GM_CANARY_CLIMAX",
        act: 3,
        detailState: "detailed",
        location: "Tide Vault",
        situation: "GM_CANARY_CLIMAX",
        dynamicElements: "Water",
        stakes: "City",
      },
    ],
    complications: [],
    rewards: [],
    outcomes: ["Vault sealed"],
    hooks: [],
    graph: {
      shape: { id: "linear", label: "Guarded Gate" },
      nodes: [
        {
          id: "loc-0",
          kind: "location",
          title: "Ash Pier",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          isEntry: true,
        },
        {
          id: "loc-1",
          kind: "location",
          title: "Lantern Gate",
          act: 2,
          tier: "core",
          detailState: "horizon",
          horizon: {
            hook: "GM_CANARY_HORIZON_HOOK",
            stakes: "GM_CANARY_HORIZON_STAKES",
            factionOwner: "GM_CANARY_HORIZON_FACTION",
          },
        },
        {
          id: "loc-2",
          kind: "location",
          title: "Tide Vault",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
          isCrucible: true,
          gatedBy: "Brass Tide-Key",
        },
        {
          id: "outcome-0",
          kind: "outcome",
          title: "GM_CANARY_OUTCOME_NODE",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
        },
      ],
      edges: [
        {
          from: "loc-0",
          to: "loc-1",
          type: "leads_to",
          cost: params.clockSpec?.hasTravelTimes ? 2 : undefined,
          unit: params.clockSpec?.hasTravelTimes
            ? params.clockSpec.unit
            : undefined,
        },
        {
          from: "loc-1",
          to: "loc-2",
          type: "leads_to",
          cost: params.clockSpec?.hasTravelTimes ? 2 : undefined,
          unit: params.clockSpec?.hasTravelTimes
            ? params.clockSpec.unit
            : undefined,
          routeStatus: "locked",
        },
      ],
    },
    playUpdates: [],
    ...params.overrides,
  };
}

describe("adventure-share-topology (#6421)", () => {
  it.each<{
    name: string;
    clockSpec?: AdventureClockSpec;
    expectTravelTimes: boolean;
    expectedMode?: "time" | "local" | "events";
  }>([
    {
      name: "ordinary time clock (hours)",
      expectTravelTimes: true,
      expectedMode: "time",
      clockSpec: {
        mode: "time",
        unit: "hours",
        length: 8,
        startsAt: "Ash Pier",
        climaxAt: "Tide Vault",
        fastestRouteCost: 4,
        spareBudget: 4,
        delayCost: 1,
        midpointCost: 2,
        stepMarks: [{ step: 1, at: 2 }],
        hasTravelTimes: true,
      },
    },
    {
      name: "custom stage unit + unitLasts",
      expectTravelTimes: true,
      expectedMode: "time",
      clockSpec: {
        mode: "time",
        unit: "stages",
        length: 3,
        unitLasts: "about two hours",
        fastestRouteCost: 1.5,
        spareBudget: 1.5,
        delayCost: 0.5,
        midpointCost: 1,
        hasTravelTimes: true,
      },
    },
    {
      name: "single-settlement local clock",
      expectTravelTimes: false,
      expectedMode: "local",
      clockSpec: {
        mode: "time",
        unit: "days",
        length: 6,
        local: true,
        spareBudget: 6,
        delayCost: 1,
        hasTravelTimes: false,
      },
    },
    {
      name: "event-driven clock",
      expectTravelTimes: false,
      expectedMode: "events",
      clockSpec: {
        mode: "events",
        steps: 3,
        movedBy: "a bell cracks",
        hasTravelTimes: false,
      },
    },
    {
      name: "unclocked adventure",
      expectTravelTimes: false,
      expectedMode: undefined,
      clockSpec: undefined,
    },
  ])(
    "round-trips $name cleanly with zero spoilers or derived strings",
    ({ clockSpec, expectTravelTimes, expectedMode }) => {
      const scenario = makeScenario({ clockSpec });
      const topology = toShareAdventureTopology({
        adventureScenario: scenario,
      });
      expect(topology).not.toBeNull();
      const serialized = JSON.stringify(topology);

      for (const canary of CANARIES) {
        expect(serialized).not.toContain(canary);
      }
      for (const forbiddenKey of [
        "midpointCost",
        "stepMarks",
        "startsAt",
        "climaxAt",
        "costBadge",
        "costLabel",
        "pastLockCostLabel",
        "foreshadowsMidpoint",
        "outcome-0",
      ]) {
        expect(serialized).not.toContain(forbiddenKey);
      }

      const expectedProjection = projectAdventureScenarioMap({
        adventureScenario: scenario,
      })!;
      const expectedBadges = buildAdventureBadgeView({
        adventureScenario: scenario,
      })!;

      const hydrated = fromShareAdventureTopology(topology!);
      expect(hydrated.projection).toEqual(expectedProjection);
      expect(hydrated.badges).toEqual(expectedBadges);
      expect(hydrated.projection.hasTravelTimes).toBe(expectTravelTimes);

      if (expectedMode) {
        expect(buildShareClockBadgeView(topology!.clock)).toEqual(
          expectedBadges.clock,
        );
        expect(hydrated.badges.clock?.mode).toBe(expectedMode);
      } else {
        expect(topology!.clock).toBeUndefined();
        expect(buildShareClockBadgeView(topology!.clock)).toBeNull();
      }
    },
  );

  it("preserves Horizon nodes and pastLockCost through projection and hydration", () => {
    const scenario = makeScenario({
      clockSpec: {
        mode: "time",
        unit: "hours",
        length: 8,
        fastestRouteCost: 4,
        hasTravelTimes: true,
      },
    });
    const topology = toShareAdventureTopology({ adventureScenario: scenario })!;
    expect(topology.nodes.find((n) => n.id === "loc-1")?.detailState).toBe(
      "horizon",
    );
    expect(topology.edges.find((e) => e.to === "loc-2")?.pastLockCost).toBe(3);

    const hydrated = fromShareAdventureTopology(topology);
    expect(
      hydrated.projection.edges.find((e) => e.to === "loc-2")
        ?.pastLockCostLabel,
    ).toBe("3 hours");
  });

  it("truncates over-long strings to schema caps and keeps valid output", () => {
    const scenario = makeScenario({
      clockSpec: {
        mode: "events",
        steps: 3,
        movedBy: "m".repeat(200),
        hasTravelTimes: false,
      },
    });
    scenario.locations[0]!.name = "A".repeat(120);
    scenario.locations[0]!.gatedBy = "G".repeat(120);
    scenario.locations[0]!.connectsTo = Array.from(
      { length: 10 },
      (_, i) => `Place ${i} ${"x".repeat(100)}`,
    );
    scenario.graph.nodes[0]!.title = "A".repeat(120);
    scenario.graph.shape = { id: "s", label: "S".repeat(100) };

    const topology = toShareAdventureTopology({ adventureScenario: scenario });
    expect(topology).not.toBeNull();
    expect(topology!.shapeLabel?.length).toBeLessThanOrEqual(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxShapeLabelLength,
    );
    expect(topology!.clock?.movedBy?.length).toBeLessThanOrEqual(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxMovedByLength,
    );
    expect(topology!.nodes[0]!.title.length).toBeLessThanOrEqual(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxTitleLength,
    );
    expect(topology!.nodes[0]!.connectsTo.length).toBeLessThanOrEqual(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxConnectsTo,
    );
  });

  it("cuts a long clue between words and marks the cut (#6451)", () => {
    const opensOf = (opens: string) => {
      const scenario = makeScenario();
      scenario.discoveries[0]!.opens = opens;
      const topology = toShareAdventureTopology({
        adventureScenario: scenario,
      });
      return topology!.discoveries[0]!.opens;
    };
    expect(
      opensOf(
        "The decision to broadcast Wendel’s kitchen improvements from the Wirework Tunnels booth",
      ),
    ).toBe(
      "The decision to broadcast Wendel’s kitchen improvements from the Wirework…",
    );
    // Text that fits is left alone, up to the last character.
    const fits = `${"word ".repeat(15)}ended`;
    expect(fits).toHaveLength(GENERATOR_SHARE_ADVENTURE_LIMITS.maxTitleLength);
    expect(opensOf(fits)).toBe(fits);
    // One word too long to fit still stays within the limit.
    expect(opensOf("x".repeat(200))).toBe(`${"x".repeat(79)}…`);
  });

  it("returns null for empty/legacy graphs and when topology exceeds 12 KiB", () => {
    expect(toShareAdventureTopology(null)).toBeNull();
    expect(
      toShareAdventureTopology({
        adventureGraph: { nodes: [], edges: [] },
      }),
    ).toBeNull();

    // Build an extreme multi-node topology (> 12 KiB) where 12 nodes * 8 long connectsTo + 24 long edges exceed 12,288 bytes
    const nodes = Array.from({ length: 12 }, (_, idx) => ({
      id: `loc-${idx}`,
      kind: "location" as const,
      title: `Node ${idx} ${"Q".repeat(65)}`,
      act: ((idx % 4) + 1) as 1 | 2 | 3 | 4,
      tier: (idx === 0 ? "entry" : idx === 11 ? "crucible" : "core") as
        | "entry"
        | "core"
        | "crucible",
      detailState: "detailed" as const,
      gatedBy: `Gate ${idx} ${"G".repeat(68)}`,
    }));
    const locations = nodes.map((n) => ({
      id: n.id,
      name: n.title,
      act: n.act,
      tier: n.tier,
      detailState: n.detailState,
      gatedBy: n.gatedBy,
      connectsTo: Array.from(
        { length: 8 },
        (__, j) => `Link ${j} ${"C".repeat(68)}`,
      ),
      description: "Desc",
    }));
    const edges = Array.from({ length: 24 }, (_, idx) => ({
      from: `loc-${idx % 12}`,
      to: `loc-${(idx + 1) % 12}`,
      type: "leads_to" as const,
      cost: 1,
      unit: "u".repeat(30),
    }));
    const routeEntries = edges.map((e, idx) => ({
      from: locations[idx % 12]!.name,
      to: locations[(idx + 1) % 12]!.name,
      twoWay: true,
      cost: 1,
      unit: "u".repeat(30),
      status: "closed-shortcut" as const,
      opensAt: `Trigger ${idx} ${"O".repeat(64)}`,
      gatedBy: `Lock ${idx} ${"L".repeat(68)}`,
      pastLockCost: 2,
    }));
    const oversized = makeScenario({
      clockSpec: {
        mode: "time",
        unit: "u".repeat(30),
        length: 10,
        hasTravelTimes: true,
      },
      routeSummary: {
        hasTravelTimes: true,
        unit: "u".repeat(30),
        entries: routeEntries,
      },
      overrides: {
        locations,
        graph: { nodes, edges },
        discoveries: Array.from({ length: 12 }, (_, idx) => ({
          id: `clue-${idx}`,
          title: `Clue ${idx} ${"D".repeat(68)}`,
          act: 1,
          detailState: "detailed",
          text: "Prose",
          foundAt: Array.from(
            { length: 6 },
            (__, j) => `Loc ${j} ${"F".repeat(68)}`,
          ),
          opens: `Door ${idx} ${"P".repeat(68)}`,
          involves: [],
        })),
      },
    });

    expect(
      toShareAdventureTopology({ adventureScenario: oversized }),
    ).toBeNull();
  });
});
