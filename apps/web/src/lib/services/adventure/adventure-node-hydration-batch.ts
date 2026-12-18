/**
 * Act I batch orchestration for Adventure Canvas node hydration (#6026).
 * Each item is atomic: it either ends linked and counted, or leaves nothing.
 */

import type {
  AdventureNode,
  PlannedVaultConnection,
} from "generator-engine/adventure";
import { throwIfAborted } from "generator-engine/staged-runtime";
import type { LoadedAdventureArtworkCatalogue } from "./adventure-node-artwork";
import type {
  CanvasLikeNode,
  HydrateCanvasNodeParams,
  HydrateCanvasNodeResult,
  LiveCanvasGraph,
  MaterializeActOneParams,
  MaterializeActOneResult,
} from "./adventure-node-hydration-contracts";
import {
  buildBatchResult,
  collectActOneTargets,
  isAbortError,
} from "./adventure-node-hydration-helpers";

export interface ActOneBatchHost {
  readonly isGuest: boolean;
  readonly entities: Parameters<typeof collectActOneTargets>[1];
  loadGraph(params: MaterializeActOneParams): LiveCanvasGraph;
  /** The stored Canvas graph, or null when there is none. */
  readStoredGraph(canvasId: string): LiveCanvasGraph | null;
  /** Loads artwork; `localOnly` must not touch the network. */
  loadCatalogue(localOnly: boolean): Promise<LoadedAdventureArtworkCatalogue>;
  isAIEffective(useAI: boolean | undefined): boolean;
  hydrateNode(
    params: HydrateCanvasNodeParams,
    catalogue: LoadedAdventureArtworkCatalogue,
  ): Promise<HydrateCanvasNodeResult>;
}

interface BatchAccumulator {
  totalCount: number;
  createdEntityIds: string[];
  createdConnections: PlannedVaultConnection[];
  warnings: string[];
  skippedCount: number;
  /** Errors for items that could not be saved, in order. */
  failures: string[];
  /** Unlinked entries the user must remove by hand. */
  recovery: string[];
}

function toResult(
  acc: BatchAccumulator,
  extra: Partial<MaterializeActOneResult>,
): MaterializeActOneResult {
  const { failures: _failures, recovery, ...counts } = acc;
  return buildBatchResult({
    ...counts,
    hydratedCount: acc.createdEntityIds.length,
    ...(recovery.length > 0 ? { recoveryMessage: recovery.join(" ") } : {}),
    ...extra,
  });
}

type GraphEdge = LiveCanvasGraph["edges"][number];

/**
 * Working state for one batch, built once: node lookup and each node's
 * incident edges, so a step touches only its target's neighbourhood instead
 * of rescanning the whole Canvas.
 */
interface BatchGraphIndex {
  nodes: Map<string, CanvasLikeNode>;
  incident: Map<string, GraphEdge[]>;
  edges: readonly GraphEdge[];
}

function indexBatchGraph(graph: LiveCanvasGraph): BatchGraphIndex {
  const incident = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    for (const id of new Set([edge.source, edge.target])) {
      const list = incident.get(id);
      if (list) list.push(edge);
      else incident.set(id, [edge]);
    }
  }
  return {
    nodes: new Map(graph.nodes.map((n) => [n.id, n])),
    incident,
    edges: graph.edges,
  };
}

/** The target, its neighbours and the edges between them. */
function neighbourhood(index: BatchGraphIndex, nodeId: string) {
  const edges = index.incident.get(nodeId) ?? [];
  const ids = new Set([nodeId, ...edges.flatMap((e) => [e.source, e.target])]);
  const nodes = [...ids].flatMap((id) => {
    const node = index.nodes.get(id);
    return node ? [node] : [];
  });
  return { nodes, edges };
}

async function runStep(
  host: ActOneBatchHost,
  params: MaterializeActOneParams,
  index: BatchGraphIndex,
  target: AdventureNode,
  catalogue: LoadedAdventureArtworkCatalogue,
): Promise<{ ok: true; result: HydrateCanvasNodeResult } | { ok: false }> {
  // Start each step from the latest on-screen node data (edits made while
  // earlier items ran), keeping the edge index built at batch start.
  for (const node of params.getLiveGraph?.().nodes ?? [])
    index.nodes.set(node.id, node);
  const local = neighbourhood(index, target.id);
  try {
    const result = await host.hydrateNode(
      {
        canvasId: params.canvasId,
        nodeId: target.id,
        nodes: local.nodes,
        edges: local.edges,
        canvas: params.canvas,
        useAI: params.useAI,
        signal: params.signal,
        // Saving a link always reads the whole, current graph.
        getLiveGraph:
          params.getLiveGraph ??
          (() =>
            host.readStoredGraph(params.canvasId) ?? {
              nodes: [...index.nodes.values()],
              edges: index.edges,
            }),
        onNodeDataPersisted: (id, linkPatch) => {
          const node = index.nodes.get(id);
          if (node)
            index.nodes.set(id, {
              ...node,
              data: { ...(node.data as object), ...linkPatch },
            });
          params.onNodeDataPersisted?.(id, linkPatch);
        },
      },
      catalogue,
    );
    return { ok: true, result };
  } catch (error) {
    if (isAbortError(error, params.signal)) return { ok: false };
    throw error;
  }
}

/** Records one item; returns a final result when the batch must stop. */
function recordOutcome(
  result: HydrateCanvasNodeResult,
  acc: BatchAccumulator,
): MaterializeActOneResult | null {
  if (!result.ok) {
    if (result.reason === "vault_changed") {
      return toResult(acc, { ok: false, error: result.error });
    }
    if (result.reason === "orphaned_entry") acc.recovery.push(result.error);
    acc.failures.push(result.error);
    acc.warnings.push(result.error);
    acc.skippedCount += 1;
    return null;
  }
  if (!result.reusedExisting) acc.createdEntityIds.push(result.entityId);
  acc.createdConnections.push(...result.createdConnections);
  acc.warnings.push(...result.warnings);
  return null;
}

export async function materializeActOneBatch(
  host: ActOneBatchHost,
  params: MaterializeActOneParams,
): Promise<MaterializeActOneResult> {
  throwIfAborted(params.signal);
  if (host.isGuest) {
    return buildBatchResult({
      ok: false,
      error: "Guest sessions cannot materialize entities into the Vault.",
    });
  }
  const start = host.loadGraph(params);
  const targets = collectActOneTargets(start.nodes, host.entities);
  if (targets.length === 0) return buildBatchResult();

  const catalogue = await host.loadCatalogue(!host.isAIEffective(params.useAI));
  throwIfAborted(params.signal);

  const acc: BatchAccumulator = {
    totalCount: targets.length,
    createdEntityIds: [],
    createdConnections: [],
    warnings: [],
    skippedCount: 0,
    failures: [],
    recovery: [],
  };
  const stopped = () => toResult(acc, { ok: false, aborted: true });

  const graphIndex = indexBatchGraph(start);
  for (const [index, target] of targets.entries()) {
    if (params.signal?.aborted) return stopped();
    params.onProgress?.({
      done: index,
      total: targets.length,
      currentTitle: target.data.title || "Untitled Node",
      nodeId: target.id,
    });
    const step = await runStep(host, params, graphIndex, target, catalogue);
    if (!step.ok) return stopped();
    const final = recordOutcome(step.result, acc);
    if (final) return final;
  }

  params.onProgress?.({
    done: targets.length,
    total: targets.length,
    currentTitle: "",
    nodeId: "",
  });
  // Failed items are reported, never shown as "already in your Vault".
  const failed = acc.failures.length;
  return toResult(acc, {
    ok: !(failed > 0 && acc.createdEntityIds.length === 0),
    ...(failed > 0 ? { error: acc.failures[0] } : {}),
  });
}
