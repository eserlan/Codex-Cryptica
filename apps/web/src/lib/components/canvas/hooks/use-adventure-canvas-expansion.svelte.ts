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
import { onlineStatus } from "#lib/stores/online.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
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
    saveCanvas: (canvasId: string) => Promise<boolean | void>;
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

interface ExpansionRollbackSnapshot {
  nodes: Node[];
  edges: Edge[];
  warnings: AdventureGraphValidationWarning[];
  vaultCanvas: Canvas | undefined;
  registryCanvas: Canvas | undefined;
}

function restoreExpansionSnapshot(
  deps: Pick<
    AdventureCanvasExpansionDeps,
    "vault" | "canvasRegistry" | "logic"
  >,
  canvasId: string,
  snapshot: ExpansionRollbackSnapshot,
): AdventureGraphValidationWarning[] {
  deps.logic.nodes = snapshot.nodes;
  deps.logic.edges = snapshot.edges;
  if (snapshot.vaultCanvas) {
    deps.vault.canvases[canvasId] = snapshot.vaultCanvas;
  } else {
    delete deps.vault.canvases[canvasId];
  }
  if (snapshot.registryCanvas) {
    deps.canvasRegistry.canvases[canvasId] = snapshot.registryCanvas;
  } else {
    delete deps.canvasRegistry.canvases[canvasId];
  }
  return snapshot.warnings;
}

function isRemoteAiEnabled(): boolean {
  const navigatorOnline = typeof navigator === "undefined" || navigator.onLine;
  return (
    onlineStatus.current && navigatorOnline && !discoveryPolicyStore.aiDisabled
  );
}

function findExpandableHorizonNode(
  doc: AdventureScenarioDocument,
  node: AdventureNode,
) {
  return doc.graph.nodes.find(
    (n) =>
      n.detailState === "horizon" &&
      n.kind !== "outcome" &&
      (n.id === node.id ||
        node.id === `node-${n.id}` ||
        sameName(n.title, node.data.title)),
  );
}

function buildUpdatedCanvas(
  canvas: Canvas,
  logic: { nodes: Node[]; edges: Edge[] },
  result: AdventureExpandResult,
  nowMs: number,
): Canvas {
  return {
    ...canvas,
    nodes: flowNodesToCanvasNodes(logic.nodes),
    edges: logic.edges.map((e) => flowEdgeToCanvasEdge(e)),
    metadata: {
      ...(canvas.metadata ?? {}),
      adventureScenario: result.document,
      lastHorizonExpandedAt: nowMs,
    },
  };
}

async function saveCanvasWithRollback(
  deps: Pick<
    AdventureCanvasExpansionDeps,
    "vault" | "canvasRegistry" | "logic"
  >,
  canvasId: string,
  updatedCanvas: Canvas,
  snapshot: ExpansionRollbackSnapshot,
): Promise<
  | { ok: true }
  | {
      ok: false;
      error: string;
      restoredWarnings: AdventureGraphValidationWarning[];
    }
> {
  deps.vault.canvases[canvasId] = updatedCanvas;
  deps.canvasRegistry.canvases[canvasId] = updatedCanvas;

  let canvasSaved: boolean;
  try {
    const saved = await deps.vault.saveCanvas(canvasId);
    canvasSaved = saved !== false;
  } catch {
    canvasSaved = false;
  }
  if (canvasSaved) return { ok: true };

  return {
    ok: false,
    error:
      "Failed to save Canvas changes. The Canvas and linked Note were not updated.",
    restoredWarnings: restoreExpansionSnapshot(deps, canvasId, snapshot),
  };
}

async function syncLinkedSourceEntity(
  vault: AdventureCanvasExpansionDeps["vault"],
  updatedCanvas: Canvas,
  result: AdventureExpandResult,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sourceEntityId = updatedCanvas.metadata?.sourceEntityId;
  if (
    typeof sourceEntityId !== "string" ||
    !sourceEntityId ||
    !vault.updateEntity
  ) {
    return { ok: true };
  }
  const existingEntity = vault.entities?.[sourceEntityId];
  const lore = [result.output.content, result.output.lore]
    .filter(Boolean)
    .join("\n\n");
  try {
    await vault.updateEntity(sourceEntityId, {
      lore,
      metadata: {
        ...(existingEntity?.metadata ?? {}),
        adventureScenario: result.document,
      },
    });
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        "Canvas was saved, but syncing the linked Note failed (partial write). Re-save or reload to match the linked Note.",
    };
  }
}

async function persistCanvasAndSourceEntity(
  deps: Pick<
    AdventureCanvasExpansionDeps,
    "vault" | "canvasRegistry" | "logic" | "getCanvas"
  >,
  canvas: Canvas | undefined,
  result: AdventureExpandResult,
  nowMs: number,
  snapshot: ExpansionRollbackSnapshot,
  isCurrentRequest: () => boolean,
): Promise<
  | { ok: true }
  | {
      ok: false;
      error: string;
      restoredWarnings?: AdventureGraphValidationWarning[];
    }
> {
  if (!canvas?.id || !isCurrentRequest()) {
    return {
      ok: false,
      error: "Canvas changed before expansion could be saved.",
    };
  }
  const updatedCanvas = buildUpdatedCanvas(canvas, deps.logic, result, nowMs);
  const canvasSave = await saveCanvasWithRollback(
    deps,
    canvas.id,
    updatedCanvas,
    snapshot,
  );
  if (!canvasSave.ok) return canvasSave;
  if (!isCurrentRequest()) return { ok: false, error: "" };
  return syncLinkedSourceEntity(deps.vault, updatedCanvas, result);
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

  function captureSnapshot(
    canvasId: string | undefined,
  ): ExpansionRollbackSnapshot {
    return {
      nodes: logic.nodes,
      edges: logic.edges,
      warnings,
      vaultCanvas: canvasId ? vault.canvases[canvasId] : undefined,
      registryCanvas: canvasId ? canvasRegistry.canvases[canvasId] : undefined,
    };
  }

  async function applyAndPersistExpansion(
    canvas: Canvas | undefined,
    capturedCanvasId: string | undefined,
    result: AdventureExpandResult,
    isCurrentRequest: () => boolean,
  ): Promise<boolean> {
    const snapshot = captureSnapshot(capturedCanvasId);
    warnings = mergeExpandedFlowGraph(logic, result);

    const persisted = await persistCanvasAndSourceEntity(
      { vault, canvasRegistry, logic, getCanvas },
      canvas,
      result,
      clock.now(),
      snapshot,
      isCurrentRequest,
    );
    if (persisted.ok) return true;

    if (persisted.restoredWarnings) {
      warnings = persisted.restoredWarnings;
    }
    if (persisted.error && getCanvas()?.id === capturedCanvasId) {
      expansionError = persisted.error;
    }
    return false;
  }

  function canStartExpansion(node: AdventureNode, useAI: boolean): boolean {
    if (vault.isGuest) {
      expansionError = "Guest sessions cannot expand Horizon nodes.";
      return false;
    }
    if (isExpandingNodeId) return false;
    if (useAI && !isRemoteAiEnabled()) {
      expansionError =
        "AI expansion is unavailable while offline or when AI is disabled. Use Expand Locally instead.";
      return false;
    }
    return Boolean(node.id);
  }

  async function expandNode(
    node: AdventureNode,
    partyChoices = "",
    useAI = true,
  ): Promise<boolean> {
    if (!canStartExpansion(node, useAI)) return false;

    const canvas = getCanvas();
    const capturedCanvasId = canvas?.id;
    const scenarioDoc = resolveCanvasScenarioDoc(
      canvas,
      logic.nodes,
      logic.edges,
    );
    const targetScenarioNode = findExpandableHorizonNode(scenarioDoc, node);
    if (!targetScenarioNode) {
      expansionError = `"${node.data.title}" is already detailed or could not be matched to an expandable Horizon sketch.`;
      return false;
    }

    isExpandingNodeId = node.id;
    expansionError = null;
    const token = ++requestToken;
    const controller = new AbortController();
    activeController = controller;
    const isCurrentRequest = () =>
      token === requestToken &&
      !controller.signal.aborted &&
      getCanvas()?.id === capturedCanvasId;

    try {
      const result = await expandHorizon(
        scenarioDoc,
        { kind: "node", nodeId: targetScenarioNode.id },
        { useAI, partyChoices, signal: controller.signal },
      );
      if (!isCurrentRequest()) return false;
      return await applyAndPersistExpansion(
        canvas,
        capturedCanvasId,
        result,
        isCurrentRequest,
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return false;
      }
      if (token === requestToken && getCanvas()?.id === capturedCanvasId) {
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
