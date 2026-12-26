import { describe, expect, it } from "vitest";
import {
  buildAdventureBadgeView,
  buildAdventureScenarioMapLayout,
  projectAdventureScenarioMap,
  stripRenderedAdventureTables,
} from "./adventure-scenario-map";
import type { AdventureScenarioGraph } from "./adventure-scenario-graph";
import type { AdventureScenarioDocument } from "./adventure-scenario-types";

function makeScenario(
  overrides: Partial<AdventureScenarioDocument> = {},
): AdventureScenarioDocument {
  return {
    version: 1,
    prepMode: "full",
    themeId: "fantasy",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    scale: "One-Shot",
    tone: "Heroic & High Stakes",
    title: "The Sunken Belfry",
    summary: "A race before the tide-seal gives way.",
    throughline: "Break the ward before midnight.",
    lockedTruth: {
      coldOpen: "Water surges across the quay.",
      initialSituation:
        "GM_CANARY_INITIAL_SITUATION: Vael secretly flooded the pier.",
      primaryObjective: "Reach the Tide Vault.",
      hiddenTruth: "GM_CANARY_HIDDEN_TRUTH: The Archivist forged the charter.",
      villainMotive: "GM_CANARY_VILLAIN_MOTIVE: Erase the guild debt.",
      midpointTurn: "GM_CANARY_MIDPOINT_TURN: The sea-wall splits in two.",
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
        hasTravelTimes: true,
      },
      routeSummary: {
        hasTravelTimes: true,
        unit: "hours",
        entryPlace: "Ash Pier",
        climaxPlace: "Tide Vault",
        fastestRouteCost: 4,
        assumesLocksOpen: true,
        entries: [
          {
            from: "Ash Pier",
            to: "Lantern Gate",
            twoWay: true,
            cost: 2,
            unit: "hours",
            status: "open",
          },
          {
            from: "Lantern Gate",
            to: "Tide Vault",
            twoWay: false,
            cost: 2,
            unit: "hours",
            status: "locked",
            gatedBy: "Brass Tide-Key",
            pastLockCost: 3,
          },
          {
            from: "Ash Pier",
            to: "Tide Vault",
            twoWay: false,
            cost: 1,
            unit: "hours",
            status: "closed-shortcut",
            opensAt: "Lantern Gate",
          },
        ],
      },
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
        connectsTo: ["Lantern Gate", "Tide Vault"],
        description: "Collapsed timber docks.",
      },
      {
        id: "loc-1",
        name: "Lantern Gate",
        act: 2,
        tier: "core",
        detailState: "detailed",
        connectsTo: ["Ash Pier", "Tide Vault"],
        description: "A flooded watchtower.",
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
        description: "A drowned cathedral.",
      },
    ],
    npcs: [
      {
        id: "npc-0",
        name: "Warden Corin",
        act: 1,
        detailState: "detailed",
        role: "Harbour Captain",
        secret: "GM_CANARY_NPC_SECRET: Sold the spare key.",
        tactic: "GM_CANARY_NPC_TACTIC: Flood the outer lock.",
        dilemma: "GM_CANARY_NPC_DILEMMA: Save crew or cargo.",
      },
    ],
    threats: [
      {
        id: "threat-0",
        title: "Rising Tide",
        act: 2,
        detailState: "detailed",
        text: "Water climbs fast.",
      },
    ],
    discoveries: [
      {
        id: "clue-0",
        title: "Wax-Sealed Charter",
        act: 1,
        detailState: "detailed",
        text: "GM_CANARY_CLUE_PROSE: Proves Vael's signature is forged.",
        foundAt: ["Ash Pier", "Lantern Gate"],
        opens: "Tide Vault",
        involves: ["Warden Corin"],
        foreshadowsMidpoint: true,
      },
    ],
    escalationBeats: [],
    climaxSetPieces: [],
    complications: [],
    rewards: [],
    outcomes: ["Vault sealed"],
    hooks: [],
    graph: {
      shape: { id: "triangle", label: "Looping Shortcut" },
      nodes: [
        {
          id: "situation",
          kind: "situation",
          title: "The Sunken Belfry",
          act: 1,
          tier: "entry",
          detailState: "detailed",
        },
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
          detailState: "detailed",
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
          id: "npc-0",
          kind: "npc",
          title: "Warden Corin",
          act: 1,
          tier: "entry",
          detailState: "detailed",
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
          label: "2 hours",
          cost: 2,
          unit: "hours",
          routeStatus: "open",
        },
        {
          from: "loc-1",
          to: "loc-0",
          type: "leads_to",
          label: "2 hours",
          cost: 2,
          unit: "hours",
          routeStatus: "open",
        },
        {
          from: "loc-1",
          to: "loc-2",
          type: "leads_to",
          label: "2 hours · locked",
          cost: 2,
          unit: "hours",
          routeStatus: "locked",
        },
        {
          from: "loc-0",
          to: "loc-2",
          type: "leads_to",
          label: "1 hour",
          cost: 1,
          unit: "hours",
          routeStatus: "closed-shortcut",
        },
        { from: "loc-0", to: "npc-0", type: "leads_to", label: "operates at" },
        {
          from: "loc-2",
          to: "outcome-0",
          type: "resolves_to",
          label: "resolves",
        },
      ],
    },
    playUpdates: [],
    ...overrides,
  };
}

describe("adventure-scenario-map (#6421)", () => {
  it("projects location-only allowlist and excludes every GM spoiler canary", () => {
    const scenario = makeScenario({
      locations: [
        ...makeScenario().locations,
        {
          id: "loc-3",
          name: "Outer Reef",
          act: 4,
          tier: "core",
          detailState: "horizon",
          gatedBy: "Pilot Signal",
          connectsTo: ["Tide Vault"],
          description: "Horizon sketch",
          horizon: {
            hook: "GM_CANARY_HORIZON_HOOK",
            stakes: "GM_CANARY_HORIZON_STAKES",
            factionOwner: "GM_CANARY_HORIZON_FACTION",
          },
        },
      ],
      graph: {
        ...makeScenario().graph,
        nodes: [
          ...makeScenario().graph.nodes,
          {
            id: "loc-3",
            kind: "location",
            title: "Outer Reef",
            act: 4,
            tier: "core",
            detailState: "horizon",
            gatedBy: "Pilot Signal",
            horizon: {
              hook: "GM_CANARY_HORIZON_HOOK",
              stakes: "GM_CANARY_HORIZON_STAKES",
              factionOwner: "GM_CANARY_HORIZON_FACTION",
            },
          },
        ],
      },
    });

    const projection = projectAdventureScenarioMap({
      adventureScenario: scenario,
    })!;
    const badges = buildAdventureBadgeView({ adventureScenario: scenario })!;
    const serialized = JSON.stringify({ projection, badges });

    expect(projection.nodes.map((n) => n.id)).toEqual([
      "loc-0",
      "loc-1",
      "loc-2",
      "loc-3",
    ]);
    expect(projection.shapeLabel).toBe("Looping Shortcut");
    expect(projection.edges).toHaveLength(3);
    expect(projection.edges[0]).toMatchObject({
      from: "loc-0",
      to: "loc-1",
      twoWay: true,
      cost: 2,
      unit: "hours",
      costBadge: "2 hours",
      costLabel: "2 hours",
    });
    expect(projection.edges[1]).toMatchObject({
      status: "locked",
      gatedBy: "Brass Tide-Key",
      pastLockCostLabel: "3 hours",
    });
    expect(projection.edges[2]).toMatchObject({
      status: "closed-shortcut",
      opensAt: "Lantern Gate",
    });

    for (const canary of [
      "GM_CANARY_INITIAL_SITUATION",
      "GM_CANARY_HIDDEN_TRUTH",
      "GM_CANARY_VILLAIN_MOTIVE",
      "GM_CANARY_MIDPOINT_TURN",
      "GM_CANARY_NPC_SECRET",
      "GM_CANARY_NPC_TACTIC",
      "GM_CANARY_NPC_DILEMMA",
      "GM_CANARY_CLUE_PROSE",
      "GM_CANARY_OUTCOME_NODE",
      "GM_CANARY_HORIZON_HOOK",
      "GM_CANARY_HORIZON_STAKES",
      "GM_CANARY_HORIZON_FACTION",
      "Warden Corin",
      "midpointCost",
      "foreshadowsMidpoint",
    ]) {
      expect(serialized).not.toContain(canary);
    }
  });

  it("handles all 5 clock modes for travel-cost gating and clock badge fields", () => {
    // Case 1: Ordinary time clock
    const case1 = makeScenario();
    expect(
      projectAdventureScenarioMap({ adventureScenario: case1 })!.hasTravelTimes,
    ).toBe(true);
    expect(
      buildAdventureBadgeView({ adventureScenario: case1 })!.clock,
    ).toEqual({
      mode: "time",
      modeLabel: "Time",
      lengthLabel: "8 hours",
      fastestRouteLabel: "4 hours",
      spareBudgetLabel: "4 hours",
      delayCostLabel: "1 hour",
    });

    // Case 2: Custom stage unit + unitLasts + fractional edge cost
    const case2 = makeScenario();
    case2.lockedTruth.clockSpec = {
      mode: "time",
      unit: "stages",
      length: 3,
      unitLasts: "about two hours",
      fastestRouteCost: 1.5,
      spareBudget: 1.5,
      delayCost: 0.5,
      midpointCost: 1,
      hasTravelTimes: true,
    };
    case2.lockedTruth.routeSummary = {
      hasTravelTimes: true,
      unit: "stages",
      entries: [
        {
          from: "Ash Pier",
          to: "Lantern Gate",
          twoWay: true,
          cost: 0.75,
          unit: "stages",
          status: "open",
        },
      ],
    };
    const proj2 = projectAdventureScenarioMap({ adventureScenario: case2 })!;
    expect(proj2.edges[0]).toMatchObject({
      cost: 0.75,
      unit: "stages",
      costBadge: "0.75 stages",
      costLabel: "three quarters of a stage",
    });
    expect(
      buildAdventureBadgeView({ adventureScenario: case2 })!.clock,
    ).toEqual({
      mode: "time",
      modeLabel: "Time",
      lengthLabel: "3 stages (about two hours each)",
      fastestRouteLabel: "1.5 stages",
      spareBudgetLabel: "1.5 stages",
      delayCostLabel: "half a stage",
    });

    // Case 3: Single-settlement local clock (no travel times)
    const case3 = makeScenario();
    case3.lockedTruth.clockSpec = {
      mode: "time",
      unit: "days",
      length: 6,
      local: true,
      spareBudget: 6,
      delayCost: 1,
      hasTravelTimes: false,
    };
    case3.lockedTruth.routeSummary = {
      hasTravelTimes: false,
      entries: [
        { from: "Ash Pier", to: "Lantern Gate", twoWay: true, status: "open" },
      ],
    };
    const proj3 = projectAdventureScenarioMap({ adventureScenario: case3 })!;
    expect(proj3.hasTravelTimes).toBe(false);
    expect(
      proj3.edges.every(
        (e) => e.cost === undefined && e.costBadge === undefined,
      ),
    ).toBe(true);
    const badge3 = buildAdventureBadgeView({
      adventureScenario: case3,
    })!.clock!;
    expect(badge3.mode).toBe("local");
    expect(badge3.modeLabel).toBe("Local");
    expect(badge3.fastestRouteLabel).toBeUndefined();
    expect(badge3.spareBudgetLabel).toBe("6 days");

    // Case 4: Event-driven clock (#6345)
    const case4 = makeScenario();
    case4.lockedTruth.clockSpec = {
      mode: "events",
      steps: 3,
      movedBy: "a bell cracks",
      hasTravelTimes: false,
    };
    case4.lockedTruth.routeSummary = {
      hasTravelTimes: false,
      entries: [
        { from: "Ash Pier", to: "Lantern Gate", twoWay: true, status: "open" },
      ],
    };
    const proj4 = projectAdventureScenarioMap({ adventureScenario: case4 })!;
    expect(proj4.hasTravelTimes).toBe(false);
    expect(proj4.edges.every((e) => e.costBadge === undefined)).toBe(true);
    expect(
      buildAdventureBadgeView({ adventureScenario: case4 })!.clock,
    ).toEqual({
      mode: "events",
      modeLabel: "Events",
      stepsLabel: "3 steps",
      trigger: "a bell cracks",
      note: "No travel cost",
    });

    // Case 5: Unclocked
    const case5 = makeScenario();
    case5.lockedTruth.clockSpec = undefined;
    case5.lockedTruth.routeSummary = {
      hasTravelTimes: false,
      entries: [
        { from: "Ash Pier", to: "Lantern Gate", twoWay: true, status: "open" },
      ],
    };
    const proj5 = projectAdventureScenarioMap({ adventureScenario: case5 })!;
    expect(proj5.hasTravelTimes).toBe(false);
    expect(proj5.edges.every((e) => e.costBadge === undefined)).toBe(true);
    expect(
      buildAdventureBadgeView({ adventureScenario: case5 })!.clock,
    ).toBeNull();
  });

  it("supports legacy adventureGraph-only fallback and rejects malformed edge costs", () => {
    const legacyGraph: AdventureScenarioGraph = {
      nodes: [
        {
          id: "loc-0",
          kind: "location",
          title: "Dock",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          isEntry: true,
        },
        {
          id: "loc-1",
          kind: "location",
          title: "Tower",
          act: 2,
          tier: "crucible",
          detailState: "detailed",
          isCrucible: true,
        },
        {
          id: "loc-2",
          kind: "location",
          title: "Annex",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
      ],
      edges: [
        {
          from: "loc-0",
          to: "loc-1",
          type: "leads_to",
          cost: 2,
          unit: "watches",
        },
        {
          from: "loc-1",
          to: "loc-0",
          type: "leads_to",
          cost: 2,
          unit: "watches",
        },
        {
          from: "loc-0",
          to: "loc-2",
          type: "leads_to",
          cost: Number.NaN,
          unit: "",
        },
      ],
    };

    const proj = projectAdventureScenarioMap({ adventureGraph: legacyGraph })!;
    expect(proj.hasTravelTimes).toBe(true);
    expect(proj.edges[0]).toMatchObject({
      twoWay: true,
      cost: 2,
      unit: "watches",
      costBadge: "2 watches",
    });
    expect(proj.edges[1].cost).toBeUndefined();
    expect(proj.edges[1].costBadge).toBeUndefined();
    expect(buildAdventureBadgeView({ adventureGraph: legacyGraph })).toBeNull();
  });

  it("lays out Act columns cleanly and falls back to BFS when all locations share one Act", () => {
    const actLayout = buildAdventureScenarioMapLayout(
      projectAdventureScenarioMap({ adventureScenario: makeScenario() })!,
    );
    expect(actLayout.usedBfsFallback).toBe(false);
    expect(actLayout.columns.map((c) => c.label)).toEqual([
      "Act 1",
      "Act 2",
      "Act 3",
    ]);

    const sameAct = makeScenario();
    sameAct.graph.nodes = sameAct.graph.nodes.map((n) => ({ ...n, act: 1 }));
    sameAct.locations = sameAct.locations.map((l) => ({ ...l, act: 1 }));
    const bfsLayout = buildAdventureScenarioMapLayout(
      projectAdventureScenarioMap({ adventureScenario: sameAct })!,
    );
    expect(bfsLayout.usedBfsFallback).toBe(true);
    expect(bfsLayout.columns.map((c) => c.label)).toEqual([
      "Stage 1",
      "Stage 2",
    ]);
    // Non-overlapping coordinates
    const coords = new Set(bfsLayout.nodes.map((n) => `${n.x},${n.y}`));
    expect(coords.size).toBe(bfsLayout.nodes.length);
  });

  it("returns null for empty or location-less graphs", () => {
    expect(projectAdventureScenarioMap(undefined)).toBeNull();
    expect(
      projectAdventureScenarioMap({ adventureGraph: { nodes: [], edges: [] } }),
    ).toBeNull();
    expect(
      projectAdventureScenarioMap({
        adventureGraph: {
          nodes: [
            {
              id: "npc-0",
              kind: "npc",
              title: "Mara",
              act: 1,
              tier: "core",
              detailState: "detailed",
            },
          ],
          edges: [],
        },
      }),
    ).toBeNull();
  });

  it("strips only replaced Clock, Routes, and Discovery tables while preserving other tables and prose", () => {
    const md = [
      "## Primary Objective & Pressure",
      "Reach the vault before midnight.",
      "",
      "| Clock | Value |",
      "|---|---|",
      "| Mode | Time |",
      "| Length | 8 hours |",
      "",
      "| From | To | Dir | Cost | Status |",
      "|---|---|---|---|---|",
      "| Ash Pier | Lantern Gate | ↔ | 2 hours | Open |",
      "",
      "*Fastest route from Ash Pier to Tide Vault: 4 hours.*",
      "",
      "| Discovery | Found at | Opens |",
      "|---|---|---|",
      "| Wax-Sealed Charter | Ash Pier | Tide Vault |",
      "",
      "| Loot | Roll |",
      "|---|---|",
      "| Compass | 1-2 |",
    ].join("\n");

    const stripped = stripRenderedAdventureTables(md, {
      clock: true,
      routes: true,
      discoveries: true,
    });
    expect(stripped).toContain("Reach the vault before midnight.");
    expect(stripped).toContain("| Loot | Roll |");
    expect(stripped).not.toContain("| Clock | Value |");
    expect(stripped).not.toContain("| From | To | Dir |");
    expect(stripped).not.toContain("*Fastest route");
    expect(stripped).not.toContain("| Discovery | Found at | Opens |");
  });
});
