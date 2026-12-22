/**
 * Node play state for Adventure Canvas (#6028 Part B): one-click status cycling,
 * explicit state selection and one-line outcome notes. Optimistic update,
 * immediate `vault.saveCanvas`, revert + notice on failure. Guests are refused
 * without saving, and a Vault switch mid-save never writes into the new Vault.
 */

import type { Canvas } from "@codex/canvas-engine";
import type { Edge, Node } from "@xyflow/svelte";
import {
  cycleAdventurePlayState,
  normalizeAdventurePlayState,
  normalizeOutcomeNote,
  syncCanvasPlayStateIntoScenario,
  type AdventureNode,
  type AdventureNodePlayState,
  type AdventureScenarioDocument,
} from "generator-engine/adventure";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import {
  flowEdgeToCanvasEdge,
  flowNodesToCanvasNodes,
} from "../canvas-workspace-helpers";
import {
  AdventureSaveCoordinator,
  undoFields,
  type NodeData,
} from "./adventure-save-coordinator";

export interface UseAdventurePlayStateDeps {
  vault: {
    isGuest?: boolean;
    activeVaultId?: string | null;
    canvases: Record<string, Canvas>;
    saveCanvas: (
      canvasId: string,
      options?: { explicitVaultId?: string },
    ) => Promise<boolean | void>;
  };
  canvasRegistry: { canvases: Record<string, Canvas> };
  logic: { nodes: Node[]; edges: Edge[] };
  getCanvas: () => Canvas | undefined;
  /** Shared with drawer edits so one save owns each node's undo (#6180). */
  saves?: AdventureSaveCoordinator;
  notify?: (message: string, level: "success" | "error" | "info") => void;
}

type PlayStatePatch = {
  playState?: AdventureNodePlayState;
  outcomeNote?: string | undefined;
};

const SAVE_FAILED = "Could not save the node's play state. It was reverted.";

function applyPatch(data: Record<string, unknown>, patch: PlayStatePatch) {
  const next = { ...data };
  if (patch.playState !== undefined) next.playState = patch.playState;
  if (Object.hasOwn(patch, "outcomeNote")) {
    if (patch.outcomeNote === undefined) delete next.outcomeNote;
    else next.outcomeNote = patch.outcomeNote;
  }
  return next;
}

/** Returns a copy of `metadata` with `adventureScenario` synced from `nodes`. */
function syncMetadata(
  metadata: Record<string, unknown> | undefined,
  nodes: Node[],
): Record<string, unknown> | undefined {
  const doc = metadata?.adventureScenario as
    | AdventureScenarioDocument
    | undefined;
  if (!metadata || !doc || !Array.isArray(doc.graph?.nodes)) return metadata;
  return {
    ...metadata,
    adventureScenario: syncCanvasPlayStateIntoScenario(
      doc,
      flowNodesToCanvasNodes(nodes) as unknown as AdventureNode[],
      metadata,
    ),
  };
}

export function useAdventurePlayState({
  vault,
  canvasRegistry,
  logic,
  getCanvas,
  saves = new AdventureSaveCoordinator(
    () => `${vault.activeVaultId ?? ""}\u0000${getCanvas()?.id ?? ""}`,
  ),
  notify = (message, level) => notificationStore.notify(message, level),
}: UseAdventurePlayStateDeps) {
  function writeCanvas(canvasId: string, base: Canvas, nodes: Node[]) {
    const updated: Canvas = {
      ...base,
      nodes: flowNodesToCanvasNodes(nodes),
      edges: logic.edges.map((e) => flowEdgeToCanvasEdge(e)),
      metadata: syncMetadata(base.metadata, nodes),
    };
    vault.canvases[canvasId] = updated;
    canvasRegistry.canvases[canvasId] = updated;
    return updated;
  }

  /** Field-level undo of a failed save; true when the node changed. */
  function revertNode(
    canvasId: string,
    nodeId: string,
    baseline: NodeData,
    applied: NodeData,
  ): boolean {
    let changed = false;
    logic.nodes = logic.nodes.map((n) => {
      if (n.id !== nodeId) return n;
      const undone = undoFields({ ...(n.data ?? {}) }, baseline, applied);
      if (!undone) return n;
      changed = true;
      return { ...n, data: undone };
    });
    const base = vault.canvases[canvasId] ?? getCanvas();
    if (changed && base) writeCanvas(canvasId, base, logic.nodes);
    return changed;
  }

  async function saveCanvasSafely(
    canvasId: string,
    capturedVaultId: string | null,
  ): Promise<boolean> {
    try {
      const result = await (capturedVaultId
        ? vault.saveCanvas(canvasId, { explicitVaultId: capturedVaultId })
        : vault.saveCanvas(canvasId));
      return result !== false;
    } catch {
      return false;
    }
  }

  /** Target canvas + node for an editable mutation, or null when refused. */
  function resolveTarget(nodeId: string) {
    if (vault.isGuest) return null;
    const canvas = getCanvas();
    const node = logic.nodes.find((n) => n.id === nodeId);
    if (!canvas?.id || !node) return null;
    return { canvas, canvasId: canvas.id, node };
  }

  async function persistPatch(
    nodeId: string,
    patch: PlayStatePatch,
  ): Promise<boolean> {
    const target = resolveTarget(nodeId);
    if (!target) return false;
    const { canvas, canvasId, node } = target;

    const capturedVaultId = vault.activeVaultId ?? null;
    const previous = { ...(node.data ?? {}) } as Record<string, unknown>;
    const applied = applyPatch(previous, patch);
    const ticket = saves.begin(nodeId, previous, applied);
    logic.nodes = logic.nodes.map((n) =>
      n.id === nodeId ? { ...n, data: applied } : n,
    );
    writeCanvas(canvasId, vault.canvases[canvasId] ?? canvas, logic.nodes);

    const saved = await saveCanvasSafely(canvasId, capturedVaultId);
    // Null when it saved, a newer save owns the node, or the Vault, canvas
    // or workspace changed mid-save: never revert into another one.
    const baseline = saves.settle(ticket, saved);
    if (!baseline) return saved;
    revertNode(canvasId, nodeId, baseline, applied);
    notify(SAVE_FAILED, "error");
    return false;
  }

  function setNodePlayState(nodeId: string, state: unknown) {
    return persistPatch(nodeId, {
      playState: normalizeAdventurePlayState(state),
    });
  }

  function cycleNodePlayState(nodeId: string) {
    const node = logic.nodes.find((n) => n.id === nodeId);
    const current = (node?.data as Record<string, unknown> | undefined)
      ?.playState;
    return setNodePlayState(nodeId, cycleAdventurePlayState(current));
  }

  function setNodeOutcomeNote(nodeId: string, note: unknown) {
    return persistPatch(nodeId, { outcomeNote: normalizeOutcomeNote(note) });
  }

  /**
   * Copies live node play state into `metadata.adventureScenario` on the
   * in-memory canvas so the next canvas save persists it. No-op for guests.
   */
  function syncScenarioFromNodes(): boolean {
    if (vault.isGuest) return false;
    const canvas = getCanvas();
    const canvasId = canvas?.id;
    if (!canvas || !canvasId) return false;
    const base = vault.canvases[canvasId] ?? canvas;
    if (!base.metadata?.adventureScenario) return false;
    const metadata = syncMetadata(base.metadata, logic.nodes);
    const updated = { ...base, metadata };
    vault.canvases[canvasId] = updated;
    canvasRegistry.canvases[canvasId] = updated;
    return true;
  }

  /**
   * Writes the live nodes, edges and synced scenario back into the shared
   * canvas record, so an undone edit stays undone on reopen (#6061).
   */
  function restoreCanvasFromNodes(): boolean {
    if (vault.isGuest) return false;
    const canvas = getCanvas();
    if (!canvas?.id) return false;
    writeCanvas(canvas.id, vault.canvases[canvas.id] ?? canvas, logic.nodes);
    return true;
  }

  return {
    setNodePlayState,
    cycleNodePlayState,
    setNodeOutcomeNote,
    syncScenarioFromNodes,
    restoreCanvasFromNodes,
  };
}
