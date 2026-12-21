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
import { isSameValue } from "./adventure-canvas-persistence";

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
  notify = (message, level) => notificationStore.notify(message, level),
}: UseAdventurePlayStateDeps) {
  /**
   * Unconfirmed play-state saves per Vault, canvas and node (#6061): the newest save's revision
   * and the last value known to be on disk. Only the newest save may roll back,
   * and it rolls back to that value, never to an older unsaved one.
   */
  const pending = new Map<
    string,
    { rev: number; baseline: Record<string, unknown> }
  >();

  function beginSave(key: string, previous: Record<string, unknown>) {
    const open = pending.get(key);
    const entry = {
      rev: (open?.rev ?? 0) + 1,
      baseline: open?.baseline ?? previous,
    };
    pending.set(key, entry);
    return entry;
  }

  /** Settles a save; returns the value to roll back to, or null for none. */
  function settleSave(
    key: string,
    rev: number,
    applied: Record<string, unknown>,
    saved: boolean,
  ) {
    const current = pending.get(key);
    if (current?.rev !== rev) {
      // A newer save owns the node; a confirmed value becomes its baseline.
      if (saved && current) current.baseline = applied;
      return null;
    }
    pending.delete(key);
    return saved ? null : current.baseline;
  }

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

  function revertNode(
    canvasId: string,
    nodeId: string,
    previous: Record<string, unknown>,
    applied: Record<string, unknown>,
  ) {
    let changed = false;
    logic.nodes = logic.nodes.map((n) => {
      if (n.id !== nodeId) return n;
      const live = { ...(n.data ?? {}) } as Record<string, unknown>;
      for (const key of ["playState", "outcomeNote"]) {
        // Only undo our own write; keep anything newer.
        if (!isSameValue(live[key], applied[key])) continue;
        if (previous[key] === undefined) delete live[key];
        else live[key] = previous[key];
        changed = true;
      }
      return changed ? { ...n, data: live } : n;
    });
    const base = vault.canvases[canvasId] ?? getCanvas();
    if (changed && base) writeCanvas(canvasId, base, logic.nodes);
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
    // Keyed by Vault and canvas too: node ids repeat across canvases.
    const key = `${capturedVaultId}\u0000${canvasId}\u0000${nodeId}`;
    const { rev } = beginSave(key, previous);
    logic.nodes = logic.nodes.map((n) =>
      n.id === nodeId ? { ...n, data: applied } : n,
    );
    writeCanvas(canvasId, vault.canvases[canvasId] ?? canvas, logic.nodes);

    const saved = await saveCanvasSafely(canvasId, capturedVaultId);
    const baseline = settleSave(key, rev, applied, saved);
    if (!baseline) return saved;

    // Never revert into a different Vault or Canvas opened mid-save.
    const sameScope =
      (vault.activeVaultId ?? null) === capturedVaultId &&
      getCanvas()?.id === canvasId;
    if (sameScope) {
      revertNode(canvasId, nodeId, baseline, applied);
      notify(SAVE_FAILED, "error");
    }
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
