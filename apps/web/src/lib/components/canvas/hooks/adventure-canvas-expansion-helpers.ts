import type { Edge, Node } from "@xyflow/svelte";
import type { Canvas } from "@codex/canvas-engine";
import { AdventureFlowLayout } from "generator-engine/adventure/adventure-flow-layout";
import { generateAdventureGraphTopology } from "generator-engine/adventure/adventure-graph-generator";
import { validateAdventureGraph } from "generator-engine/adventure/adventure-graph-validator";
import {
  reconcileScenarioDocumentWithCanvas,
  synthesizeScenarioDocumentFromCanvas,
} from "generator-engine/adventure/adventure-horizon-canvas";
import { renderAdventureScenarioToOutput } from "generator-engine/adventure/adventure-scenario-renderer";
import { preserveCanvasPlayStateOnNodes } from "generator-engine/adventure/adventure-play-state";
import type {
  AdventureEdge,
  AdventureGraphValidationWarning,
  AdventureNode,
} from "generator-engine/adventure/adventure-graph-types";
import type {
  AdventureExpandResult,
  AdventureScenarioDocument,
} from "generator-engine/adventure/adventure-scenario-types";
import { sameName } from "generator-engine/adventure-name";
import {
  canvasEdgeToFlowEdge,
  canvasNodeToFlowNode,
  flowEdgeToCanvasEdge,
  flowNodesToCanvasNodes,
} from "../canvas-workspace-helpers";
import { isSameValue } from "./adventure-canvas-persistence";

const ADVENTURE_NODE_TYPES = new Set([
  "situation",
  "location",
  "npc",
  "clue",
  "threat",
  "outcome",
  "adventureNode",
]);

const PRESERVABLE_CONCURRENT_DATA_KEYS = [
  "title",
  "summary",
  "description",
  "role",
  "relation",
  "hazard",
  "leverage",
  "dilemma",
  "agenda",
  "wants",
  "tactic",
  "secret",
  "gatedBy",
  "coldOpen",
  "hiddenTruth",
  "midpointTurn",
  "horizon",
] as const;

export interface GraphBaseline {
  nodesById: Map<string, Node>;
  edgeKeys: Set<string>;
  revision: number;
  targetNodeId: string;
}

export interface RebaseExpansionOutcome {
  ok: true;
  warnings: AdventureGraphValidationWarning[];
  addedNodeIds: Set<string>;
  addedEdgeIds: Set<string>;
  changedNodeIds: Set<string>;
  appliedNodesById: Map<string, Node>;
}

export function resolveCanvasScenarioDoc(
  canvas: Canvas | undefined,
  nodes: Node[],
  edges: Edge[],
): AdventureScenarioDocument {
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

/**
 * Reconcile an expansion result against the final rebased Flow graph so the
 * saved Canvas metadata and linked Vault Note derive from one unified document.
 */
export function reconcileFlowGraphToScenarioResult(
  result: AdventureExpandResult,
  nodes: Node[],
  edges: Edge[],
): AdventureExpandResult {
  const canvasNodes = flowNodesToCanvasNodes(nodes);
  const canvasEdges = edges.map((e) => flowEdgeToCanvasEdge(e));
  const mergedDoc = reconcileScenarioDocumentWithCanvas(
    result.document,
    canvasNodes as unknown as AdventureNode[],
    canvasEdges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: e.type as AdventureEdge["type"],
      label: e.label,
    })),
  );
  return {
    ...result,
    document: mergedDoc,
    output: renderAdventureScenarioToOutput(mergedDoc),
  };
}

export function findExpandableHorizonNode(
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

function flowEdgeKey(edge: {
  source: string;
  target: string;
  label?: unknown;
}): string {
  return `${edge.source}->${edge.target}::${String(edge.label ?? "")}`;
}

export function captureGraphBaseline(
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

function applyConcurrentFieldChange(
  nextData: Record<string, unknown>,
  liveData: Record<string, unknown>,
  startedData: Record<string, unknown>,
  key: string,
): void {
  if (isSameValue(liveData[key], startedData[key])) return;
  if (liveData[key] === undefined) delete nextData[key];
  else nextData[key] = liveData[key];
}

function applyConcurrentDataEdits(
  nextData: Record<string, unknown>,
  liveData: Record<string, unknown>,
  startedNode: Node | undefined,
): void {
  if (!startedNode) {
    if (liveData.entityId !== undefined) {
      nextData.entityId = liveData.entityId;
    }
    return;
  }
  const startedData = (startedNode.data ?? {}) as Record<string, unknown>;
  applyConcurrentFieldChange(nextData, liveData, startedData, "entityId");
  for (const key of PRESERVABLE_CONCURRENT_DATA_KEYS) {
    if (Object.hasOwn(liveData, key)) {
      applyConcurrentFieldChange(nextData, liveData, startedData, key);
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

function mergeNonTargetFlowNode(
  liveNode: Node,
  startedNode: Node | undefined,
  laidOutNode: AdventureNode,
): Node {
  const liveData = (liveNode.data ?? {}) as Record<string, unknown>;
  const startedData = (startedNode?.data ?? {}) as Record<string, unknown>;
  const nextData: Record<string, unknown> = { ...liveData };
  let changed = false;

  if (
    laidOutNode.data.agenda !== undefined &&
    liveData.agenda === startedData.agenda &&
    liveData.agenda !== laidOutNode.data.agenda
  ) {
    nextData.agenda = laidOutNode.data.agenda;
    changed = true;
  }

  if (
    liveData.detailState === "horizon" &&
    laidOutNode.data.horizon &&
    JSON.stringify(liveData.horizon) === JSON.stringify(startedData.horizon) &&
    JSON.stringify(liveData.horizon) !==
      JSON.stringify(laidOutNode.data.horizon)
  ) {
    nextData.horizon = laidOutNode.data.horizon;
    changed = true;
  }

  return changed ? { ...liveNode, data: nextData } : liveNode;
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
    : mergeNonTargetFlowNode(liveNode, startedNode, laidOutMatch);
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

const HYDRATION_LINK_DATA_KEYS = [
  "entityId",
  "entityCategory",
  "hydrationKindOverride",
  "hydratedAt",
  "hydratedVisibility",
] as const;

function mergeHydrationLinkData(prev: Node, nextNode: Node): Node {
  const nextData = (nextNode.data ?? {}) as Record<string, unknown>;
  const prevData = (prev.data ?? {}) as Record<string, unknown>;
  let changed = false;
  const patched: Record<string, unknown> = { ...nextData };
  for (const key of HYDRATION_LINK_DATA_KEYS) {
    if (patched[key] === undefined && prevData[key] !== undefined) {
      patched[key] = prevData[key];
      changed = true;
    }
  }
  return changed ? { ...nextNode, data: patched } : nextNode;
}

function titleMatchKey(node: Node): string {
  const data = (node.data ?? {}) as Record<string, unknown>;
  const title = String(data.title ?? "")
    .trim()
    .toLowerCase();
  if (!title) return "";
  return `${String(data.type ?? node.type ?? "")}::${title}`;
}

/** Nodes keyed by type + title, keeping only keys that occur exactly once. */
function uniqueByTitleKey(nodes: readonly Node[]): Map<string, Node> {
  const seen = new Map<string, Node | null>();
  for (const node of nodes) {
    const key = titleMatchKey(node);
    if (key) seen.set(key, seen.has(key) ? null : node);
  }
  const unique = new Map<string, Node>();
  for (const [key, node] of seen) if (node) unique.set(key, node);
  return unique;
}

/**
 * Preserves Vault hydration links (`entityId`, `entityCategory`, overrides)
 * across Horizon graph re-layouts. Nodes match by ID; a node whose ID changed
 * matches by type + title only when exactly one vanished previous node and
 * one new node share it. Ambiguous links are left unset, never shared.
 */
export function preserveHydratedNodeLinks(
  previousNodes: readonly Node[],
  nextNodes: Node[],
): Node[] {
  const prevById = new Map(previousNodes.map((n) => [n.id, n]));
  const nextIds = new Set(nextNodes.map((n) => n.id));
  const vanishedByKey = uniqueByTitleKey(
    previousNodes.filter((n) => !nextIds.has(n.id)),
  );
  const newByKey = uniqueByTitleKey(
    nextNodes.filter((n) => !prevById.has(n.id)),
  );

  return nextNodes.map((nextNode) => {
    const byId = prevById.get(nextNode.id);
    if (byId) return mergeHydrationLinkData(byId, nextNode);
    const key = titleMatchKey(nextNode);
    const prev =
      key && newByKey.get(key) === nextNode
        ? vanishedByKey.get(key)
        : undefined;
    return prev ? mergeHydrationLinkData(prev, nextNode) : nextNode;
  });
}

export function rebaseExpandedFlowGraph(
  logic: { nodes: Node[]; edges: Edge[] },
  result: AdventureExpandResult,
  baseline: GraphBaseline,
): RebaseExpansionOutcome | { ok: false } {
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

  const changedNodeIds = new Set<string>();
  const addedNodeIds = new Set<string>();
  const mergedNodes: Node[] = logic.nodes.map((liveNode) => {
    const nextNode = rebaseSingleLiveNode(
      liveNode,
      laidOutById,
      laidOutByTitle,
      targetedIds,
      baseline,
    );
    if (nextNode !== liveNode) changedNodeIds.add(liveNode.id);
    return nextNode;
  });

  for (const laidOutNode of laidOut.nodes) {
    if (
      !liveById.has(laidOutNode.id) &&
      !baseline.nodesById.has(laidOutNode.id)
    ) {
      addedNodeIds.add(laidOutNode.id);
      mergedNodes.push(
        canvasNodeToFlowNode(
          laidOutNode as unknown as Parameters<typeof canvasNodeToFlowNode>[0],
        ),
      );
    }
  }

  const preservedNodes = preserveCanvasPlayStateOnNodes(
    preserveHydratedNodeLinks(
      logic.nodes,
      mergedNodes,
    ) as unknown as AdventureNode[],
    logic.nodes as unknown as AdventureNode[],
  ) as unknown as Node[];
  const mergedNodeIds = new Set(preservedNodes.map((n) => n.id));
  const appendedEdges = collectAppendedEdges(
    laidOut.edges,
    logic.edges,
    mergedNodeIds,
    baseline.edgeKeys,
  );
  const addedEdgeIds = new Set(appendedEdges.map((e) => e.id));
  const appliedNodesById = new Map(
    preservedNodes
      .filter((n) => changedNodeIds.has(n.id))
      .map((n) => [n.id, structuredClone(n)]),
  );

  logic.nodes = preservedNodes;
  logic.edges = [...logic.edges, ...appendedEdges];
  return {
    ok: true,
    warnings: validationWarnings,
    addedNodeIds,
    addedEdgeIds,
    changedNodeIds,
    appliedNodesById,
  };
}
