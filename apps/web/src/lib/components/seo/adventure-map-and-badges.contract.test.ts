/** @vitest-environment jsdom */
import { cleanup, render, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildAdventureBadgeView,
  buildAdventureScenarioMapLayout,
  projectAdventureScenarioMap,
} from "generator-engine/adventure-scenario-map";
import {
  renderClockTable,
  renderDiscoveryTable,
  renderRoutesTable,
} from "generator-engine/adventure/adventure-topology-tables";
import type {
  AdventureClockSpec,
  AdventureRouteSummary,
  AdventureScenarioDocument,
} from "generator-engine/adventure";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import { getGeneratorDocumentLayout } from "./generator-document-layout";
import { buildGeneratorSavePayload } from "./generator-save";
import AdventureScenarioMap from "./AdventureScenarioMap.svelte";
import AdventureSummaryBadges from "./AdventureSummaryBadges.svelte";
import GeneratorOutputCard from "./GeneratorOutputCard.svelte";

const CANARIES = [
  "GM_CANARY_HIDDEN_TRUTH",
  "GM_CANARY_VILLAIN_MOTIVE",
  "GM_CANARY_MIDPOINT_TURN",
  "GM_CANARY_INITIAL_SITUATION",
  "GM_CANARY_NPC_SECRET",
  "GM_CANARY_NPC_TACTIC",
  "GM_CANARY_NPC_DILEMMA",
  "GM_CANARY_HORIZON_HOOK",
  "GM_CANARY_HORIZON_STAKES",
  "GM_CANARY_HORIZON_FACTION",
  "GM_CANARY_CLUE_PROSE",
  "GM_CANARY_OUTCOME_NODE",
];

function buildScenarioForCase(params: {
  label: string;
  clockSpec?: AdventureClockSpec;
  routeSummary: AdventureRouteSummary;
}): GeneratorOutput {
  const clockTable = renderClockTable(params.clockSpec);
  const routesTable = renderRoutesTable(params.routeSummary);
  const discoveryTable = renderDiscoveryTable([
    { title: "Tide Ledger", foundAt: ["Ash Pier"], opens: "Tide Vault" },
  ]);

  const content = [
    "## Initial Situation",
    "**Cold Open:** Salt water breaches the quay.",
    "",
    "GM_CANARY_INITIAL_SITUATION",
    "",
    "## Primary Objective & Pressure",
    "Seal the Tide Vault before collapse.",
    clockTable,
    routesTable,
    discoveryTable,
  ]
    .filter(Boolean)
    .join("\n\n");

  const doc: AdventureScenarioDocument = {
    version: 1,
    prepMode: "horizon",
    themeId: "fantasy",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    scale: "Short Arc (2-3 Sessions)",
    tone: "Heroic & High Stakes",
    title: `Contract ${params.label}`,
    summary: "Save the harbour before high tide.",
    throughline: "Expose the saboteur and seal the vault.",
    lockedTruth: {
      coldOpen: "Salt water breaches the quay.",
      initialSituation: "GM_CANARY_INITIAL_SITUATION",
      primaryObjective: "Seal the Tide Vault.",
      hiddenTruth: "GM_CANARY_HIDDEN_TRUTH",
      villainMotive: "GM_CANARY_VILLAIN_MOTIVE",
      midpointTurn: "GM_CANARY_MIDPOINT_TURN",
      ...(params.clockSpec ? { clockSpec: params.clockSpec } : {}),
      routeSummary: params.routeSummary,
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
        description: "Flooded docks.",
      },
      {
        id: "loc-1",
        name: "Lantern Gate",
        act: 2,
        tier: "core",
        detailState: "horizon",
        connectsTo: ["Ash Pier", "Tide Vault"],
        description: "Sea-gate tower.",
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
        description: "Sunken vault.",
      },
    ],
    npcs: [
      {
        id: "npc-0",
        name: "Warden Corin",
        act: 1,
        detailState: "detailed",
        role: "Harbour Guard",
        tactic: "GM_CANARY_NPC_TACTIC",
        secret: "GM_CANARY_NPC_SECRET",
        dilemma: "GM_CANARY_NPC_DILEMMA",
      },
    ],
    threats: [],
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
    escalationBeats: [],
    climaxSetPieces: [],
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
          cost: 2,
          unit: "hours",
        },
        {
          from: "loc-1",
          to: "loc-2",
          type: "leads_to",
          cost: 2,
          unit: "hours",
          routeStatus: "locked",
        },
      ],
    },
    playUpdates: [],
  };

  return {
    type: "note",
    kind: "adventure",
    title: doc.title,
    summary: doc.summary,
    content,
    lore: "### Hidden Truth\nGM_CANARY_HIDDEN_TRUTH\n\n**Midpoint Turn:** GM_CANARY_MIDPOINT_TURN",
    labels: ["adventure", "classic-fantasy"],
    status: "active",
    adventureScenario: doc,
  };
}

const CASES: Array<{
  name: string;
  expectTravelCosts: boolean;
  clockSpec?: AdventureClockSpec;
  routeSummary: AdventureRouteSummary;
}> = [
  {
    name: "Case 1: ordinary time clock (hours)",
    expectTravelCosts: true,
    clockSpec: {
      mode: "time",
      unit: "hours",
      length: 8,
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
        },
      ],
    },
  },
  {
    name: "Case 2: custom stage unit + unitLasts",
    expectTravelCosts: true,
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
    routeSummary: {
      hasTravelTimes: true,
      unit: "stages",
      entryPlace: "Ash Pier",
      climaxPlace: "Tide Vault",
      fastestRouteCost: 1.5,
      entries: [
        {
          from: "Ash Pier",
          to: "Lantern Gate",
          twoWay: true,
          cost: 0.75,
          unit: "stages",
          status: "open",
        },
        {
          from: "Lantern Gate",
          to: "Tide Vault",
          twoWay: false,
          cost: 0.75,
          unit: "stages",
          status: "locked",
          gatedBy: "Brass Tide-Key",
        },
      ],
    },
  },
  {
    name: "Case 3: single-settlement local clock",
    expectTravelCosts: false,
    clockSpec: {
      mode: "time",
      unit: "days",
      length: 6,
      local: true,
      spareBudget: 6,
      delayCost: 1,
      hasTravelTimes: false,
    },
    routeSummary: {
      hasTravelTimes: false,
      entries: [
        { from: "Ash Pier", to: "Lantern Gate", twoWay: true, status: "open" },
        {
          from: "Lantern Gate",
          to: "Tide Vault",
          twoWay: false,
          status: "locked",
          gatedBy: "Brass Tide-Key",
        },
      ],
    },
  },
  {
    name: "Case 4: event-driven clock",
    expectTravelCosts: false,
    clockSpec: {
      mode: "events",
      steps: 3,
      movedBy: "a bell cracks",
      hasTravelTimes: false,
    },
    routeSummary: {
      hasTravelTimes: false,
      entries: [
        { from: "Ash Pier", to: "Lantern Gate", twoWay: true, status: "open" },
        {
          from: "Lantern Gate",
          to: "Tide Vault",
          twoWay: false,
          status: "locked",
          gatedBy: "Brass Tide-Key",
        },
      ],
    },
  },
  {
    name: "Case 5: unclocked adventure",
    expectTravelCosts: false,
    clockSpec: undefined,
    routeSummary: {
      hasTravelTimes: false,
      entries: [
        { from: "Ash Pier", to: "Lantern Gate", twoWay: true, status: "open" },
        {
          from: "Lantern Gate",
          to: "Tide Vault",
          twoWay: false,
          status: "locked",
          gatedBy: "Brass Tide-Key",
        },
      ],
    },
  },
];

describe("Adventure Map & Structured Badges Cross-Layer Contract (#6421)", () => {
  afterEach(() => {
    cleanup();
  });

  it.each(CASES)(
    "$name flows cleanly from projection -> map + SVG clone -> badges -> output card -> save payload with zero spoiler leaks",
    async ({ name, expectTravelCosts, clockSpec, routeSummary }) => {
      const output = buildScenarioForCase({
        label: name,
        clockSpec,
        routeSummary,
      });

      const projection = projectAdventureScenarioMap(output)!;
      const layout = buildAdventureScenarioMapLayout(projection);
      const badges = buildAdventureBadgeView(output)!;

      expect(projection.hasTravelTimes).toBe(expectTravelCosts);
      expect(layout.nodes).toHaveLength(3);
      if (!expectTravelCosts) {
        expect(projection.edges.every((e) => e.costBadge === undefined)).toBe(
          true,
        );
      }

      const mapRender = render(AdventureScenarioMap, {
        props: { scenario: output.adventureScenario, title: output.title },
      });
      const svg = mapRender.container.querySelector("svg")!;
      expect(svg).toBeTruthy();
      const svgCloneXml = new XMLSerializer().serializeToString(
        svg.cloneNode(true),
      );
      for (const canary of CANARIES) {
        expect(mapRender.container.innerHTML).not.toContain(canary);
        expect(svgCloneXml).not.toContain(canary);
      }

      const badgeRender = render(AdventureSummaryBadges, { props: { badges } });
      expect(badgeRender.container.innerHTML).not.toContain("midpointCost");
      for (const canary of CANARIES) {
        expect(badgeRender.container.innerHTML).not.toContain(canary);
      }

      const cardRender = render(GeneratorOutputCard, {
        props: {
          generatedData: output,
          aiFallbackDismissed: false,
          isBusy: false,
          isExampleDraft: false,
          generatorType: "adventure-generator",
          generatedSingular: "Adventure",
          variant: "default",
          worldTheme: "Classic Fantasy",
          documentContent: output.content,
          documentSections: [
            {
              id: "sec-1",
              heading: "",
              markdown: output.content,
              body: output.content,
            },
          ],
          copied: false,
          copiedSectionId: null,
          contextTrimmed: false,
          onDismissAiFallback: vi.fn(),
          onSaveToCodex: vi.fn(),
          onCopyMarkdown: vi.fn(),
          onCopySection: vi.fn(),
          onContainerClick: vi.fn(),
          onContainerKeydown: vi.fn(),
          onSelectHubEntity: vi.fn(),
          onSaveHubToCodex: vi.fn(),
        },
      });
      await waitFor(() => {
        expect(
          cardRender.container.querySelector(
            '[data-testid="adventure-summary-badges"]',
          ),
        ).toBeTruthy();
        expect(
          cardRender.container.querySelectorAll(".seo-md table"),
        ).toHaveLength(0);
      });

      const savePayload = buildGeneratorSavePayload(
        output,
        getGeneratorDocumentLayout(output),
        undefined,
        "adventure-generator",
      );
      expect(savePayload.content).not.toContain("GM_CANARY_HIDDEN_TRUTH");
      expect(savePayload.metadata?.adventureScenario).toEqual(
        output.adventureScenario,
      );
    },
  );
});
