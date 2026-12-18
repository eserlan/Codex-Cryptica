/**
 * Saves a hydrated node's Vault link onto the Canvas (#6026) without
 * overwriting edits made while hydration ran, and rolls back unlinked
 * Vault entries when the link cannot be saved.
 */

import type { Canvas } from "@codex/canvas-engine";
import type { Clock } from "#lib/utils/runtime-deps.js";
import {
  hydrationSourceFingerprint,
  type CanvasLikeNode,
  type HydrationLinkPatch,
  type HydrationVaultPort,
  type LiveCanvasGraph,
} from "./adventure-node-hydration-contracts";
import {
  buildUpdatedCanvasSnapshot,
  hydrationFailure,
  type HydrationFailure,
} from "./adventure-node-hydration-helpers";

export interface PersistHydrationLinkParams {
  canvasId: string;
  capturedVaultId: string | null;
  nodeId: string;
  linkPatch: HydrationLinkPatch;
  /** Fingerprint of the node's content when hydration started. */
  sourceFingerprint: string;
  /** Graph captured at the start, used when no fresher copy exists. */
  fallbackGraph: LiveCanvasGraph;
  getLiveGraph?: () => LiveCanvasGraph;
}

export type PersistHydrationLinkResult =
  | { status: "saved"; graph: LiveCanvasGraph; nodeData: unknown }
  | { status: "node_changed" }
  | { status: "save_failed" };

export class HydrationLinkWriter {
  constructor(
    private readonly vaultPort: HydrationVaultPort,
    private readonly registryPort: {
      readonly canvases?: Record<string, Canvas>;
    },
    private readonly clock: Clock,
  ) {}

  resolveCanvas(canvasId: string, provided?: Canvas): Canvas | undefined {
    return (
      provided ??
      this.vaultPort.canvases?.[canvasId] ??
      this.registryPort.canvases?.[canvasId]
    );
  }

  isSameVault(capturedVaultId: string | null | undefined): boolean {
    return (this.vaultPort.activeVaultId ?? null) === (capturedVaultId ?? null);
  }

  /** The stored Canvas graph, or null when there is none. */
  readStoredGraph(canvasId: string): LiveCanvasGraph | null {
    const stored = canvasId ? this.resolveCanvas(canvasId) : undefined;
    return stored
      ? { nodes: stored.nodes ?? [], edges: stored.edges ?? [] }
      : null;
  }

  /** The freshest graph: on-screen state, then the stored Canvas. */
  private readCurrentGraph(
    params: PersistHydrationLinkParams,
  ): LiveCanvasGraph {
    if (params.getLiveGraph) return params.getLiveGraph();
    return this.readStoredGraph(params.canvasId) ?? params.fallbackGraph;
  }

  async persistLink(
    params: PersistHydrationLinkParams,
  ): Promise<PersistHydrationLinkResult> {
    const current = this.readCurrentGraph(params);
    const target = current.nodes.find((n) => n.id === params.nodeId);
    if (
      !target ||
      hydrationSourceFingerprint(target.data) !== params.sourceFingerprint
    ) {
      return { status: "node_changed" };
    }
    const nodeData = { ...(target.data as object), ...params.linkPatch };
    const nodes: CanvasLikeNode[] = current.nodes.map((n) =>
      n.id === params.nodeId ? { ...n, data: nodeData } : n,
    );
    const graph = { nodes, edges: current.edges };
    if (!params.canvasId) return { status: "saved", graph, nodeData };
    if (!this.isSameVault(params.capturedVaultId))
      return { status: "save_failed" };

    const undo = this.swapCanvasSnapshot(
      params.canvasId,
      buildUpdatedCanvasSnapshot({
        canvasId: params.canvasId,
        baseCanvas: this.resolveCanvas(params.canvasId),
        updatedRawNodes: nodes,
        rawEdges: current.edges,
        nowMs: this.clock.now(),
      }),
    );
    const saved = await this.saveCanvas(
      params.canvasId,
      params.capturedVaultId,
    );
    if (!saved) {
      undo();
      return { status: "save_failed" };
    }
    return { status: "saved", graph, nodeData };
  }

  /**
   * Deletes an entity whose Canvas link was never saved, so a retry does not
   * leave a duplicate. Never deletes by id in a different Vault.
   */
  async rollBackEntity(
    capturedVaultId: string | null,
    entityId: string,
  ): Promise<boolean> {
    if (!this.vaultPort.deleteEntity || !this.isSameVault(capturedVaultId))
      return false;
    try {
      const outcome = await this.vaultPort.deleteEntity(entityId);
      // The delete API can return without deleting (e.g. no Vault handle),
      // so removal counts only once the entry is confirmed gone.
      return (
        outcome !== false &&
        this.isSameVault(capturedVaultId) &&
        this.vaultPort.entities !== undefined &&
        !this.vaultPort.entities[entityId]
      );
    } catch {
      return false;
    }
  }

  /** The link was not saved: remove the new entry and explain why. */
  async rollBackUnlinked(
    capturedVaultId: string | null,
    unlinked: {
      reason: "node_changed" | "save_failed";
      entityId: string;
      entryTitle: string;
      nodeTitle?: string;
    },
  ): Promise<HydrationFailure> {
    const removed = await this.rollBackEntity(
      capturedVaultId,
      unlinked.entityId,
    );
    const title = unlinked.entryTitle;
    const cause =
      unlinked.reason === "node_changed"
        ? `"${unlinked.nodeTitle || title}" changed while it was being hydrated`
        : `Saving the Canvas link for "${title}" failed`;
    return hydrationFailure(
      removed ? unlinked.reason : "orphaned_entry",
      removed
        ? `${cause}, so the new Vault entry was removed. Try again.`
        : `${cause}. Remove the unlinked Vault entry "${title}" before trying again.`,
    );
  }

  /** Writes a Canvas snapshot to both stores and returns an undo for it. */
  private swapCanvasSnapshot(canvasId: string, next: Canvas): () => void {
    const stores = [this.vaultPort.canvases, this.registryPort.canvases].filter(
      (store): store is Record<string, Canvas> => Boolean(store),
    );
    const previous = stores.map((store) => store[canvasId]);
    for (const store of stores) store[canvasId] = next;
    return () => {
      stores.forEach((store, i) => {
        if (previous[i]) store[canvasId] = previous[i];
      });
    };
  }

  private async saveCanvas(
    canvasId: string,
    capturedVaultId: string | null,
  ): Promise<boolean> {
    if (!this.vaultPort.saveCanvas) return true;
    try {
      const saved = await this.vaultPort.saveCanvas(
        canvasId,
        capturedVaultId ? { explicitVaultId: capturedVaultId } : undefined,
      );
      return saved !== false;
    } catch {
      return false;
    }
  }
}
