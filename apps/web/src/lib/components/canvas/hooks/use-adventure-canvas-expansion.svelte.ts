import type { Edge, Node } from "@xyflow/svelte";
import type { Canvas } from "@codex/canvas-engine";
import { AdventureFlowLayout } from "generator-engine/adventure/adventure-flow-layout";
import { generateAdventureGraphTopology } from "generator-engine/adventure/adventure-graph-generator";
import { validateAdventureGraph } from "generator-engine/adventure/adventure-graph-validator";
import { synthesizeScenarioDocumentFromCanvas } from "generator-engine/adventure/adventure-horizon-canvas";
import { expandAdventureHorizonTarget } from "generator-engine/adventure/adventure-horizon-expand";
import type {
  AdventureEdge,
  AdventureGraphValidationWarning,
  AdventureNode,
} from "generator-engine/adventure/adventure-graph-types";
import type {
  AdventureExpandResult,
  AdventureExpandTarget,
  AdventureScenarioDocument,
} from "generator-engine/adventure/adventure-scenario-types";
import { sameName } from "generator-engine/adventure-name";
import { systemClock, type Clock } from "#lib/utils/runtime-deps.js";
import {
  canvasEdgeToFlowEdge,
  canvasNodeToFlowNode,
  flowEdgeToCanvasEdge,
  flowNodesToCanvasNodes,
} from "../canvas-workspace-helpers";

const ADVENTURE_NODE_TYPES = new Set([
  "situation",
  "location",
  "npc",
  "clue",
  "threat",
  "outcome",
  "adventureNode",
]);

export interface AdventureCanvasExpansionDeps {
  vault: {
    isGuest?: boolean;
    canvases: Record<string, Canvas>;
    entities?: Record<
      string,
      { metadata?: Record<string, unknown> } | undefined
    >;
    saveCanvas: (canvasId: string) => Promise<void>;
    updateEntity?: (
      id: string,
      updates: Record<string, unknown>,
    ) => Promise<unknown> | void;
  };
  canvasRegistry: {
    canvases: Record<string, Canvas>;
  };
  logic: {
    nodes: Node[];
    edges: Edge[];
  };
  getCanvas: () => Canvas | undefined;
  expandHorizon?: (
    doc: AdventureScenarioDocument,
    target: AdventureExpandTarget,
    options: { useAI?: boolean; partyChoices?: string; signal?: AbortSignal },
  ) => Promise<AdventureExpandResult>;
  clock?: Clock;
}

async function defaultExpandHorizon(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
  options: { useAI?: boolean; partyChoices?: string; signal?: AbortSignal },
): Promise<AdventureExpandResult> {
  if (!options.useAI) {
    return expandAdventureHorizonTarget(doc, target, {
      useAI: false,
      partyChoices: options.partyChoices,
      signal: options.signal,
    });
  }
  const { generatorEngine } =
    await import("#lib/services/seo/generator-engine.js");
  return generatorEngine.expandAdventureHorizon(doc, target, options);
}

function resolveCanvasScenarioDoc(
  canvas: Canvas | undefined,
  nodes: Node[],
  edges: Edge[],
): AdventureScenarioDocument {
  const existing = canvas?.metadata?.adventureScenario as
    | AdventureScenarioDocument
    | undefined;
  if (existing) return existing;
  const canvasNodes = flowNodesToCanvasNodes(nodes);
  const canvasEdges = edges.map((e) => flowEdgeToCanvasEdge(e));
  return synthesizeScenarioDocumentFromCanvas(
    canvasNodes as unknown as AdventureNode[],
    canvasEdges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: e.type as AdventureEdge["type"],
      label: e.label,
    })),
    canvas?.metadata,
  );
}

function mergeExpandedFlowGraph(
  logic: { nodes: Node[]; edges: Edge[] },
  result: AdventureExpandResult,
): AdventureGraphValidationWarning[] {
  const topology = generateAdventureGraphTopology(result.output);
  const laidOut = new AdventureFlowLayout().applyLayout(topology);
  const validationWarnings = validateAdventureGraph(laidOut);

  const customFlowNodes = logic.nodes.filter(
    (n) => !ADVENTURE_NODE_TYPES.has(n.type ?? ""),
  );
  const customIds = new Set(customFlowNodes.map((n) => n.id));
  const customFlowEdges = logic.edges.filter(
    (e) => customIds.has(e.source) || customIds.has(e.target),
  );

  logic.nodes = [
    ...laidOut.nodes.map((n) =>
      canvasNodeToFlowNode(
        n as unknown as Parameters<typeof canvasNodeToFlowNode>[0],
      ),
    ),
    ...customFlowNodes,
  ];
  logic.edges = [
    ...laidOut.edges.map((e) =>
      canvasEdgeToFlowEdge({
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.label,
        type: e.type ?? "smoothstep",
      }),
    ),
    ...customFlowEdges,
  ];
  return validationWarnings;
}

async function persistCanvasAndSourceEntity(
  deps: Pick<
    AdventureCanvasExpansionDeps,
    "vault" | "canvasRegistry" | "logic"
  >,
  canvas: Canvas | undefined,
  result: AdventureExpandResult,
  nowMs: number,
) {
  if (!canvas?.id) return;
  const updatedCanvas: Canvas = {
    ...canvas,
    nodes: flowNodesToCanvasNodes(deps.logic.nodes),
    edges: deps.logic.edges.map((e) => flowEdgeToCanvasEdge(e)),
    metadata: {
      ...(canvas.metadata ?? {}),
      adventureScenario: result.document,
      lastHorizonExpandedAt: nowMs,
    },
  };
  deps.vault.canvases[canvas.id] = updatedCanvas;
  deps.canvasRegistry.canvases[canvas.id] = updatedCanvas;
  await deps.vault.saveCanvas(canvas.id);

  const sourceEntityId = updatedCanvas.metadata?.sourceEntityId;
  if (typeof sourceEntityId !== "string" || !sourceEntityId) return;
  if (!deps.vault.updateEntity) return;

  const existingEntity = deps.vault.entities?.[sourceEntityId];
  const lore = [result.output.content, result.output.lore]
    .filter(Boolean)
    .join("\n\n");
  await deps.vault.updateEntity(sourceEntityId, {
    lore,
    metadata: {
      ...(existingEntity?.metadata ?? {}),
      adventureScenario: result.document,
    },
  });
}

export function useAdventureCanvasExpansion({
  vault,
  canvasRegistry,
  logic,
  getCanvas,
  expandHorizon = defaultExpandHorizon,
  clock = systemClock,
}: AdventureCanvasExpansionDeps) {
  let isExpandingNodeId = $state<string | null>(null);
  let expansionError = $state<string | null>(null);
  let warnings = $state<AdventureGraphValidationWarning[]>([]);
  let activeController: AbortController | null = null;
  let requestToken = 0;

  function abort() {
    activeController?.abort();
    activeController = null;
    requestToken += 1;
    isExpandingNodeId = null;
  }

  function clearExpansionError() {
    expansionError = null;
  }

  async function expandNode(
    node: AdventureNode,
    partyChoices = "",
    useAI = true,
  ): Promise<boolean> {
    if (vault.isGuest) {
      expansionError = "Guest sessions cannot expand Horizon nodes.";
      return false;
    }
    if (isExpandingNodeId) return false;

    const canvas = getCanvas();
    const scenarioDoc = resolveCanvasScenarioDoc(
      canvas,
      logic.nodes,
      logic.edges,
    );
    const targetScenarioNode = scenarioDoc.graph.nodes.find(
      (n) =>
        (n.id === node.id ||
          node.id === `node-${n.id}` ||
          sameName(n.title, node.data.title)) &&
        n.detailState === "horizon",
    );
    if (!targetScenarioNode) {
      expansionError = `"${node.data.title}" is already detailed or could not be matched to a Horizon sketch.`;
      return false;
    }

    isExpandingNodeId = node.id;
    expansionError = null;
    const token = ++requestToken;
    const controller = new AbortController();
    activeController = controller;

    try {
      const result = await expandHorizon(
        scenarioDoc,
        { kind: "node", nodeId: targetScenarioNode.id },
        { useAI, partyChoices, signal: controller.signal },
      );
      if (token !== requestToken || controller.signal.aborted) return false;

      warnings = mergeExpandedFlowGraph(logic, result);
      await persistCanvasAndSourceEntity(
        { vault, canvasRegistry, logic },
        canvas,
        result,
        clock.now(),
      );
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return false;
      }
      if (token === requestToken) {
        expansionError =
          error instanceof Error
            ? error.message
            : "Horizon expansion failed. The node was not changed.";
      }
      return false;
    } finally {
      if (token === requestToken) {
        isExpandingNodeId = null;
        activeController = null;
      }
    }
  }

  return {
    expandNode,
    abort,
    clearExpansionError,
    get isExpandingNodeId() {
      return isExpandingNodeId;
    },
    get isExpanding() {
      return isExpandingNodeId !== null;
    },
    get expansionError() {
      return expansionError;
    },
    get warnings() {
      return warnings;
    },
  };
}
