/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import type { Canvas } from "@codex/canvas-engine";
import { generateAdventureLocal } from "generator-engine/public-adventure";
import {
  expandAdventureHorizonTarget,
  generateAdventureGraphTopology,
} from "generator-engine/adventure";
import type { AdventureNode } from "generator-engine/adventure/adventure-graph-types";
import type { AdventureScenarioDocument } from "generator-engine/adventure";
import { synthesizeCanvasPlayStateBrief } from "generator-engine/adventure/adventure-play-state";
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

  it("does not overwrite Canvas B logic on rollback when Canvas A save fails after switching mid-save", async () => {
    const first = setupHorizonCanvas();
    const second = setupHorizonCanvas();
    second.canvas.id = "adv-canvas-2";

    let activeCanvas: Canvas | undefined = first.canvas;
    const secondSentinelNode = {
      id: "second-sentinel",
      type: "text",
      position: { x: 20, y: 30 },
      data: { text: "Canvas B graph" },
    };

    let resolveSave!: (ok: boolean) => void;
    const saveCanvas = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveSave = resolve;
        }),
    );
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
    const canvasRegistry = { canvases: { ...vault.canvases } };

    const expansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry,
      logic,
      getCanvas: () => activeCanvas,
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
      "",
      false,
    );

    await vi.waitFor(() => expect(resolveSave).toBeDefined());

    // Switch to Canvas B before Canvas A's save completes
    activeCanvas = second.canvas;
    logic.nodes = [secondSentinelNode as never];
    logic.edges = [];
    expansion.abort();

    resolveSave(false);
    expect(await pending).toBe(false);
    expect(logic.nodes).toEqual([secondSentinelNode]);
    expect(logic.edges).toEqual([]);
    expect(vault.canvases[first.canvas.id!]).toBe(first.canvas);
    expect(canvasRegistry.canvases[first.canvas.id!]).toBe(first.canvas);
    expect(updateEntity).not.toHaveBeenCalled();
  });

  it("completes linked Note sync for Canvas A even if the active Canvas switches while saveCanvas commits", async () => {
    const first = setupHorizonCanvas();
    const second = setupHorizonCanvas();
    second.canvas.id = "adv-canvas-2";

    let activeCanvas: Canvas | undefined = first.canvas;
    const secondSentinelNode = {
      id: "second-sentinel",
      type: "text",
      position: { x: 20, y: 30 },
      data: { text: "Canvas B graph" },
    };

    let resolveSave!: (ok: boolean) => void;
    const saveCanvas = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveSave = resolve;
        }),
    );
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
      entities: {
        "entity-adv-1": { metadata: { keep: true } },
      },
      saveCanvas,
      updateEntity,
    };

    const expansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry: { canvases: { ...vault.canvases } },
      logic,
      getCanvas: () => activeCanvas,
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
      "Spoke with the dockwright.",
      false,
    );

    await vi.waitFor(() => expect(resolveSave).toBeDefined());

    activeCanvas = second.canvas;
    logic.nodes = [secondSentinelNode as never];
    logic.edges = [];
    expansion.abort();

    resolveSave(true);
    expect(await pending).toBe(true);
    expect(updateEntity).toHaveBeenCalledTimes(1);
    expect(updateEntity.mock.calls[0][0]).toBe("entity-adv-1");
    expect(updateEntity.mock.calls[0][1].lore).toContain(
      "Spoke with the dockwright.",
    );
    expect(logic.nodes).toEqual([secondSentinelNode]);
  });

  it("preserves concurrent Canvas edits, moved positions, added nodes, and deleted edges across consecutive expansions and Note sync", async () => {
    const { output, canvas } = setupHorizonCanvas();
    const saveCanvas = vi.fn().mockResolvedValue(true);
    const updateEntity = vi.fn().mockResolvedValue(true);
    const logic = {
      nodes: canvas.nodes.map(canvasNodeToFlowNode),
      edges: canvas.edges.map(canvasEdgeToFlowEdge),
    };
    const vault = {
      isGuest: false,
      canvases: { [canvas.id!]: canvas },
      entities: {
        "entity-adv-1": { metadata: { coordinates: { x: 0, y: 0 } } },
      },
      saveCanvas,
      updateEntity,
    };

    let finishExpand!: (val: unknown) => void;
    const expansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry: { canvases: { [canvas.id!]: canvas } },
      logic,
      getCanvas: () => vault.canvases[canvas.id!],
      expandHorizon: (doc, target, options) => {
        if (finishExpand) {
          return expandAdventureHorizonTarget(doc, target, options);
        }
        return new Promise((resolve) => {
          finishExpand = resolve;
        }) as never;
      },
    });

    const targetFlowNode = logic.nodes.find(
      (n) => (n.data as AdventureNode["data"]).detailState === "horizon",
    )!;
    const otherNode = logic.nodes.find((n) => n.id !== targetFlowNode.id)!;
    const deletedEdge = logic.edges[0];
    expect(deletedEdge).toBeDefined();

    const pending = expansion.expandNode(
      {
        id: targetFlowNode.id,
        type: targetFlowNode.type as AdventureNode["type"],
        position: targetFlowNode.position,
        data: targetFlowNode.data as AdventureNode["data"],
      },
      "Bribed the watchman.",
      false,
    );

    await vi.waitFor(() => expect(finishExpand).toBeDefined());

    // Simulate concurrent user edits while expansion #1 is in flight:
    otherNode.position = { x: 999, y: 888 };
    otherNode.data = {
      ...(otherNode.data as Record<string, unknown>),
      description: "GM concurrent edit",
      entityId: "concurrent-entity-id",
    };
    logic.nodes = [
      ...logic.nodes,
      {
        id: "concurrent-adv-node",
        type: "clue",
        position: { x: 420, y: 520 },
        data: { title: "Concurrent Clue", type: "clue" },
      } as never,
    ];
    logic.edges = [
      ...logic.edges.slice(1),
      {
        id: "concurrent-edge",
        source: otherNode.id,
        target: "concurrent-adv-node",
        type: "smoothstep",
      } as never,
    ];

    const realExpanded = await expandAdventureHorizonTarget(
      output.adventureScenario!,
      {
        kind: "node",
        nodeId: output.adventureScenario!.graph.nodes.find(
          (n) => n.detailState === "horizon",
        )!.id,
      },
      { useAI: false, partyChoices: "Bribed the watchman." },
    );
    finishExpand(realExpanded);

    expect(await pending).toBe(true);
    const expandedResultNode = logic.nodes.find(
      (n) => n.id === targetFlowNode.id,
    )!;
    expect((expandedResultNode.data as AdventureNode["data"]).detailState).toBe(
      "detailed",
    );
    const preservedOther = logic.nodes.find((n) => n.id === otherNode.id)!;
    expect(preservedOther.position).toEqual({ x: 999, y: 888 });
    expect((preservedOther.data as Record<string, unknown>).description).toBe(
      "GM concurrent edit",
    );
    expect((preservedOther.data as Record<string, unknown>).entityId).toBe(
      "concurrent-entity-id",
    );
    expect(logic.nodes.some((n) => n.id === "concurrent-adv-node")).toBe(true);
    expect(logic.edges.some((e) => e.id === "concurrent-edge")).toBe(true);
    expect(logic.edges.some((e) => e.id === deletedEdge.id)).toBe(false);

    // Canvas and linked Note both share the exact reconciled scenario document (no deletedEdge)
    const savedScenario1 = vault.canvases[canvas.id!].metadata
      ?.adventureScenario as typeof output.adventureScenario;
    const noteScenario1 = (
      updateEntity.mock.calls[0][1].metadata as Record<string, unknown>
    ).adventureScenario as typeof output.adventureScenario;
    expect(savedScenario1).toEqual(noteScenario1);

    // Second expansion must NOT resurrect the deleted edge or drop concurrent additions
    const secondHorizonNode = logic.nodes.find(
      (n) =>
        n.id !== targetFlowNode.id &&
        (n.data as AdventureNode["data"]).detailState === "horizon" &&
        n.type !== "outcome",
    )!;
    expect(secondHorizonNode).toBeDefined();
    const okSecond = await expansion.expandNode(
      {
        id: secondHorizonNode.id,
        type: secondHorizonNode.type as AdventureNode["type"],
        position: secondHorizonNode.position,
        data: secondHorizonNode.data as AdventureNode["data"],
      },
      "Spotted the smuggler cove.",
      false,
    );
    expect(okSecond).toBe(true);
    expect(
      logic.edges.some(
        (e) =>
          e.id === deletedEdge.id ||
          (e.source === deletedEdge.source &&
            e.target === deletedEdge.target &&
            String(e.label ?? "") === String(deletedEdge.label ?? "")),
      ),
    ).toBe(false);
    expect(logic.nodes.some((n) => n.id === "concurrent-adv-node")).toBe(true);
    expect(logic.edges.some((e) => e.id === "concurrent-edge")).toBe(true);
  });

  it("passes explicitVaultId, treats updateEntity returning false as partial failure, and isolates Vault switches", async () => {
    const first = setupHorizonCanvas();
    const saveCanvas = vi.fn().mockResolvedValue(true);
    const updateEntity = vi.fn().mockResolvedValue(false);
    const logic = {
      nodes: first.canvas.nodes.map(canvasNodeToFlowNode),
      edges: first.canvas.edges.map(canvasEdgeToFlowEdge),
    };
    const vault = {
      isGuest: false,
      activeVaultId: "vault-1" as string | null,
      canvases: { [first.canvas.id!]: first.canvas },
      entities: {
        "entity-adv-1": { metadata: { coordinates: { x: 1, y: 1 } } },
      },
      saveCanvas,
      updateEntity,
    };
    const canvasRegistry = { canvases: { [first.canvas.id!]: first.canvas } };
    const expansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry,
      logic,
      getCanvas: () => vault.canvases[first.canvas.id!],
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

    // updateEntity resolving false -> treated as partial write failure
    expect(await expansion.expandNode(advNode, "Table note", false)).toBe(
      false,
    );
    expect(saveCanvas).toHaveBeenCalledWith(first.canvas.id, {
      explicitVaultId: "vault-1",
    });
    expect(expansion.expansionError).toMatch(/partial write/i);

    // Mid-save Vault switch (same Canvas ID in vault-2): rollback & Note sync must not touch vault-2
    const second = setupHorizonCanvas();
    const vault2Canvas: Canvas = {
      ...second.canvas,
      id: first.canvas.id,
      name: "Vault 2 Same-ID Canvas",
    };
    const vault1Canvas = setupHorizonCanvas().canvas;
    const logic2 = {
      nodes: vault1Canvas.nodes.map(canvasNodeToFlowNode),
      edges: vault1Canvas.edges.map(canvasEdgeToFlowEdge),
    };
    let resolveVault1Save!: (ok: boolean) => void;
    const saveVault1 = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveVault1Save = resolve;
        }),
    );
    const updateEntityVaultSwitch = vi.fn().mockResolvedValue(true);
    const switchingVault = {
      isGuest: false,
      activeVaultId: "vault-1" as string | null,
      canvases: { [vault1Canvas.id!]: vault1Canvas } as Record<string, Canvas>,
      entities: {
        "entity-adv-1": { metadata: { coordinates: { x: 2, y: 2 } } },
      },
      saveCanvas: saveVault1,
      updateEntity: updateEntityVaultSwitch,
    };
    const switchingRegistry = {
      canvases: { [vault1Canvas.id!]: vault1Canvas } as Record<string, Canvas>,
    };
    const vault2SentinelNodes = [
      {
        id: "vault-2-sentinel",
        type: "text",
        position: { x: 5, y: 5 },
        data: { text: "Vault 2" },
      },
    ];
    const expansion2 = useAdventureCanvasExpansion({
      vault: switchingVault,
      canvasRegistry: switchingRegistry,
      logic: logic2,
      getCanvas: () => switchingVault.canvases[vault1Canvas.id!],
    });
    const h2 = logic2.nodes.find(
      (n) => (n.data as AdventureNode["data"]).detailState === "horizon",
    )!;
    const pendingFail = expansion2.expandNode(
      {
        id: h2.id,
        type: h2.type as AdventureNode["type"],
        position: h2.position,
        data: h2.data as AdventureNode["data"],
      },
      "",
      false,
    );
    await vi.waitFor(() => expect(saveVault1).toHaveBeenCalledTimes(1));

    // Switch active Vault to vault-2 which has a different Canvas with the same ID
    switchingVault.activeVaultId = "vault-2";
    switchingVault.canvases[vault2Canvas.id!] = vault2Canvas;
    switchingRegistry.canvases[vault2Canvas.id!] = vault2Canvas;
    logic2.nodes = vault2SentinelNodes as never;
    logic2.edges = [];

    resolveVault1Save(false);
    expect(await pendingFail).toBe(false);
    expect(switchingVault.canvases[vault2Canvas.id!]).toBe(vault2Canvas);
    expect(switchingRegistry.canvases[vault2Canvas.id!]).toBe(vault2Canvas);
    expect(logic2.nodes).toEqual(vault2SentinelNodes);
    expect(updateEntityVaultSwitch).not.toHaveBeenCalled();

    // Also when saveCanvas succeeds after switching to vault-2: must NOT call updateEntity on vault-2
    switchingVault.activeVaultId = "vault-1";
    switchingVault.canvases[vault1Canvas.id!] = vault1Canvas;
    switchingRegistry.canvases[vault1Canvas.id!] = vault1Canvas;
    logic2.nodes = vault1Canvas.nodes.map(canvasNodeToFlowNode);
    logic2.edges = vault1Canvas.edges.map(canvasEdgeToFlowEdge);
    let resolveVault1SaveOk!: (ok: boolean) => void;
    saveVault1.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveVault1SaveOk = resolve;
        }),
    );
    const pendingOk = expansion2.expandNode(
      {
        id: h2.id,
        type: h2.type as AdventureNode["type"],
        position: h2.position,
        data: h2.data as AdventureNode["data"],
      },
      "",
      false,
    );
    await vi.waitFor(() => expect(resolveVault1SaveOk).toBeDefined());
    switchingVault.activeVaultId = "vault-2";
    resolveVault1SaveOk(true);
    expect(await pendingOk).toBe(false);
    expect(updateEntityVaultSwitch).not.toHaveBeenCalled();
  });

  it("synthesizes a valid document cleanly when metadata.adventureScenario is malformed", async () => {
    const { canvas } = setupHorizonCanvas();
    canvas.metadata!.adventureScenario = {
      version: 1,
      title: "Corrupted Import",
      locations: [],
      graph: null,
    };
    const saveCanvas = vi.fn().mockResolvedValue(true);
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
      "Followed the lantern signal.",
      false,
    );

    expect(ok).toBe(true);
    expect(expansion.expansionError).toBeNull();
  });

  it("rolls back only expansion-owned changes on same-revision save failure, and preserves newer state on revision conflict", async () => {
    const { canvas } = setupHorizonCanvas();
    let resolveSave!: (ok: boolean) => void;
    const saveCanvas = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveSave = resolve;
        }),
    );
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
    const target = logic.nodes.find(
      (n) => (n.data as AdventureNode["data"]).detailState === "horizon",
    )!;
    const otherNode = logic.nodes.find((n) => n.id !== target.id)!;

    // 1) Matching revision during failed save: roll back target node, preserve concurrent user edits
    const pendingFail = expansion.expandNode(
      {
        id: target.id,
        type: target.type as AdventureNode["type"],
        position: target.position,
        data: target.data as AdventureNode["data"],
      },
      "Paid the ferryman.",
      false,
    );
    await vi.waitFor(() => expect(saveCanvas).toHaveBeenCalledTimes(1));

    logic.nodes = [
      ...logic.nodes.map((n) =>
        n.id === otherNode.id
          ? {
              ...n,
              position: { x: 777, y: 333 },
              data: {
                ...(n.data as Record<string, unknown>),
                description: "Edited during save",
              },
            }
          : n,
      ),
      {
        id: "during-save-user-node",
        type: "clue",
        position: { x: 120, y: 120 },
        data: { title: "During Save Clue", type: "clue" },
      } as never,
    ];
    logic.edges = [
      ...logic.edges,
      {
        id: "during-save-user-edge",
        source: otherNode.id,
        target: "during-save-user-node",
        type: "smoothstep",
      } as never,
    ];

    resolveSave(false);
    expect(await pendingFail).toBe(false);
    const rolledBackTarget = logic.nodes.find((n) => n.id === target.id)!;
    expect((rolledBackTarget.data as AdventureNode["data"]).detailState).toBe(
      "horizon",
    );
    expect(logic.nodes.some((n) => n.id === "during-save-user-node")).toBe(
      true,
    );
    expect(logic.edges.some((e) => e.id === "during-save-user-edge")).toBe(
      true,
    );
    const survivedOther = logic.nodes.find((n) => n.id === otherNode.id)!;
    expect(survivedOther.position).toEqual({ x: 777, y: 333 });
    expect((survivedOther.data as Record<string, unknown>).description).toBe(
      "Edited during save",
    );

    // 2) Concurrent revision bump during failed save: preserve newer Canvas state completely & surface conflict
    let resolveSave2!: (ok: boolean) => void;
    saveCanvas.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveSave2 = resolve;
        }),
    );
    const pendingConflict = expansion.expandNode(
      {
        id: target.id,
        type: target.type as AdventureNode["type"],
        position: target.position,
        data: target.data as AdventureNode["data"],
      },
      "Second attempt.",
      false,
    );
    await vi.waitFor(() => expect(saveCanvas).toHaveBeenCalledTimes(2));

    const newerCanvas: Canvas = {
      ...vault.canvases[canvas.id!],
      name: "Newer Concurrent Revision",
      metadata: {
        ...(vault.canvases[canvas.id!].metadata ?? {}),
        graphRevision: 99,
      },
    };
    vault.canvases[canvas.id!] = newerCanvas;

    resolveSave2(false);
    expect(await pendingConflict).toBe(false);
    expect(vault.canvases[canvas.id!]).toBe(newerCanvas);
    expect(expansion.expansionError).toMatch(/changed during save|kept/i);
  });

  it("preserves edited Canvas node prose across subsequent expansions and omits deleted Canvas nodes from the linked Note", async () => {
    const { canvas } = setupHorizonCanvas();
    const saveCanvas = vi.fn().mockResolvedValue(true);
    const updateEntity = vi.fn().mockResolvedValue(true);
    const logic = {
      nodes: canvas.nodes.map(canvasNodeToFlowNode),
      edges: canvas.edges.map(canvasEdgeToFlowEdge),
    };
    const vault = {
      isGuest: false,
      canvases: { [canvas.id!]: canvas },
      entities: {
        "entity-adv-1": { metadata: { coordinates: { x: 0, y: 0 } } },
      },
      saveCanvas,
      updateEntity,
    };
    const expansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry: { canvases: { [canvas.id!]: canvas } },
      logic,
      getCanvas: () => vault.canvases[canvas.id!],
    });

    // Edit detailed NPC fields and delete an extra location node before expanding
    const editedNpc = logic.nodes.find((n) => n.type === "npc")!;
    const detailedLocs = logic.nodes.filter((n) => n.type === "location");
    const editedLoc = detailedLocs[0]!;
    const deletedThreat = logic.nodes.find((n) => n.type === "threat")!;
    const deletedThreatTitle = String(
      (deletedThreat.data as Record<string, unknown>).title,
    );

    editedLoc.data = {
      ...(editedLoc.data as Record<string, unknown>),
      description: "CANVAS-LOC-DESC-CANARY",
      relation: "CANVAS-LOC-REL-CANARY",
      hazard: "CANVAS-LOC-HAZARD-CANARY",
      leverage: "CANVAS-LOC-LEV-CANARY",
    };
    editedNpc.data = {
      ...(editedNpc.data as Record<string, unknown>),
      description: "CANVAS-NPC-ROLE-CANARY",
      wants: "CANVAS-NPC-WANTS-CANARY",
      secret: "CANVAS-NPC-SECRET-CANARY",
    };
    logic.nodes = logic.nodes.filter((n) => n.id !== deletedThreat.id);
    logic.edges = logic.edges.filter(
      (e) => e.source !== deletedThreat.id && e.target !== deletedThreat.id,
    );

    const horizonFlowNode = logic.nodes.find(
      (n) => (n.data as AdventureNode["data"]).detailState === "horizon",
    )!;
    expect(
      await expansion.expandNode(
        {
          id: horizonFlowNode.id,
          type: horizonFlowNode.type as AdventureNode["type"],
          position: horizonFlowNode.position,
          data: horizonFlowNode.data as AdventureNode["data"],
        },
        "Held the gate.",
        false,
      ),
    ).toBe(true);

    // Canvas edited fields survive in live nodes, scenario metadata, AND linked Note lore
    const postLoc = logic.nodes.find((n) => n.id === editedLoc.id)!;
    expect((postLoc.data as Record<string, unknown>).description).toBe(
      "CANVAS-LOC-DESC-CANARY",
    );
    const noteLore = String(updateEntity.mock.calls[0][1].lore);
    expect(noteLore).toContain("CANVAS-LOC-DESC-CANARY");
    expect(noteLore).toContain("CANVAS-LOC-HAZARD-CANARY");
    expect(noteLore).toContain("CANVAS-LOC-LEV-CANARY");
    expect(noteLore).toContain("CANVAS-NPC-ROLE-CANARY");
    expect(noteLore).toContain("CANVAS-NPC-WANTS-CANARY");
    expect(noteLore).toContain("CANVAS-NPC-SECRET-CANARY");
    expect(noteLore).not.toContain(deletedThreatTitle);

    const savedScenario = (
      vault.canvases[canvas.id!].metadata as Record<string, unknown>
    ).adventureScenario as { threats: Array<{ title: string }> };
    expect(
      savedScenario.threats.some((t) => t.title === deletedThreatTitle),
    ).toBe(false);
  });

  it("scopes expansionError and warnings to active Vault and Canvas and clears them on abort()", async () => {
    const { canvas: canvasA } = setupHorizonCanvas();
    const { canvas: canvasB } = setupHorizonCanvas();
    canvasB.id = "adv-canvas-2";
    let activeCanvas = canvasA;

    const logic = {
      nodes: canvasA.nodes.map(canvasNodeToFlowNode),
      edges: canvasA.edges.map(canvasEdgeToFlowEdge),
    };
    const vault = {
      activeVaultId: "vault-1",
      isGuest: true,
      canvases: {
        [canvasA.id!]: canvasA,
        [canvasB.id!]: canvasB,
      },
      saveCanvas: vi.fn().mockResolvedValue(true),
    };

    const expansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry: { canvases: vault.canvases },
      logic,
      getCanvas: () => activeCanvas,
    });

    const horizonFlowNode = logic.nodes.find(
      (n) => (n.data as AdventureNode["data"]).detailState === "horizon",
    )!;
    const nodeArg: AdventureNode = {
      id: horizonFlowNode.id,
      type: horizonFlowNode.type as AdventureNode["type"],
      position: horizonFlowNode.position,
      data: horizonFlowNode.data as AdventureNode["data"],
    };

    // Guest failure sets expansionError scoped to vault-1 + guest + adv-canvas-1
    expect(await expansion.expandNode(nodeArg, "", false)).toBe(false);
    expect(expansion.expansionError).toMatch(/Guest sessions cannot expand/);

    // Switching Canvas hides stale error immediately
    activeCanvas = canvasB;
    expect(expansion.expansionError).toBeNull();

    // Switching Vault (even with matching Canvas A ID & guest state) hides stale error
    activeCanvas = canvasA;
    vault.activeVaultId = "vault-2";
    expect(expansion.expansionError).toBeNull();

    // Returning to vault-1 and calling abort() permanently clears scoped error & warnings
    vault.activeVaultId = "vault-1";
    expect(expansion.expansionError).toMatch(/Guest sessions cannot expand/);
    expansion.abort();
    expect(expansion.expansionError).toBeNull();
    expect(expansion.warnings).toEqual([]);
  });
});

describe("useAdventureCanvasExpansion.expandNextAct (#6028)", () => {
  function setupNextAct(
    overrides: {
      isGuest?: boolean;
      expandHorizon?: Parameters<
        typeof useAdventureCanvasExpansion
      >[0]["expandHorizon"];
    } = {},
  ) {
    const { canvas } = setupHorizonCanvas();
    canvas.metadata = {
      ...canvas.metadata,
      escalationStep: 2,
      adventureScenario: {
        ...(canvas.metadata!.adventureScenario as object),
        escalationStep: 2,
      },
    };
    const logic = {
      nodes: canvas.nodes.map(canvasNodeToFlowNode),
      edges: canvas.edges.map(canvasEdgeToFlowEdge),
    };
    const saveCanvas = vi.fn().mockResolvedValue(true);
    const vault = {
      isGuest: overrides.isGuest ?? false,
      canvases: { [canvas.id!]: canvas } as Record<string, Canvas>,
      saveCanvas,
    };
    const expansion = useAdventureCanvasExpansion({
      vault,
      canvasRegistry: { canvases: { [canvas.id!]: canvas } },
      logic,
      getCanvas: () => vault.canvases[canvas.id!],
      clock: { now: () => 7 },
      ...(overrides.expandHorizon
        ? { expandHorizon: overrides.expandHorizon }
        : {}),
    });
    return { canvas, logic, vault, saveCanvas, expansion };
  }

  const horizonActs = (nodes: { data?: unknown }[]) =>
    nodes
      .map((n) => n.data as AdventureNode["data"])
      .filter((d) => d.detailState === "horizon")
      .map((d) => d.act);

  it("expands the earliest Act with the real engine, keeps the clock and play state, and feeds the brief", async () => {
    const { canvas, logic, vault, saveCanvas, expansion } = setupNextAct();
    logic.nodes = logic.nodes.map((n) => {
      if (n.id === "node-loc-0") {
        return {
          ...n,
          data: {
            ...n.data,
            playState: "burned",
            outcomeNote: "Torched by the cult",
          },
        };
      }
      return n.id === "node-npc-1"
        ? { ...n, data: { ...n.data, playState: "active" } }
        : n;
    });
    const brief = synthesizeCanvasPlayStateBrief({
      nodes: logic.nodes as unknown as AdventureNode[],
      escalationStep: 2,
      escalationBeats: (canvas.metadata!.adventureScenario as any)
        .escalationBeats,
    });
    expect(brief).toContain("Burned:");

    const ok = await expansion.expandNextAct(brief, false);

    expect(ok).toBe(true);
    expect(expansion.expansionError).toBeNull();
    expect(saveCanvas).toHaveBeenCalledTimes(1);
    expect(horizonActs(logic.nodes)).not.toContain(2);
    expect(horizonActs(logic.nodes)).toContain(3);

    const saved = vault.canvases[canvas.id!];
    expect(saved.metadata?.escalationStep).toBe(2);
    const doc = saved.metadata?.adventureScenario as any;
    expect(doc.escalationStep).toBe(2);
    const burned = logic.nodes.find((n) => n.id === "node-loc-0")!;
    const burnedData = burned.data as unknown as AdventureNode["data"];
    expect(burnedData.playState).toBe("burned");
    expect(burnedData.outcomeNote).toBe("Torched by the cult");
    const backup = doc.discoveries.find((d: { id: string }) =>
      d.id.startsWith("clue-backup-"),
    );
    expect(backup?.expandedFromPlayContext).toContain("Burned: ");
  });

  it("refuses guests without expanding or saving", async () => {
    const expandHorizon = vi.fn();
    const { saveCanvas, expansion } = setupNextAct({
      isGuest: true,
      expandHorizon,
    });
    expect(await expansion.expandNextAct("brief", false)).toBe(false);
    expect(expansion.expansionError).toContain("Guest");
    expect(expandHorizon).not.toHaveBeenCalled();
    expect(saveCanvas).not.toHaveBeenCalled();
  });

  it("guards double clicks while an expansion is in flight", async () => {
    let release: () => void = () => {};
    const expandHorizon = vi.fn(
      (doc, target, options) =>
        new Promise<Awaited<ReturnType<typeof expandAdventureHorizonTarget>>>(
          (resolve) => {
            release = () =>
              resolve(expandAdventureHorizonTarget(doc, target, options));
          },
        ),
    );
    const { expansion } = setupNextAct({ expandHorizon });
    const first = expansion.expandNextAct("", false);
    expect(expansion.isExpanding).toBe(true);
    expect(await expansion.expandNextAct("", false)).toBe(false);
    release();
    expect(await first).toBe(true);
    expect(expandHorizon).toHaveBeenCalledTimes(1);
    expect(expandHorizon.mock.calls[0][1]).toEqual({ kind: "act", act: 2 });
  });

  it("leaves the Canvas untouched when cancelled", async () => {
    const expandHorizon = vi.fn(
      (_doc, _target, options: { signal?: AbortSignal }) =>
        new Promise<never>((_, reject) => {
          options.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    const { canvas, logic, vault, saveCanvas, expansion } = setupNextAct({
      expandHorizon,
    });
    const nodesBefore = logic.nodes;
    const pending = expansion.expandNextAct("Lost the ledger", true);
    expansion.abort();
    expect(await pending).toBe(false);
    expect(logic.nodes).toBe(nodesBefore);
    expect(vault.canvases[canvas.id!]).toBe(canvas);
    expect(saveCanvas).not.toHaveBeenCalled();
    expect(expansion.expansionError).toBeNull();
    expect(expandHorizon).toHaveBeenCalledTimes(1);
  });

  it("falls back to local expansion with the GM's text when AI fails", async () => {
    const expandHorizon = vi.fn(async (doc, target, options) => {
      if (options.useAI) throw new Error("AI backend unavailable");
      return expandAdventureHorizonTarget(doc, target, options);
    });
    const { saveCanvas, expansion } = setupNextAct({ expandHorizon });
    const ok = await expansion.expandNextAct("Allied with smugglers", true);
    expect(ok).toBe(true);
    expect(expandHorizon).toHaveBeenCalledTimes(2);
    expect(expandHorizon.mock.calls[1][2]).toMatchObject({
      useAI: false,
      partyChoices: "Allied with smugglers",
    });
    expect(saveCanvas).toHaveBeenCalledTimes(1);
  });

  it("reports an error when every Act is already detailed", async () => {
    const expandHorizon = vi.fn();
    const { logic, canvas, expansion } = setupNextAct({ expandHorizon });
    logic.nodes = logic.nodes.map((n) => ({
      ...n,
      data: { ...n.data, detailState: "detailed" },
    }));
    // A climax still in outline keeps its Act open (#6063), so finish it too.
    const scenario = canvas.metadata!
      .adventureScenario as AdventureScenarioDocument;
    expect(scenario.climaxSetPieces.length).toBeGreaterThan(0);
    canvas.metadata!.adventureScenario = {
      ...scenario,
      climaxSetPieces: scenario.climaxSetPieces.map((piece) => ({
        ...piece,
        detailState: "detailed",
      })),
    };
    expect(await expansion.expandNextAct("", false)).toBe(false);
    expect(expansion.expansionError).toContain("already detailed");
    expect(expandHorizon).not.toHaveBeenCalled();
  });
});
