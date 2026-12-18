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
}

type StepOutcome =
  | { ok: true; result: HydrateCanvasNodeResult; nextNodes: CanvasLikeNode[] }
  | { ok: false };

async function runStep(
  host: ActOneBatchHost,
  params: MaterializeActOneParams,
  graph: { nodes: CanvasLikeNode[]; edges: LiveCanvasGraph["edges"] },
  target: AdventureNode,
  catalogue: LoadedAdventureArtworkCatalogue,
): Promise<StepOutcome> {
  let nextNodes = graph.nodes;
  try {
    const result = await host.hydrateNode(
      {
        canvasId: params.canvasId,
        nodeId: target.id,
        nodes: nextNodes,
        edges: graph.edges,
        canvas: params.canvas,
        useAI: params.useAI,
        signal: params.signal,
        getLiveGraph: params.getLiveGraph,
        onNodeDataPersisted: (id, linkPatch) => {
          nextNodes = nextNodes.map((n) =>
            n.id === id
              ? { ...n, data: { ...(n.data as object), ...linkPatch } }
              : n,
          );
          params.onNodeDataPersisted?.(id, linkPatch);
        },
      },
      catalogue,
    );
    return { ok: true, result, nextNodes };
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
      return buildBatchResult({
        ...acc,
        ok: false,
        hydratedCount: acc.createdEntityIds.length,
        error: result.error,
      });
    }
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
  };
  const stopped = () =>
    buildBatchResult({
      ...acc,
      ok: false,
      aborted: true,
      hydratedCount: acc.createdEntityIds.length,
    });

  let nodes = [...start.nodes];
  for (const [index, target] of targets.entries()) {
    if (params.signal?.aborted) return stopped();
    params.onProgress?.({
      done: index,
      total: targets.length,
      currentTitle: target.data.title || "Untitled Node",
      nodeId: target.id,
    });
    const step = await runStep(
      host,
      params,
      { nodes, edges: start.edges },
      target,
      catalogue,
    );
    if (!step.ok) return stopped();
    nodes = step.nextNodes;
    const final = recordOutcome(step.result, acc);
    if (final) return final;
  }

  params.onProgress?.({
    done: targets.length,
    total: targets.length,
    currentTitle: "",
    nodeId: "",
  });
  return buildBatchResult({
    ...acc,
    hydratedCount: acc.createdEntityIds.length,
  });
}
