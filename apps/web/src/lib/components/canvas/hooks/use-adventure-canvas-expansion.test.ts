/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import type { Canvas } from "@codex/canvas-engine";
import { generateAdventureLocal } from "generator-engine/public-adventure";
import { generateAdventureGraphTopology } from "generator-engine/adventure/adventure-graph-generator";
import type { AdventureNode } from "generator-engine/adventure/adventure-graph-types";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import {
  canvasEdgeToFlowEdge,
  canvasNodeToFlowNode,
} from "../canvas-workspace-helpers";
import { useAdventureCanvasExpansion } from "./use-adventure-canvas-expansion.svelte";

function setupHorizonCanvas() {
  const output = generateAdventureLocal({
    genre: "Classic Fantasy",
    scale: "Short Arc (2-3 Sessions)",
    prepMode: "horizon",
  });
  const topology = generateAdventureGraphTopology(output as never);
  const canvas: Canvas = {
    id: "adv-canvas-1",
    name: output.title,
    slug: "adv-canvas-1",
    nodes: topology.nodes.map((n) => ({
      ...n,
      data: n.data,
    })) as Canvas["nodes"],
    edges: topology.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: e.type,
      label: e.label,
    })),
    metadata: {
      kind: "adventure",
      sourceEntityId: "entity-adv-1",
      adventureScenario: output.adventureScenario,
    },
  };
  return { output, canvas };
}

describe("useAdventureCanvasExpansion", () => {
  it("expands a Canvas Horizon node, re-layouts, saves canvas, and syncs the linked sourceEntity Note", async () => {
    const { canvas } = setupHorizonCanvas();
    const saveCanvas = vi.fn().mockResolvedValue(undefined);
    const updateEntity = vi.fn().mockResolvedValue(undefined);

    const logic = {
      nodes: canvas.nodes.map(canvasNodeToFlowNode),
      edges: canvas.edges.map(canvasEdgeToFlowEdge),
    };
    const vault = {
      isGuest: false,
      canvases: { [canvas.id!]: canvas },
      entities: {
        "entity-adv-1": {
          metadata: { coordinates: { x: 1, y: 2 } },
        },
      },
      saveCanvas,
      updateEntity,
    };
    const canvasRegistry = { canvases: { [canvas.id!]: canvas } };

    const expansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry,
      logic,
      getCanvas: () => vault.canvases[canvas.id!],
      clock: { now: () => 4242 },
    });

    const horizonFlowNode = logic.nodes.find(
      (n) => (n.data as AdventureNode["data"]).detailState === "horizon",
    )!;
    const advNode: AdventureNode = {
      id: horizonFlowNode.id,
      type: horizonFlowNode.type as AdventureNode["type"],
      position: horizonFlowNode.position,
      data: horizonFlowNode.data as AdventureNode["data"],
    };

    const ok = await expansion.expandNode(
      advNode,
      "Allied with the night watch.",
      false,
    );

    expect(ok).toBe(true);
    expect(expansion.expansionError).toBeNull();
    expect(saveCanvas).toHaveBeenCalledWith(canvas.id);

    // Linked Vault Note synced with updated lore & adventureScenario metadata while keeping coordinates
    expect(updateEntity).toHaveBeenCalledTimes(1);
    const [updatedId, entityPatch] = updateEntity.mock.calls[0];
    expect(updatedId).toBe("entity-adv-1");
    expect(entityPatch.lore).toContain("## Play Updates & Table Choices");
    expect(entityPatch.metadata.coordinates).toEqual({ x: 1, y: 2 });
    expect(entityPatch.metadata.adventureScenario.lockedTruth).toEqual(
      (canvas.metadata!.adventureScenario as any).lockedTruth,
    );
  });

  it("synthesizes a scenario document when metadata.adventureScenario is absent", async () => {
    const { canvas } = setupHorizonCanvas();
    delete canvas.metadata!.adventureScenario;

    const saveCanvas = vi.fn().mockResolvedValue(undefined);
    const logic = {
      nodes: canvas.nodes.map(canvasNodeToFlowNode),
      edges: canvas.edges.map(canvasEdgeToFlowEdge),
    };
    const vault = {
      isGuest: false,
      canvases: { [canvas.id!]: canvas },
      saveCanvas,
    };
    const expansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry: { canvases: { [canvas.id!]: canvas } },
      logic,
      getCanvas: () => vault.canvases[canvas.id!],
    });

    const horizonFlowNode = logic.nodes.find(
      (n) => (n.data as AdventureNode["data"]).detailState === "horizon",
    )!;
    const ok = await expansion.expandNode(
      {
        id: horizonFlowNode.id,
        type: horizonFlowNode.type as AdventureNode["type"],
        position: horizonFlowNode.position,
        data: horizonFlowNode.data as AdventureNode["data"],
      },
      "",
      false,
    );

    expect(ok).toBe(true);
    expect(vault.canvases[canvas.id!].metadata?.adventureScenario).toBeTruthy();
  });

  it("blocks expansion in guest mode and preserves state on expansion failure", async () => {
    const { canvas } = setupHorizonCanvas();
    const saveCanvas = vi.fn().mockResolvedValue(undefined);
    const updateEntity = vi.fn().mockResolvedValue(undefined);
    const logic = {
      nodes: canvas.nodes.map(canvasNodeToFlowNode),
      edges: canvas.edges.map(canvasEdgeToFlowEdge),
    };
    const vault = {
      isGuest: true,
      canvases: { [canvas.id!]: canvas },
      saveCanvas,
      updateEntity,
    };
    const guestExpansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry: { canvases: { [canvas.id!]: canvas } },
      logic,
      getCanvas: () => canvas,
    });
    const horizonFlowNode = logic.nodes.find(
      (n) => (n.data as AdventureNode["data"]).detailState === "horizon",
    )!;
    const nodeObj: AdventureNode = {
      id: horizonFlowNode.id,
      type: horizonFlowNode.type as AdventureNode["type"],
      position: horizonFlowNode.position,
      data: horizonFlowNode.data as AdventureNode["data"],
    };

    expect(await guestExpansion.expandNode(nodeObj, "", false)).toBe(false);
    expect(guestExpansion.expansionError).toContain("Guest");
    expect(saveCanvas).not.toHaveBeenCalled();
    expect(updateEntity).not.toHaveBeenCalled();

    vault.isGuest = false;
    const failingExpansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry: { canvases: { [canvas.id!]: canvas } },
      logic,
      getCanvas: () => canvas,
      expandHorizon: vi
        .fn()
        .mockRejectedValue(new Error("AI backend unavailable")),
    });
    expect(await failingExpansion.expandNode(nodeObj, "", true)).toBe(false);
    expect(failingExpansion.expansionError).toContain("AI backend unavailable");
    expect(saveCanvas).not.toHaveBeenCalled();
  });

  it("ignores stale expansion results if the active Canvas switches mid-flight", async () => {
    const first = setupHorizonCanvas();
    const second = setupHorizonCanvas();
    second.canvas.id = "adv-canvas-2";
    second.canvas.name = "Second Board";

    let activeCanvas: Canvas | undefined = first.canvas;
    const secondSentinelNode = {
      id: "second-sentinel",
      type: "text",
      position: { x: 10, y: 10 },
      data: { text: "Keep me" },
    };
    const saveCanvas = vi.fn().mockResolvedValue(true);
    const updateEntity = vi.fn().mockResolvedValue(undefined);
    const logic = {
      nodes: first.canvas.nodes.map(canvasNodeToFlowNode),
      edges: first.canvas.edges.map(canvasEdgeToFlowEdge),
    };
    const vault = {
      isGuest: false,
      canvases: {
        [first.canvas.id!]: first.canvas,
        [second.canvas.id!]: second.canvas,
      },
      saveCanvas,
      updateEntity,
    };

    let finishExpand!: (val: unknown) => void;
    const expansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry: { canvases: { ...vault.canvases } },
      logic,
      getCanvas: () => activeCanvas,
      expandHorizon: () =>
        new Promise((resolve) => {
          finishExpand = resolve;
        }) as never,
    });

    const horizonFlowNode = logic.nodes.find(
      (n) => (n.data as AdventureNode["data"]).detailState === "horizon",
    )!;
    const pending = expansion.expandNode(
      {
        id: horizonFlowNode.id,
        type: horizonFlowNode.type as AdventureNode["type"],
        position: horizonFlowNode.position,
        data: horizonFlowNode.data as AdventureNode["data"],
      },
      "Stale party choice",
      false,
    );
    await vi.waitFor(() => expect(finishExpand).toBeDefined());

    // Switch to adv-canvas-2 before AI/expansion resolves
    activeCanvas = second.canvas;
    logic.nodes = [secondSentinelNode as never];
    logic.edges = [];

    finishExpand({
      document: first.output.adventureScenario,
      output: first.output,
      expandedNodeIds: [horizonFlowNode.id],
      warnings: [],
    });

    expect(await pending).toBe(false);
    expect(logic.nodes).toEqual([secondSentinelNode]);
    expect(saveCanvas).not.toHaveBeenCalled();
    expect(updateEntity).not.toHaveBeenCalled();
    expect(vault.canvases[first.canvas.id!]).toBe(first.canvas);
  });

  it("rolls back Canvas and skips Note sync when saveCanvas returns false, and surfaces partial write if updateEntity fails", async () => {
    const { canvas } = setupHorizonCanvas();
    const saveCanvas = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const updateEntity = vi
      .fn()
      .mockRejectedValueOnce(new Error("Note disk failure"));
    const logic = {
      nodes: canvas.nodes.map(canvasNodeToFlowNode),
      edges: canvas.edges.map(canvasEdgeToFlowEdge),
    };
    const originalNodes = logic.nodes;
    const originalEdges = logic.edges;
    const vault = {
      isGuest: false,
      canvases: { [canvas.id!]: canvas },
      entities: { "entity-adv-1": { metadata: { keep: 1 } } },
      saveCanvas,
      updateEntity,
    };
    const canvasRegistry = { canvases: { [canvas.id!]: canvas } };

    const expansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry,
      logic,
      getCanvas: () => vault.canvases[canvas.id!],
    });
    const horizonFlowNode = logic.nodes.find(
      (n) => (n.data as AdventureNode["data"]).detailState === "horizon",
    )!;
    const advNode: AdventureNode = {
      id: horizonFlowNode.id,
      type: horizonFlowNode.type as AdventureNode["type"],
      position: horizonFlowNode.position,
      data: horizonFlowNode.data as AdventureNode["data"],
    };

    // Case 1: Canvas write returns false -> full rollback & Note untouched
    expect(await expansion.expandNode(advNode, "Choice A", false)).toBe(false);
    expect(expansion.expansionError).toMatch(/Failed to save Canvas/i);
    expect(logic.nodes).toBe(originalNodes);
    expect(logic.edges).toBe(originalEdges);
    expect(vault.canvases[canvas.id!]).toBe(canvas);
    expect(canvasRegistry.canvases[canvas.id!]).toBe(canvas);
    expect(updateEntity).not.toHaveBeenCalled();

    // Case 2: Canvas write succeeds, Note sync fails -> surface partial write
    expect(await expansion.expandNode(advNode, "Choice B", false)).toBe(false);
    expect(expansion.expansionError).toMatch(/partial write/i);
  });

  it("blocks remote AI expansion when AI is disabled while still allowing local expansion", async () => {
    const { canvas } = setupHorizonCanvas();
    const saveCanvas = vi.fn().mockResolvedValue(true);
    const expandHorizon = vi.fn();
    const logic = {
      nodes: canvas.nodes.map(canvasNodeToFlowNode),
      edges: canvas.edges.map(canvasEdgeToFlowEdge),
    };
    const vault = {
      isGuest: false,
      canvases: { [canvas.id!]: canvas },
      saveCanvas,
    };
    const expansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry: { canvases: { [canvas.id!]: canvas } },
      logic,
      getCanvas: () => vault.canvases[canvas.id!],
      expandHorizon,
    });
    const horizonFlowNode = logic.nodes.find(
      (n) => (n.data as AdventureNode["data"]).detailState === "horizon",
    )!;
    const advNode: AdventureNode = {
      id: horizonFlowNode.id,
      type: horizonFlowNode.type as AdventureNode["type"],
      position: horizonFlowNode.position,
      data: horizonFlowNode.data as AdventureNode["data"],
    };

    discoveryPolicyStore.aiDisabled = true;
    try {
      expect(await expansion.expandNode(advNode, "Choice", true)).toBe(false);
      expect(expansion.expansionError).toMatch(/AI expansion is unavailable/i);
      expect(expandHorizon).not.toHaveBeenCalled();
    } finally {
      discoveryPolicyStore.aiDisabled = false;
    }
  });
});
