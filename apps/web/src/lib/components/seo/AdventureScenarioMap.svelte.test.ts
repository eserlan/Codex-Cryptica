/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdventureScenarioDocument } from "generator-engine/adventure";

const { svgToPngBlob } = vi.hoisted(() => ({
  svgToPngBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
}));

vi.mock("#lib/utils/svg-export.js", () => ({ svgToPngBlob }));

import AdventureScenarioMap from "./AdventureScenarioMap.svelte";

function sampleScenario(
  overrides: Partial<AdventureScenarioDocument> = {},
): AdventureScenarioDocument {
  return {
    version: 1,
    prepMode: "horizon",
    themeId: "fantasy",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    scale: "One-Shot",
    tone: "Heroic & High Stakes",
    title: "The Sunken Belfry",
    summary: "Summary",
    throughline: "Throughline",
    lockedTruth: {
      coldOpen: "Water rises.",
      initialSituation: "GM_CANARY_SITUATION",
      primaryObjective: "Reach the vault.",
      hiddenTruth: "GM_CANARY_HIDDEN_TRUTH",
      villainMotive: "GM_CANARY_MOTIVE",
      midpointTurn: "GM_CANARY_MIDPOINT",
      clockSpec: {
        mode: "time",
        unit: "stages",
        length: 3,
        fastestRouteCost: 1.5,
        spareBudget: 1.5,
        delayCost: 0.5,
        midpointCost: 1,
        hasTravelTimes: true,
      },
      routeSummary: {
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
        description: "Pier",
      },
      {
        id: "loc-1",
        name: "Lantern Gate",
        act: 2,
        tier: "core",
        detailState: "horizon",
        connectsTo: ["Ash Pier", "Tide Vault"],
        description: "Gate",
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
        description: "Vault",
      },
    ],
    npcs: [
      {
        id: "npc-0",
        name: "Warden Corin",
        act: 1,
        detailState: "detailed",
        role: "Captain",
        secret: "GM_CANARY_NPC_SECRET",
      },
    ],
    threats: [],
    discoveries: [],
    escalationBeats: [],
    climaxSetPieces: [],
    complications: [],
    rewards: [],
    outcomes: [],
    hooks: [],
    graph: {
      shape: { id: "triangle", label: "Looping Shortcut" },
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
          title: "GM_CANARY_OUTCOME",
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
          cost: 0.75,
          unit: "stages",
        },
        {
          from: "loc-1",
          to: "loc-2",
          type: "leads_to",
          cost: 0.75,
          unit: "stages",
          routeStatus: "locked",
        },
      ],
    },
    playUpdates: [],
    ...overrides,
  };
}

describe("AdventureScenarioMap (#6421)", () => {
  beforeEach(() => {
    svgToPngBlob.mockReset();
    svgToPngBlob.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
  });

  it("renders Act columns, markers, locks, clock-unit costs, and zero GM spoilers", () => {
    const { container } = render(AdventureScenarioMap, {
      props: { scenario: sampleScenario(), title: "The Sunken Belfry" },
    });

    expect(screen.getByTestId("adventure-scenario-map")).toBeTruthy();
    expect(screen.getByText("Act 1")).toBeTruthy();
    expect(screen.getByText("Act 2")).toBeTruthy();
    expect(screen.getByText("Act 3")).toBeTruthy();
    expect(screen.getByText("Horizon sketch — Act 2")).toBeTruthy();
    expect(container.querySelectorAll("[data-edge-id]")).toHaveLength(2);
    expect(container.textContent).toContain("0.75 stages");

    const serialized = container.innerHTML;
    for (const canary of [
      "GM_CANARY_SITUATION",
      "GM_CANARY_HIDDEN_TRUTH",
      "GM_CANARY_MOTIVE",
      "GM_CANARY_MIDPOINT",
      "GM_CANARY_HORIZON_HOOK",
      "GM_CANARY_HORIZON_STAKES",
      "GM_CANARY_HORIZON_FACTION",
      "GM_CANARY_NPC_SECRET",
      "GM_CANARY_OUTCOME",
    ]) {
      expect(serialized).not.toContain(canary);
    }
  });

  it("omits edge travel costs when hasTravelTimes is false", () => {
    const doc = sampleScenario();
    doc.lockedTruth.clockSpec = {
      mode: "events",
      steps: 3,
      movedBy: "bell tolls",
      hasTravelTimes: false,
    };
    doc.lockedTruth.routeSummary = {
      hasTravelTimes: false,
      entries: [
        { from: "Ash Pier", to: "Lantern Gate", twoWay: true, status: "open" },
      ],
    };
    const { container } = render(AdventureScenarioMap, {
      props: { scenario: doc },
    });
    expect(container.textContent).not.toContain("stages");
  });

  it("supports keyboard and click selection, zoom/pan/reset, fullscreen Escape, and exportPng()", async () => {
    const { container, component } = render(AdventureScenarioMap, {
      props: { scenario: sampleScenario(), title: "The Sunken Belfry" },
    });

    const node = container.querySelector<SVGGElement>(
      '[data-node-id="loc-2"]',
    )!;
    await fireEvent.keyDown(node, { key: "Enter" });
    expect(node.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("adventure-map-inspector").textContent).toContain(
      "Gated by: Brass Tide-Key",
    );

    const edge = container.querySelector<SVGGElement>(
      '[data-edge-id="edge-0"]',
    )!;
    await fireEvent.click(edge);
    expect(edge.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("adventure-map-inspector").textContent).toContain(
      "three quarters of a stage",
    );

    const svg = container.querySelector("svg")!;
    const initialBox = svg.getAttribute("viewBox");
    await fireEvent.click(screen.getByLabelText("Zoom in"));
    expect(svg.getAttribute("viewBox")).not.toBe(initialBox);

    const canvas = screen.getByTestId("adventure-scenario-map-canvas");
    canvas.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 600, height: 300 }) as DOMRect;
    const zoomedBox = svg.getAttribute("viewBox");
    await fireEvent.pointerDown(canvas, { clientX: 200, clientY: 100 });
    await fireEvent.pointerMove(canvas, { clientX: 240, clientY: 120 });
    await fireEvent.pointerUp(canvas);
    expect(svg.getAttribute("viewBox")).not.toBe(zoomedBox);

    await fireEvent.click(screen.getByLabelText("Show the whole map"));
    expect(svg.getAttribute("viewBox")).toBe(initialBox);

    const opener = screen.getByLabelText("Enlarge the map");
    opener.focus();
    await fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", {
      name: "Scenario map, enlarged",
    });
    await waitFor(() =>
      expect(dialog.contains(document.activeElement)).toBe(true),
    );
    await fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    const blob = await component.exportPng();
    expect(blob).toBeInstanceOf(Blob);
    expect(svgToPngBlob).toHaveBeenCalledTimes(1);
  });

  it("renders nothing for empty graphs", () => {
    const { container } = render(AdventureScenarioMap, {
      props: { graph: { nodes: [], edges: [] } },
    });
    expect(container.querySelector("svg")).toBeNull();
  });

  it("renders directly from a hydrated projection prop without scenario or graph", async () => {
    const { fromShareAdventureTopology, toShareAdventureTopology } =
      await import("generator-engine/adventure-share-topology");
    const topology = toShareAdventureTopology({
      adventureScenario: sampleScenario(),
    })!;
    const { projection } = fromShareAdventureTopology(topology);

    const { container } = render(AdventureScenarioMap, {
      props: { projection, title: "The Sunken Belfry" },
    });

    expect(screen.getByTestId("adventure-scenario-map")).toBeTruthy();
    expect(screen.getByText("Act 1")).toBeTruthy();
    expect(screen.getByText("Horizon sketch — Act 2")).toBeTruthy();
    expect(container.querySelectorAll("[data-edge-id]")).toHaveLength(2);
    expect(container.textContent).toContain("0.75 stages");
  });

  it("renders play-mode fog-of-war states, omits Act/Climax/Horizon tags, truncates gatedBy at word boundaries, and supports compact layout", async () => {
    const playProjection = {
      hasTravelTimes: true,
      unit: "watches",
      nodes: [
        {
          id: "loc-1",
          title: "Ash Pier",
          act: 1 as const,
          tier: "entry" as const,
          detailState: "detailed" as const,
          isEntry: true,
          isCrucible: false,
          isCurrent: true,
          playState: "visited" as const,
          connectsTo: ["Lantern Gate", "Sea Crypt"],
        },
        {
          id: "loc-2",
          title: "Lantern Gate",
          act: 1 as const,
          tier: "core" as const,
          detailState: "detailed" as const,
          isEntry: false,
          isCrucible: false,
          playState: "frontier" as const,
          isLocked: true,
          gatedBy: "Harbormaster Brass Lantern Key",
          connectsTo: ["Ash Pier"],
        },
        {
          id: "loc-3",
          title: "Sea Crypt",
          act: 1 as const,
          tier: "core" as const,
          detailState: "detailed" as const,
          isEntry: false,
          isCrucible: false,
          playState: "frontier" as const,
          isLocked: true,
          connectsTo: ["Ash Pier"],
        },
        {
          id: "loc-4",
          title: "Hidden Cellar",
          act: 1 as const,
          tier: "core" as const,
          detailState: "detailed" as const,
          isEntry: false,
          isCrucible: false,
          isGmOnly: true,
          connectsTo: [],
        },
      ],
      edges: [
        {
          id: "edge-0",
          from: "loc-1",
          to: "loc-2",
          twoWay: true,
          status: "locked" as const,
          cost: 1,
          unit: "watches",
          costBadge: "1 watch",
          costLabel: "1 watch",
          gatedBy: "Harbormaster Brass Lantern Key",
        },
        {
          id: "edge-1",
          from: "loc-1",
          to: "loc-3",
          twoWay: false,
          status: "locked" as const,
        },
      ],
    };

    const { container } = render(AdventureScenarioMap, {
      props: { projection: playProjection, title: "Belfry", compact: true },
    });

    const section = screen.getByTestId("adventure-scenario-map");
    expect(section.className).toContain("mb-0");
    expect(section.className).toContain("rounded-xl");
    expect(section.className).toContain("p-2.5");

    // BFS Stage columns instead of Act columns
    expect(screen.getByText("Stage 1")).toBeTruthy();
    expect(screen.getByText("Stage 2")).toBeTruthy();
    expect(section.textContent).not.toContain("Act 1");
    expect(section.textContent).not.toContain("Entry");
    expect(section.textContent).not.toContain("Climax");
    expect(section.textContent).not.toContain("Horizon");

    // Play-mode subtitles and word-boundary truncation (#6452)
    expect(screen.getByText("Current location")).toBeTruthy();
    expect(screen.getByText("Locked · Harbormaster…")).toBeTruthy();
    expect(screen.getByText("Unexplored · Locked")).toBeTruthy();
    expect(container.textContent).toContain("GM-only");

    // Legend includes play-mode items including GM-only when present
    const legend = screen.getByRole("list", { name: "Map legend" });
    expect(legend.textContent).toContain("Current");
    expect(legend.textContent).toContain("Visited");
    expect(legend.textContent).toContain("Unexplored");
    expect(legend.textContent).toContain("Locked");
    expect(legend.textContent).toContain("GM-only");

    // Inspector omits Act/Entry/Climax tags and renders Current / GM-only badges
    const currentNode = container.querySelector<SVGGElement>(
      '[data-node-id="loc-1"]',
    )!;
    expect(currentNode.getAttribute("aria-label")).toBe(
      "Ash Pier (current location)",
    );
    await fireEvent.click(currentNode);
    const inspector = screen.getByTestId("adventure-map-inspector");
    expect(inspector.textContent).toContain("Current");
    expect(inspector.textContent).not.toContain("Act 1");
    expect(inspector.textContent).not.toContain("Entry");
  });
});
