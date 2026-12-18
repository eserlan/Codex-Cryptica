/**
 * Applies planned Vault connections for hydrated Adventure Canvas nodes
 * (#6026), stopping on cancel or when the active Vault changes.
 */

import type { CanvasEdge } from "@codex/canvas-engine";
import type { Edge } from "@xyflow/svelte";
import {
  planAdventureVaultConnections,
  type AdventureNode,
  type ExistingVaultEntityConnections,
  type PlannedVaultConnection,
} from "generator-engine/adventure";
import { throwIfAborted } from "generator-engine/staged-runtime";
import type {
  CanvasLikeNode,
  HydrationVaultPort,
} from "./adventure-node-hydration-contracts";
import {
  isAbortError,
  toAdventureEdge,
  toAdventureNode,
} from "./adventure-node-hydration-helpers";

async function applySingleVaultConnection(
  vaultPort: HydrationVaultPort,
  conn: PlannedVaultConnection,
  signal?: AbortSignal,
): Promise<boolean> {
  try {
    if (conn.action === "hide") {
      if (!vaultPort.setConnectionHidden) return false;
      // Hide only the spoiler link, not a visible link of the same type.
      const hidden = await vaultPort.setConnectionHidden(
        conn.sourceEntityId,
        conn.targetEntityId,
        conn.type,
        true,
        conn.label,
      );
      return hidden !== false;
    }
    if (!vaultPort.addConnection) return false;
    // Hidden links are created hidden in one save, never added then hidden.
    const added = await vaultPort.addConnection(
      conn.sourceEntityId,
      conn.targetEntityId,
      conn.type,
      conn.label,
      undefined,
      conn.hidden ? { hidden: true } : undefined,
    );
    return added !== false;
  } catch (error) {
    if (isAbortError(error, signal)) throw error;
    console.warn("[AdventureHydration] Failed to wire connection:", error);
    return false;
  }
}

export async function applyPlannedVaultConnections(params: {
  vaultPort: HydrationVaultPort;
  rawNodes: readonly CanvasLikeNode[];
  rawEdges: readonly (Edge | CanvasEdge)[];
  focusNodeId?: string;
  signal?: AbortSignal;
  isSameVault: () => boolean;
}): Promise<PlannedVaultConnection[]> {
  throwIfAborted(params.signal);
  if (
    params.vaultPort.isGuest ||
    (!params.vaultPort.addConnection && !params.vaultPort.setConnectionHidden)
  ) {
    return [];
  }
  if (!params.isSameVault()) return [];

  const advNodes = params.rawNodes
    .map(toAdventureNode)
    .filter((n): n is AdventureNode => n !== null);
  const advEdges = params.rawEdges.map(toAdventureEdge);
  const entities = (params.vaultPort.entities ?? {}) as Record<
    string,
    ExistingVaultEntityConnections
  >;
  const planned = planAdventureVaultConnections(
    advNodes,
    advEdges,
    entities,
    params.focusNodeId ? { focusNodeId: params.focusNodeId } : undefined,
  );

  const applied: PlannedVaultConnection[] = [];
  for (const conn of planned) {
    throwIfAborted(params.signal);
    if (!params.isSameVault()) break;
    if (
      await applySingleVaultConnection(params.vaultPort, conn, params.signal)
    ) {
      applied.push(conn);
    }
  }
  return applied;
}
