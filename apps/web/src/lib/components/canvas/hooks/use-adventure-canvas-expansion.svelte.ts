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

interface GraphBaseline {
  nodesById: Map<string, Node>;
  edgeKeys: Set<string>;
  revision: number;
  targetNodeId: string;
}

function flowEdgeKey(edge: {
  source: string;
  target: string;
  label?: unknown;
}): string {
  return `${edge.source}->${edge.target}::${String(edge.label ?? "")}`;
}

function captureGraphBaseline(
  canvas: Canvas | undefined,
  logic: { nodes: Node[]; edges: Edge[] },
  targetNodeId: string,
): GraphBaseline {
  const rev = canvas?.metadata?.graphRevision;
  return {
    nodesById: new Map(logic.nodes.map((n) => [n.id, structuredClone(n)])),
    edgeKeys: new Set(logic.edges.map(flowEdgeKey)),
    revision: typeof rev === "number" ? rev : 0,
    targetNodeId,
  };
}

function resolveTargetedLaidOutIds(
  result: AdventureExpandResult,
  targetNodeId: string,
  laidOutNodes: readonly AdventureNode[],
): Set<string> {
  const expandedScenarioIds = new Set(result.expandedNodeIds);
  const expandedTitles = new Set(
    result.document.graph.nodes
      .filter((n) => expandedScenarioIds.has(n.id))
      .map((n) => n.title.toLowerCase()),
  );
  const targeted = new Set<string>([targetNodeId]);
  for (const laidOutNode of laidOutNodes) {
    const strippedId = laidOutNode.id.replace(/^node-/, "");
    if (
      expandedScenarioIds.has(laidOutNode.id) ||
      expandedScenarioIds.has(strippedId) ||
      expandedTitles.has(laidOutNode.data.title.toLowerCase())
    ) {
      targeted.add(laidOutNode.id);
    }
  }
  return targeted;
}

const PRESERVABLE_CONCURRENT_DATA_KEYS = [
  "title",
  "description",
  "role",
  "wants",
  "secret",
  "leverage",
  "dilemma",
] as const;

function applyConcurrentDataEdits(
  nextData: Record<string, unknown>,
  liveData: Record<string, unknown>,
  startedNode: Node | undefined,
): void {
  if (liveData.entityId !== undefined) {
    nextData.entityId = liveData.entityId;
  }
  if (!startedNode) return;
  const startedData = (startedNode.data ?? {}) as Record<string, unknown>;
  for (const key of PRESERVABLE_CONCURRENT_DATA_KEYS) {
    if (liveData[key] !== undefined && liveData[key] !== startedData[key]) {
      nextData[key] = liveData[key];
    }
  }
}

function mergeTargetedFlowNode(
  liveNode: Node,
  startedNode: Node | undefined,
  laidOutNode: AdventureNode,
): Node {
  const laidOutFlow = canvasNodeToFlowNode(
    laidOutNode as unknown as Parameters<typeof canvasNodeToFlowNode>[0],
  );
  const liveData = (liveNode.data ?? {}) as Record<string, unknown>;
  const nextData: Record<string, unknown> = {
    ...((laidOutFlow.data ?? {}) as Record<string, unknown>),
  };
  applyConcurrentDataEdits(nextData, liveData, startedNode);

  return {
    ...laidOutFlow,
    id: liveNode.id,
    position: liveNode.position ?? laidOutFlow.position,
    data: nextData,
  };
}

function mergeUnexpandedHorizonData(
  liveNode: Node,
  startedNode: Node | undefined,
  laidOutNode: AdventureNode,
): Node {
  const liveData = (liveNode.data ?? {}) as Record<string, unknown>;
  const startedData = (startedNode?.data ?? {}) as Record<string, unknown>;
  if (
    liveData.detailState !== "horizon" ||
    !laidOutNode.data.horizon ||
    JSON.stringify(liveData.horizon) !== JSON.stringify(startedData.horizon)
  ) {
    return liveNode;
  }
  return {
    ...liveNode,
    data: { ...liveData, horizon: laidOutNode.data.horizon },
  };
}

function rebaseSingleLiveNode(
  liveNode: Node,
  laidOutById: ReadonlyMap<string, AdventureNode>,
  laidOutByTitle: ReadonlyMap<string, AdventureNode>,
  targetedIds: ReadonlySet<string>,
  baseline: GraphBaseline,
): Node {
  if (!ADVENTURE_NODE_TYPES.has(liveNode.type ?? "")) return liveNode;
  const liveTitle = String(
    (liveNode.data as Record<string, unknown> | undefined)?.title ?? "",
  ).toLowerCase();
  const laidOutMatch =
    laidOutById.get(liveNode.id) ?? laidOutByTitle.get(liveTitle);
  if (!laidOutMatch) return liveNode;
  const startedNode = baseline.nodesById.get(liveNode.id);
  const isTarget =
    targetedIds.has(laidOutMatch.id) || liveNode.id === baseline.targetNodeId;
  return isTarget
    ? mergeTargetedFlowNode(liveNode, startedNode, laidOutMatch)
    : mergeUnexpandedHorizonData(liveNode, startedNode, laidOutMatch);
}

function collectAppendedEdges(
  laidOutEdges: readonly AdventureEdge[],
  liveEdges: readonly Edge[],
  mergedNodeIds: ReadonlySet<string>,
  baselineEdgeKeys: ReadonlySet<string>,
): Edge[] {
  const currentEdgeIds = new Set(liveEdges.map((e) => e.id));
  const currentEdgeKeys = new Set(liveEdges.map(flowEdgeKey));
  const appended: Edge[] = [];
  for (const edge of laidOutEdges) {
    const key = flowEdgeKey(edge);
    if (
      !mergedNodeIds.has(edge.source) ||
      !mergedNodeIds.has(edge.target) ||
      currentEdgeIds.has(edge.id) ||
      currentEdgeKeys.has(key) ||
      baselineEdgeKeys.has(key)
    ) {
      continue;
    }
    appended.push(
      canvasEdgeToFlowEdge({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label,
        type: edge.type ?? "smoothstep",
      }),
    );
  }
  return appended;
}

function rebaseExpandedFlowGraph(
  logic: { nodes: Node[]; edges: Edge[] },
  result: AdventureExpandResult,
  baseline: GraphBaseline,
): { ok: true; warnings: AdventureGraphValidationWarning[] } | { ok: false } {
  const liveById = new Map(logic.nodes.map((n) => [n.id, n]));
  if (!liveById.has(baseline.targetNodeId)) {
    return { ok: false };
  }

  const topology = generateAdventureGraphTopology(result.output);
  const laidOut = new AdventureFlowLayout().applyLayout(topology);
  const validationWarnings = validateAdventureGraph(laidOut);

  const targetedIds = resolveTargetedLaidOutIds(
    result,
    baseline.targetNodeId,
    laidOut.nodes,
  );
  const laidOutById = new Map(laidOut.nodes.map((n) => [n.id, n]));
  const laidOutByTitle = new Map(
    laidOut.nodes.map((n) => [n.data.title.toLowerCase(), n]),
  );

  const mergedNodes: Node[] = logic.nodes.map((liveNode) =>
    rebaseSingleLiveNode(
      liveNode,
      laidOutById,
      laidOutByTitle,
      targetedIds,
      baseline,
    ),
  );

  for (const laidOutNode of laidOut.nodes) {
    if (
      !liveById.has(laidOutNode.id) &&
      !baseline.nodesById.has(laidOutNode.id)
    ) {
      mergedNodes.push(
        canvasNodeToFlowNode(
          laidOutNode as unknown as Parameters<typeof canvasNodeToFlowNode>[0],
        ),
      );
    }
  }

  const mergedNodeIds = new Set(mergedNodes.map((n) => n.id));
  const appendedEdges = collectAppendedEdges(
    laidOut.edges,
    logic.edges,
    mergedNodeIds,
    baseline.edgeKeys,
  );

  logic.nodes = mergedNodes;
  logic.edges = [...logic.edges, ...appendedEdges];
  return { ok: true, warnings: validationWarnings };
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
    "vault" | "canvasRegistry" | "logic" | "getCanvas"
  >,
  canvasId: string,
  snapshot: ExpansionRollbackSnapshot,
): AdventureGraphValidationWarning[] {
  if (deps.getCanvas()?.id === canvasId) {
    deps.logic.nodes = snapshot.nodes;
    deps.logic.edges = snapshot.edges;
  }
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
  nextRevision: number,
): Canvas {
  return {
    ...canvas,
    nodes: flowNodesToCanvasNodes(logic.nodes),
    edges: logic.edges.map((e) => flowEdgeToCanvasEdge(e)),
    metadata: {
      ...(canvas.metadata ?? {}),
      adventureScenario: result.document,
      lastHorizonExpandedAt: nowMs,
      graphRevision: nextRevision,
    },
  };
}

async function saveCanvasWithRollback(
  deps: Pick<
    AdventureCanvasExpansionDeps,
    "vault" | "canvasRegistry" | "logic" | "getCanvas"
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
  nextRevision: number,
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
  const updatedCanvas = buildUpdatedCanvas(
    canvas,
    deps.logic,
    result,
    nowMs,
    nextRevision,
  );
  const canvasSave = await saveCanvasWithRollback(
    deps,
    canvas.id,
    updatedCanvas,
    snapshot,
  );
  if (!canvasSave.ok) return canvasSave;
  // Once the Canvas write has committed, always finish syncing its captured
  // linked Note even if the user switched Canvases while saveCanvas flushed.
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
    baseline: GraphBaseline,
    isCurrentRequest: () => boolean,
  ): Promise<boolean> {
    const snapshot = captureSnapshot(capturedCanvasId);
    const rebased = rebaseExpandedFlowGraph(logic, result, baseline);
    if (!rebased.ok) {
      expansionError =
        "The target Horizon node was removed before expansion finished.";
      return false;
    }
    warnings = rebased.warnings;

    const persisted = await persistCanvasAndSourceEntity(
      { vault, canvasRegistry, logic, getCanvas },
      canvas,
      result,
      clock.now(),
      baseline.revision + 1,
      snapshot,
      isCurrentRequest,
    );
    if (persisted.ok) return true;

    if (persisted.restoredWarnings && getCanvas()?.id === capturedCanvasId) {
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
    const baseline = captureGraphBaseline(canvas, logic, node.id);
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
        baseline,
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
