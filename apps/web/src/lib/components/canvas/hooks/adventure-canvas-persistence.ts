import type { Edge, Node } from "@xyflow/svelte";
import type { Canvas } from "@codex/canvas-engine";
import type { AdventureGraphValidationWarning } from "generator-engine/adventure/adventure-graph-types";
import type {
  AdventureExpandResult,
  AdventureExpandTarget,
  AdventureScenarioDocument,
} from "generator-engine/adventure/adventure-scenario-types";
import type { Clock } from "#lib/utils/runtime-deps.js";
import {
  flowEdgeToCanvasEdge,
  flowNodesToCanvasNodes,
} from "../canvas-workspace-helpers";

export interface AdventureCanvasExpansionDeps {
  vault: {
    isGuest?: boolean;
    activeVaultId?: string | null;
    canvases: Record<string, Canvas>;
    entities?: Record<
      string,
      { metadata?: Record<string, unknown> } | undefined
    >;
    saveCanvas: (
      canvasId: string,
      options?: { explicitVaultId?: string },
    ) => Promise<boolean | void>;
    updateEntity?: (
      id: string,
      updates: Record<string, unknown>,
    ) => Promise<boolean | unknown> | boolean | void;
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

export interface ExpansionRollbackSnapshot {
  nodes: Node[];
  edges: Edge[];
  warnings: AdventureGraphValidationWarning[];
  vaultCanvas: Canvas | undefined;
  registryCanvas: Canvas | undefined;
  addedNodeIds: ReadonlySet<string>;
  addedEdgeIds: ReadonlySet<string>;
  changedNodeIds: ReadonlySet<string>;
  appliedNodesById: ReadonlyMap<string, Node>;
}

const SAVE_CONFLICT_ERROR =
  "Failed to save Horizon expansion because the Canvas changed during save. Your newer edits were kept.";

export function isSameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (typeof a !== "object") return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function rollbackSingleNode(
  liveNode: Node,
  prevNode: Node | undefined,
  appliedNode: Node | undefined,
): Node {
  if (!prevNode || !appliedNode) return liveNode;
  const liveData = (liveNode.data ?? {}) as Record<string, unknown>;
  const prevData = (prevNode.data ?? {}) as Record<string, unknown>;
  const appliedData = (appliedNode.data ?? {}) as Record<string, unknown>;
  const nextData: Record<string, unknown> = { ...liveData };
  const keys = new Set([...Object.keys(prevData), ...Object.keys(appliedData)]);

  for (const key of keys) {
    if (isSameValue(appliedData[key], prevData[key])) continue;
    if (!isSameValue(liveData[key], appliedData[key])) continue;
    if (prevData[key] === undefined) {
      delete nextData[key];
    } else {
      nextData[key] = prevData[key];
    }
  }
  return { ...liveNode, data: nextData };
}

function isCanvasRevisionCurrent(
  deps: PersistenceDeps,
  canvasId: string,
  expectedRevision: number,
): boolean {
  const vaultRev = deps.vault.canvases[canvasId]?.metadata?.graphRevision;
  if (vaultRev !== expectedRevision) return false;
  const liveCanvas = deps.getCanvas();
  if (liveCanvas?.id === canvasId) {
    return liveCanvas.metadata?.graphRevision === expectedRevision;
  }
  return true;
}

function restoreRegistryCanvas(
  store: Record<string, Canvas>,
  canvasId: string,
  prior: Canvas | undefined,
  logic: { nodes: Node[]; edges: Edge[] },
  preserveLogicGraph: boolean,
): void {
  if (!prior) {
    delete store[canvasId];
    return;
  }
  store[canvasId] = preserveLogicGraph
    ? {
        ...prior,
        nodes: flowNodesToCanvasNodes(logic.nodes),
        edges: logic.edges.map((e) => flowEdgeToCanvasEdge(e)),
      }
    : prior;
}

type PersistenceDeps = Pick<
  AdventureCanvasExpansionDeps,
  "vault" | "canvasRegistry" | "logic" | "getCanvas"
>;

export function isSameVaultScope(
  vault: Pick<AdventureCanvasExpansionDeps["vault"], "activeVaultId">,
  capturedVaultId: string | null | undefined,
): boolean {
  return vault.activeVaultId === capturedVaultId;
}

function restoreExpansionSnapshot(
  deps: PersistenceDeps,
  canvasId: string,
  capturedVaultId: string | null | undefined,
  expectedRevision: number,
  snapshot: ExpansionRollbackSnapshot,
): {
  conflict: boolean;
  restoredWarnings?: AdventureGraphValidationWarning[];
} {
  if (!isSameVaultScope(deps.vault, capturedVaultId)) {
    return { conflict: false, restoredWarnings: snapshot.warnings };
  }
  if (!isCanvasRevisionCurrent(deps, canvasId, expectedRevision)) {
    return { conflict: true };
  }

  let preserveLogicGraph = false;
  if (deps.getCanvas()?.id === canvasId) {
    const prevById = new Map(snapshot.nodes.map((n) => [n.id, n]));
    const rolledBackNodes = deps.logic.nodes
      .filter((n) => !snapshot.addedNodeIds.has(n.id))
      .map((n) =>
        snapshot.changedNodeIds.has(n.id)
          ? rollbackSingleNode(
              n,
              prevById.get(n.id),
              snapshot.appliedNodesById.get(n.id),
            )
          : n,
      );
    const rolledBackEdges = deps.logic.edges.filter(
      (e) => !snapshot.addedEdgeIds.has(e.id),
    );
    preserveLogicGraph =
      rolledBackNodes.length !== snapshot.nodes.length ||
      rolledBackEdges.length !== snapshot.edges.length ||
      rolledBackNodes.some((n, i) => !isSameValue(n, snapshot.nodes[i])) ||
      rolledBackEdges.some((e, i) => !isSameValue(e, snapshot.edges[i]));
    deps.logic.nodes = preserveLogicGraph ? rolledBackNodes : snapshot.nodes;
    deps.logic.edges = preserveLogicGraph ? rolledBackEdges : snapshot.edges;
  }

  restoreRegistryCanvas(
    deps.vault.canvases,
    canvasId,
    snapshot.vaultCanvas,
    deps.logic,
    preserveLogicGraph,
  );
  restoreRegistryCanvas(
    deps.canvasRegistry.canvases,
    canvasId,
    snapshot.registryCanvas,
    deps.logic,
    preserveLogicGraph,
  );
  return { conflict: false, restoredWarnings: snapshot.warnings };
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
  deps: PersistenceDeps,
  canvasId: string,
  capturedVaultId: string | null | undefined,
  expectedRevision: number,
  updatedCanvas: Canvas,
  snapshot: ExpansionRollbackSnapshot,
): Promise<
  | { ok: true }
  | {
      ok: false;
      error: string;
      restoredWarnings?: AdventureGraphValidationWarning[];
    }
> {
  if (!isSameVaultScope(deps.vault, capturedVaultId)) {
    return {
      ok: false,
      error: "Active Vault changed before expansion could be saved.",
    };
  }
  deps.vault.canvases[canvasId] = updatedCanvas;
  deps.canvasRegistry.canvases[canvasId] = updatedCanvas;

  let canvasSaved: boolean;
  try {
    const saved = await (capturedVaultId
      ? deps.vault.saveCanvas(canvasId, { explicitVaultId: capturedVaultId })
      : deps.vault.saveCanvas(canvasId));
    canvasSaved = saved !== false;
  } catch {
    canvasSaved = false;
  }
  if (canvasSaved) return { ok: true };

  const rollback = restoreExpansionSnapshot(
    deps,
    canvasId,
    capturedVaultId,
    expectedRevision,
    snapshot,
  );
  if (rollback.conflict) {
    return { ok: false, error: SAVE_CONFLICT_ERROR };
  }
  return {
    ok: false,
    error:
      "Failed to save Canvas changes. The Canvas and linked Note were not updated.",
    restoredWarnings: rollback.restoredWarnings,
  };
}

const PARTIAL_NOTE_SYNC_ERROR =
  "Canvas was saved, but syncing the linked Note failed (partial write). Re-save or reload to match the linked Note.";

function buildLinkedNotePatch(
  vault: AdventureCanvasExpansionDeps["vault"],
  sourceEntityId: string,
  result: AdventureExpandResult,
): Record<string, unknown> {
  const existingEntity = vault.entities?.[sourceEntityId];
  return {
    lore: [result.output.content, result.output.lore]
      .filter(Boolean)
      .join("\n\n"),
    metadata: {
      ...(existingEntity?.metadata ?? {}),
      adventureScenario: result.document,
    },
  };
}

async function syncLinkedSourceEntity(
  vault: AdventureCanvasExpansionDeps["vault"],
  capturedVaultId: string | null | undefined,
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
  if (!isSameVaultScope(vault, capturedVaultId)) {
    return {
      ok: false,
      error:
        "Canvas was saved, but the active Vault changed before the linked Note could be synced (partial write).",
    };
  }
  try {
    const updated = await vault.updateEntity(
      sourceEntityId,
      buildLinkedNotePatch(vault, sourceEntityId, result),
    );
    return updated === false
      ? { ok: false, error: PARTIAL_NOTE_SYNC_ERROR }
      : { ok: true };
  } catch {
    return { ok: false, error: PARTIAL_NOTE_SYNC_ERROR };
  }
}

export async function persistCanvasAndSourceEntity(
  deps: PersistenceDeps,
  canvas: Canvas | undefined,
  capturedVaultId: string | null | undefined,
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
  if (
    !canvas?.id ||
    !isCurrentRequest() ||
    !isSameVaultScope(deps.vault, capturedVaultId)
  ) {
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
    capturedVaultId,
    nextRevision,
    updatedCanvas,
    snapshot,
  );
  if (!canvasSave.ok) return canvasSave;
  // Once the Canvas write commits within the originating Vault, finish syncing
  // its captured linked Note even if the user switched Canvases mid-save.
  return syncLinkedSourceEntity(
    deps.vault,
    capturedVaultId,
    updatedCanvas,
    result,
  );
}
