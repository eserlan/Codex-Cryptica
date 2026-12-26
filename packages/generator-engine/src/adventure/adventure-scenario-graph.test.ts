import { describe, expect, it } from "vitest";
import { resolveAdventureScaleProfile } from "./adventure-scale";
import {
  analyzeScenarioGraph,
  buildScenarioGraphFromMarkdown,
  buildScenarioGraphFromStages,
  type AdventureScenarioGraph,
} from "./adventure-scenario-graph";
import type { PublicGeneratorOutput } from "../public-generator-types";

describe("analyzeScenarioGraph", () => {
  it("passes a branching multi-path graph with lock-before-key satisfied and 3-actor opposition web", () => {
    const shortArc = resolveAdventureScaleProfile("Short Arc (2-3 Sessions)");
    const graph: AdventureScenarioGraph = {
      nodes: [
        {
          id: "situation",
          kind: "situation",
          title: "The Sundering of Bellwatch",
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
          title: "Sunken Observatory",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
        {
          id: "loc-2",
          kind: "location",
          title: "Glass Foundry",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
        {
          id: "loc-3",
          kind: "location",
          title: "Vault of Tides",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
          gatedBy: "Tide-Gate Cipher",
          isCrucible: true,
        },
        {
          id: "npc-0",
          kind: "npc",
          title: "Captain Vael",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          agenda: "Seize the vault",
        },
        {
          id: "npc-1",
          kind: "npc",
          title: "Magister Orla",
          act: 2,
          tier: "core",
          detailState: "detailed",
          agenda: "Seal the breach",
        },
        {
          id: "npc-2",
          kind: "npc",
          title: "Broker Tovin",
          act: 2,
          tier: "core",
          detailState: "detailed",
          agenda: "Auction the cipher",
        },
        {
          id: "clue-0",
          kind: "clue",
          title: "Tide-Gate Cipher",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
        {
          id: "outcome-0",
          kind: "outcome",
          title: "The Breach Is Sealed",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
        },
      ],
      edges: [
        { from: "situation", to: "loc-0", type: "leads_to" },
        { from: "loc-0", to: "loc-1", type: "leads_to" },
        { from: "loc-0", to: "loc-2", type: "leads_to" },
        { from: "loc-1", to: "loc-3", type: "leads_to" },
        { from: "loc-2", to: "loc-3", type: "leads_to" },
        { from: "loc-1", to: "clue-0", type: "holds_clue" },
        { from: "loc-3", to: "clue-0", type: "requires" },
        { from: "clue-0", to: "loc-3", type: "leads_to" },
        { from: "loc-0", to: "npc-0", type: "leads_to" },
        { from: "loc-1", to: "npc-1", type: "leads_to" },
        { from: "loc-2", to: "npc-2", type: "leads_to" },
        { from: "npc-0", to: "npc-1", type: "opposes" },
        { from: "npc-1", to: "npc-2", type: "opposes" },
        { from: "loc-3", to: "outcome-0", type: "resolves_to" },
      ],
    };

    const analysis = analyzeScenarioGraph(graph, shortArc);
    expect(analysis.hard).toEqual([]);
    expect(analysis.soft).toEqual([]);
    expect(analysis.unreachableNodeIds).toEqual([]);
    expect(analysis.softlockCycles).toEqual([]);
    expect(analysis.hasOppositionTriangleOrChain).toBe(true);
    expect(analysis.distinctAgendas).toHaveLength(3);
  });

  it("rejects graphs where all entry locations are gated", () => {
    const graph: AdventureScenarioGraph = {
      nodes: [
        {
          id: "situation",
          kind: "situation",
          title: "Locked Gate",
          act: 1,
          tier: "entry",
          detailState: "detailed",
        },
        {
          id: "loc-0",
          kind: "location",
          title: "Sealed Keep",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          isEntry: true,
          gatedBy: "Silver Signet",
        },
      ],
      edges: [{ from: "situation", to: "loc-0", type: "leads_to" }],
    };

    const analysis = analyzeScenarioGraph(graph);
    expect(analysis.hard.some((h) => /entry/i.test(h))).toBe(true);
  });

  it("detects G \\ {L} lock-before-key softlock when key clue is inside gated location", () => {
    const graph: AdventureScenarioGraph = {
      nodes: [
        {
          id: "situation",
          kind: "situation",
          title: "Softlock Test",
          act: 1,
          tier: "entry",
          detailState: "detailed",
        },
        {
          id: "loc-0",
          kind: "location",
          title: "Harbour Pier",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          isEntry: true,
        },
        {
          id: "loc-1",
          kind: "location",
          title: "Inner Vault",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
          gatedBy: "Vault Key",
          isCrucible: true,
        },
        {
          id: "clue-0",
          kind: "clue",
          title: "Vault Key",
          act: 3,
          tier: "core",
          detailState: "detailed",
        },
      ],
      edges: [
        { from: "situation", to: "loc-0", type: "leads_to" },
        { from: "loc-0", to: "loc-1", type: "leads_to" },
        // Key clue is stored INSIDE the vault that requires it!
        { from: "loc-1", to: "clue-0", type: "holds_clue" },
        { from: "loc-1", to: "clue-0", type: "requires" },
      ],
    };

    const analysis = analyzeScenarioGraph(graph);
    expect(analysis.softlockCycles.length).toBeGreaterThan(0);
    expect(analysis.hard.some((h) => /softlock|key-behind-lock/i.test(h))).toBe(
      true,
    );
  });

  it("flags single-path Crucible bottlenecks and insufficient faction opposition in Short Arc", () => {
    const shortArc = resolveAdventureScaleProfile("Short Arc (2-3 Sessions)");
    const graph: AdventureScenarioGraph = {
      nodes: [
        {
          id: "situation",
          kind: "situation",
          title: "Linear Chain",
          act: 1,
          tier: "entry",
          detailState: "detailed",
        },
        {
          id: "loc-0",
          kind: "location",
          title: "Outer Gate",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          isEntry: true,
        },
        {
          id: "loc-1",
          kind: "location",
          title: "Narrow Bridge",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
        {
          id: "loc-2",
          kind: "location",
          title: "Sanctum Heart",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
          isCrucible: true,
        },
        {
          id: "npc-0",
          kind: "npc",
          title: "Warden A",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          agenda: "Hold gate",
        },
        {
          id: "npc-1",
          kind: "npc",
          title: "Warden B",
          act: 2,
          tier: "core",
          detailState: "detailed",
          agenda: "Hold gate",
        },
      ],
      edges: [
        { from: "situation", to: "loc-0", type: "leads_to" },
        { from: "loc-0", to: "loc-1", type: "leads_to" },
        { from: "loc-1", to: "loc-2", type: "leads_to" },
        { from: "loc-0", to: "npc-0", type: "leads_to" },
        { from: "loc-1", to: "npc-1", type: "leads_to" },
      ],
    };

    const analysis = analyzeScenarioGraph(graph, shortArc);
    expect(
      analysis.hard.some((h) => h.includes('opening "Sanctum Heart"')),
    ).toBe(true);
    expect(
      analysis.hard.some((h) =>
        h.includes('"Narrow Bridge" is a single-point-of-failure chokepoint'),
      ),
    ).toBe(true);
    expect(analysis.chokepointLocationIds).toContain("loc-1");
    expect(analysis.hasOppositionTriangleOrChain).toBe(false);
    expect(analysis.hard.some((h) => /agenda|oppos/i.test(h))).toBe(true);

    const legacyAnalysis = analyzeScenarioGraph(graph, shortArc, {
      requireOppositionWeb: false,
    });
    expect(legacyAnalysis.soft.some((s) => /agenda|oppos/i.test(s))).toBe(true);
    expect(legacyAnalysis.hard.some((h) => /agenda|oppos/i.test(h))).toBe(
      false,
    );
  });

  it("rejects duplicate agendas or missing opposition web as hard errors unless disabled", () => {
    const shortArc = resolveAdventureScaleProfile("Short Arc (2-3 Sessions)");
    const oneShot = resolveAdventureScaleProfile("One-Shot (Single Session)");
    const graph: AdventureScenarioGraph = {
      nodes: [
        {
          id: "situation",
          kind: "situation",
          title: "Faction Test",
          act: 1,
          tier: "entry",
          detailState: "detailed",
        },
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
          id: "npc-0",
          kind: "npc",
          title: "Broker A",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          agenda: "Control the dock",
        },
        {
          id: "npc-1",
          kind: "npc",
          title: "Broker B",
          act: 2,
          tier: "core",
          detailState: "detailed",
          agenda: "Control the dock",
        },
        {
          id: "npc-2",
          kind: "npc",
          title: "Broker C",
          act: 2,
          tier: "core",
          detailState: "detailed",
          agenda: "Burn the dock",
        },
      ],
      edges: [
        { from: "situation", to: "loc-0", type: "leads_to" },
        { from: "loc-0", to: "npc-0", type: "leads_to" },
        { from: "loc-0", to: "npc-1", type: "leads_to" },
        { from: "loc-0", to: "npc-2", type: "leads_to" },
        { from: "npc-0", to: "npc-1", type: "opposes" },
      ],
    };

    const shortAnalysis = analyzeScenarioGraph(graph, shortArc);
    expect(shortAnalysis.hard.some((h) => /agendas/i.test(h))).toBe(true);
    expect(
      shortAnalysis.hard.some((h) => /3-actor faction opposition web/i.test(h)),
    ).toBe(true);

    const noEdgesOneShot: AdventureScenarioGraph = {
      nodes: graph.nodes.slice(0, 4),
      edges: graph.edges.slice(0, 3),
    };
    const oneShotAnalysis = analyzeScenarioGraph(noEdgesOneShot, oneShot);
    expect(oneShotAnalysis.hard.some((h) => /agendas/i.test(h))).toBe(true);
    expect(
      oneShotAnalysis.hard.some((h) => /at least one "opposes"/i.test(h)),
    ).toBe(true);
    expect(
      analyzeScenarioGraph(noEdgesOneShot, oneShot, {
        requireOppositionWeb: false,
      }).hard,
    ).toEqual([]);
  });

  it("downgrades separate rivalry pairs to soft only when allowSeparateRivalryPairs is true, while keeping isolated pairs, zero edges, and agenda gaps hard", () => {
    const shortArc = resolveAdventureScaleProfile("Short Arc (2-3 Sessions)");
    const baseNodes: AdventureScenarioGraph["nodes"] = [
      {
        id: "situation",
        kind: "situation",
        title: "Rivalry Web",
        act: 1,
        tier: "entry",
        detailState: "detailed",
      },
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
        id: "npc-0",
        kind: "npc",
        title: "Broker A",
        act: 1,
        tier: "entry",
        detailState: "detailed",
        agenda: "Agenda A",
      },
      {
        id: "npc-1",
        kind: "npc",
        title: "Broker B",
        act: 2,
        tier: "core",
        detailState: "detailed",
        agenda: "Agenda B",
      },
      {
        id: "npc-2",
        kind: "npc",
        title: "Broker C",
        act: 2,
        tier: "core",
        detailState: "detailed",
        agenda: "Agenda C",
      },
      {
        id: "npc-3",
        kind: "npc",
        title: "Broker D",
        act: 3,
        tier: "core",
        detailState: "detailed",
        agenda: "Agenda D",
      },
    ];
    const baseEdges: AdventureScenarioGraph["edges"] = [
      { from: "situation", to: "loc-0", type: "leads_to" },
      { from: "loc-0", to: "npc-0", type: "leads_to" },
      { from: "loc-0", to: "npc-1", type: "leads_to" },
      { from: "loc-0", to: "npc-2", type: "leads_to" },
      { from: "loc-0", to: "npc-3", type: "leads_to" },
    ];

    const twoPairsGraph: AdventureScenarioGraph = {
      nodes: baseNodes,
      edges: [
        ...baseEdges,
        { from: "npc-0", to: "npc-1", type: "opposes" },
        { from: "npc-2", to: "npc-3", type: "opposes" },
      ],
    };
    const defaultResult = analyzeScenarioGraph(twoPairsGraph, shortArc);
    expect(
      defaultResult.hard.some((h) => /3-actor faction opposition web/i.test(h)),
    ).toBe(true);

    const allowedResult = analyzeScenarioGraph(twoPairsGraph, shortArc, {
      allowSeparateRivalryPairs: true,
    });
    expect(allowedResult.hard).toEqual([]);
    expect(
      allowedResult.soft.some((s) => /3-actor faction opposition web/i.test(s)),
    ).toBe(true);

    const singlePairGraph: AdventureScenarioGraph = {
      nodes: baseNodes,
      edges: [...baseEdges, { from: "npc-0", to: "npc-1", type: "opposes" }],
    };
    const singlePairAllowed = analyzeScenarioGraph(singlePairGraph, shortArc, {
      allowSeparateRivalryPairs: true,
    });
    expect(
      singlePairAllowed.hard.some((h) =>
        /3-actor faction opposition web/i.test(h),
      ),
    ).toBe(true);

    const noOpposesGraph: AdventureScenarioGraph = {
      nodes: baseNodes,
      edges: baseEdges,
    };
    const noOpposesAllowed = analyzeScenarioGraph(noOpposesGraph, shortArc, {
      allowSeparateRivalryPairs: true,
    });
    expect(
      noOpposesAllowed.hard.some((h) =>
        /3-actor faction opposition web/i.test(h),
      ),
    ).toBe(true);
  });

  it("rejects fake Crucible redundancy from multiple clues at one location or behind a bottleneck", () => {
    // Graph A: sole entry has direct edge + clue to Crucible; loc-1 is a dead end.
    const sameOriginGraph: AdventureScenarioGraph = {
      nodes: [
        {
          id: "situation",
          kind: "situation",
          title: "Same Origin Test",
          act: 1,
          tier: "entry",
          detailState: "detailed",
        },
        {
          id: "loc-0",
          kind: "location",
          title: "Entry Hall",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          isEntry: true,
        },
        {
          id: "loc-1",
          kind: "location",
          title: "Unused Wing",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
        {
          id: "loc-2",
          kind: "location",
          title: "Inner Sanctum",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
          isCrucible: true,
        },
        {
          id: "clue-0",
          kind: "clue",
          title: "Sanctum Map",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
      ],
      edges: [
        { from: "situation", to: "loc-0", type: "leads_to" },
        { from: "loc-0", to: "loc-1", type: "leads_to" },
        { from: "loc-0", to: "loc-2", type: "leads_to" },
        { from: "loc-0", to: "clue-0", type: "holds_clue" },
        { from: "clue-0", to: "loc-2", type: "leads_to" },
      ],
    };

    const sameOriginAnalysis = analyzeScenarioGraph(sameOriginGraph);
    expect(
      sameOriginAnalysis.hard.some((h) =>
        h.includes('opening "Inner Sanctum"'),
      ),
    ).toBe(true);

    // Graph B: downstream diamond after single bottleneck loc-1.
    const bottleneckDiamond: AdventureScenarioGraph = {
      nodes: [
        sameOriginGraph.nodes[0]!,
        sameOriginGraph.nodes[1]!,
        {
          id: "loc-1",
          kind: "location",
          title: "Toll Bridge",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
        {
          id: "loc-2",
          kind: "location",
          title: "East Causeway",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
        {
          id: "loc-3",
          kind: "location",
          title: "West Sluice",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
        {
          id: "loc-4",
          kind: "location",
          title: "Sunken Keep",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
          isCrucible: true,
        },
      ],
      edges: [
        { from: "situation", to: "loc-0", type: "leads_to" },
        { from: "loc-0", to: "loc-1", type: "leads_to" },
        { from: "loc-1", to: "loc-2", type: "leads_to" },
        { from: "loc-1", to: "loc-3", type: "leads_to" },
        { from: "loc-2", to: "loc-4", type: "leads_to" },
        { from: "loc-3", to: "loc-4", type: "leads_to" },
      ],
    };

    const diamondAnalysis = analyzeScenarioGraph(bottleneckDiamond);
    expect(diamondAnalysis.chokepointLocationIds).toContain("loc-1");
    expect(diamondAnalysis.hard.some((h) => h.includes('"Toll Bridge"'))).toBe(
      true,
    );
    expect(
      diamondAnalysis.hard.some((h) => h.includes('opening "Sunken Keep"')),
    ).toBe(true);
  });

  it("accepts two independent Crucible routes when a second location supplies a clue bypass", () => {
    const graph: AdventureScenarioGraph = {
      nodes: [
        {
          id: "situation",
          kind: "situation",
          title: "Bypass Test",
          act: 1,
          tier: "entry",
          detailState: "detailed",
        },
        {
          id: "loc-0",
          kind: "location",
          title: "Entry Plaza",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          isEntry: true,
        },
        {
          id: "loc-1",
          kind: "location",
          title: "Archive Annex",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
        {
          id: "loc-2",
          kind: "location",
          title: "High Vault",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
          isCrucible: true,
        },
        {
          id: "clue-0",
          kind: "clue",
          title: "Service Shaft Blueprint",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
      ],
      edges: [
        { from: "situation", to: "loc-0", type: "leads_to" },
        { from: "loc-0", to: "loc-2", type: "leads_to" },
        { from: "loc-0", to: "loc-1", type: "leads_to" },
        { from: "loc-1", to: "clue-0", type: "holds_clue" },
        { from: "clue-0", to: "loc-2", type: "leads_to" },
      ],
    };

    const analysis = analyzeScenarioGraph(graph);
    expect(analysis.hard).toEqual([]);
    expect(analysis.chokepointLocationIds).toEqual([]);
  });
});

describe("buildScenarioGraphFromStages & Phase 2 metadata", () => {
  it("preserves act, tier, and detailState metadata on built nodes", () => {
    const campaign = resolveAdventureScaleProfile(
      "Campaign Arc (4-6 Sessions)",
    );
    const graph = buildScenarioGraphFromStages(
      { title: "Skyfall Compact" },
      {
        keyLocations: [
          {
            name: "Dock Seven",
            isEntry: true,
            connectsTo: ["Cloud Bastion"],
          },
          {
            name: "Cloud Bastion",
            act: 4,
            connectsTo: [],
          },
        ],
        npcs: [
          {
            name: "Admiral Kess",
            operatesAt: "Dock Seven",
            opposes: "Broker Vane",
            agenda: "Lock down the skyway",
          },
          {
            name: "Broker Vane",
            operatesAt: "Cloud Bastion",
            opposes: "Admiral Kess",
            agenda: "Sell the fleet codes",
          },
        ],
      },
      {
        discoveries: [
          {
            title: "Encrypted Signal",
            foundAt: ["Dock Seven"],
            opens: "Cloud Bastion",
          },
        ],
        climaxSetPieces: [
          { title: "Storm Spire Duel", location: "Cloud Bastion" },
        ],
        outcomes: [{ title: "Skyway Freed", involves: ["Cloud Bastion"] }],
      },
      campaign,
    );

    const dock = graph.nodes.find((n) => n.title === "Dock Seven");
    const bastion = graph.nodes.find((n) => n.title === "Cloud Bastion");
    expect(dock).toMatchObject({
      act: 1,
      tier: "entry",
      detailState: "detailed",
    });
    expect(bastion).toMatchObject({
      act: 4,
      tier: "crucible",
      detailState: "detailed",
    });
    expect(
      graph.edges.some(
        (e) => e.type === "opposes" && e.from === "npc-0" && e.to === "npc-1",
      ),
    ).toBe(true);
  });

  it("infers semantic edges from legacy Markdown without adventureGraph", () => {
    const legacy: PublicGeneratorOutput = {
      type: "note",
      kind: "adventure",
      title: "The Salt-Toll Affidavit",
      content: `## Initial Situation
Curfew falls over The Weeping Salt-Bazaar.

## Key Locations
- **The Weeping Salt-Bazaar**: A tiered marketplace.
  - **Connections:** Leads to The Sunken Wharf.
- **The Sunken Wharf**: A flooded dock.

## Important NPCs & Factions
- **Magistrate Varos**: Chief inquisitor
  - **Relation:** Hunts smugglers at The Sunken Wharf.

## Threats & Antagonists
- Inquisitors patrol The Weeping Salt-Bazaar.

## Clues, Secrets & Discoveries
- A manifest at The Sunken Wharf opens a path past the guard.`,
      lore: `### Possible Outcomes
- The affidavit is delivered from The Sunken Wharf.`,
      labels: ["adventure"],
      status: "active",
    };

    const graph = buildScenarioGraphFromMarkdown(legacy);
    const wharf = graph.nodes.find((n) => n.title === "The Sunken Wharf");
    const varos = graph.nodes.find((n) => n.title === "Magistrate Varos");
    const clue = graph.nodes.find((n) => n.kind === "clue");
    expect(wharf).toBeDefined();
    expect(varos).toBeDefined();
    expect(clue).toBeDefined();
    expect(
      graph.edges.some(
        (e) =>
          e.from === wharf!.id && e.to === varos!.id && e.type === "leads_to",
      ),
    ).toBe(true);
    expect(
      graph.edges.some(
        (e) =>
          e.from === wharf!.id && e.to === clue!.id && e.type === "holds_clue",
      ),
    ).toBe(true);
  });

  it("wires reachable NPC gate keys via leverage or gatedBy and unlocks the gated location", () => {
    const graph = buildScenarioGraphFromStages(
      { title: "The Harbor Bribe" },
      {
        keyLocations: [
          {
            name: "Ash Pier",
            isEntry: true,
            connectsTo: ["Vault of Tides"],
          },
          {
            name: "Vault of Tides",
            gatedBy: "Tide-Gate Pass",
            connectsTo: [],
          },
        ],
        npcs: [
          {
            name: "Captain Vael",
            operatesAt: "Ash Pier",
            opposes: "Broker Tovin",
            agenda: "Sell harbor passes",
            leverage: "Holds the Tide-Gate Pass to unlock Vault of Tides",
          },
          {
            name: "Broker Tovin",
            operatesAt: "Vault of Tides",
            opposes: "Captain Vael",
            agenda: "Control the vault",
          },
        ],
      },
      {
        discoveries: [
          {
            title: "Dock Rumor",
            foundAt: ["Ash Pier"],
            opens: "Captain Vael",
          },
        ],
        climaxSetPieces: [
          { title: "Vault Showdown", location: "Vault of Tides" },
        ],
        outcomes: [{ title: "Vault Opened", involves: ["Vault of Tides"] }],
      },
    );

    expect(
      graph.edges.some(
        (e) => e.from === "loc-1" && e.to === "npc-0" && e.type === "requires",
      ),
    ).toBe(true);

    const analysis = analyzeScenarioGraph(graph);
    expect(analysis.hard).toEqual([]);
    expect(analysis.unreachableNodeIds).toEqual([]);
    expect(analysis.softlockCycles).toEqual([]);
  });

  it("rejects actor-key softlocks when the key NPC operates inside the gated location", () => {
    const graph = buildScenarioGraphFromStages(
      { title: "Locked Inside" },
      {
        keyLocations: [
          {
            name: "Ash Pier",
            isEntry: true,
            connectsTo: ["Vault of Tides"],
          },
          {
            name: "Vault of Tides",
            gatedBy: "Broker Tovin",
            connectsTo: [],
          },
        ],
        npcs: [
          {
            name: "Broker Tovin",
            operatesAt: "Vault of Tides",
            agenda: "Hold the vault",
          },
        ],
      },
      {
        discoveries: [],
        climaxSetPieces: [
          { title: "Vault Showdown", location: "Vault of Tides" },
        ],
        outcomes: [{ title: "Vault Opened", involves: ["Vault of Tides"] }],
      },
    );

    const analysis = analyzeScenarioGraph(graph);
    expect(analysis.softlockCycles.length).toBeGreaterThan(0);
    expect(analysis.hard.some((h) => /softlock|key-behind-lock/i.test(h))).toBe(
      true,
    );
    expect(analysis.unreachableNodeIds).toContain("loc-1");
  });

  it("does not treat a possessive item gate (e.g. 'Captain Vael's Seal') as satisfied by the NPC alone", () => {
    const graph = buildScenarioGraphFromStages(
      { title: "Possessive Gate" },
      {
        keyLocations: [
          {
            name: "Ash Pier",
            isEntry: true,
            connectsTo: ["Vault of Tides"],
          },
          {
            name: "Vault of Tides",
            gatedBy: "Captain Vael's Seal",
            connectsTo: [],
          },
        ],
        npcs: [
          {
            name: "Captain Vael",
            operatesAt: "Ash Pier",
            agenda: "Protect the harbor",
            leverage: "Needs naval backing",
          },
        ],
      },
      {
        discoveries: [
          {
            title: "Captain Vael's Seal",
            foundAt: ["Vault of Tides"],
            opens: "Vault of Tides",
          },
        ],
        climaxSetPieces: [
          { title: "Vault Showdown", location: "Vault of Tides" },
        ],
        outcomes: [{ title: "Vault Opened", involves: ["Vault of Tides"] }],
      },
    );

    const analysis = analyzeScenarioGraph(graph);
    expect(analysis.softlockCycles.length).toBeGreaterThan(0);
    expect(analysis.unreachableNodeIds).toContain("loc-1");
  });

  it("evaluates an NPC named in gatedBy via their reachable operatesAt base in analyzeScenarioGraph", () => {
    const graph: AdventureScenarioGraph = {
      nodes: [
        {
          id: "situation",
          kind: "situation",
          title: "Direct Actor Gate",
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
          title: "Vault of Tides",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
          gatedBy: "Captain Vael",
          isCrucible: true,
        },
        {
          id: "npc-0",
          kind: "npc",
          title: "Captain Vael",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          agenda: "Guard the vault",
        },
      ],
      edges: [
        { from: "situation", to: "loc-0", type: "leads_to" },
        { from: "loc-0", to: "loc-1", type: "leads_to" },
        { from: "loc-0", to: "npc-0", type: "leads_to" },
      ],
    };

    const analysis = analyzeScenarioGraph(graph);
    expect(analysis.hard).toEqual([]);
    expect(analysis.unreachableNodeIds).toEqual([]);
    expect(analysis.softlockCycles).toEqual([]);
  });
});
