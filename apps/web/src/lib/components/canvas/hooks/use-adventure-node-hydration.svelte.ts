/**
 * Svelte 5 Runes controller for single-node and batch Act I Adventure Canvas
 * hydration (#6026). Mirrors `use-adventure-canvas-expansion.svelte.ts` with
 * `originVaultId` capture, `vault.isGuest` guards, `AbortController`
 * lifecycle cleanup, stale `entityId` recovery, and Zen Mode collision prevention.
 */

import type { Canvas } from "@codex/canvas-engine";
import type { Edge, Node } from "@xyflow/svelte";
import type {
  AdventureHydrationKind,
  AdventureNodeData,
} from "generator-engine/adventure";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { pickHydrationLinkFields } from "#lib/services/adventure/adventure-node-hydration-contracts.js";
import { computeAdventureScopeKey } from "./adventure-canvas-context";
import {
  describeBatchResult,
  isDomAbort,
  summarizeActOne,
} from "./adventure-node-hydration-hook-helpers";
import {
  AdventureNodeHydrationService,
  type HydrateCanvasNodeParams,
  type HydrateCanvasNodeResult,
  type HydrationVaultPort,
  type MaterializeActOneParams,
  type MaterializeActOneResult,
} from "#lib/services/adventure/adventure-node-hydration-service.js";

export interface UseAdventureNodeHydrationDeps {
  vault: HydrationVaultPort;
  canvasRegistry: { readonly canvases?: Record<string, Canvas> };
  logic: { nodes: Node[]; edges: Edge[] };
  getCanvas: () => Canvas | undefined;
  openEntity?: (entityId: string) => void;
  notify?: (
    message: string,
    level: "success" | "error" | "info" | "warning",
  ) => void;
  service?: {
    hydrateNode: (
      params: HydrateCanvasNodeParams,
    ) => Promise<HydrateCanvasNodeResult>;
    materializeActOne: (
      params: MaterializeActOneParams,
    ) => Promise<MaterializeActOneResult>;
    wireConnections: (params: {
      canvasId: string;
      nodes?: readonly Node[];
      edges?: readonly Edge[];
      canvas?: Canvas;
      signal?: AbortSignal;
      capturedVaultId?: string | null;
    }) => Promise<unknown>;
  };
}

export interface HydrateNodeActionOptions {
  hydrationKindOverride?: AdventureHydrationKind;
  visibilityOverride?: "visible" | "hidden";
  useAI?: boolean;
  openOnComplete?: boolean;
  nodeDataPatch?: Partial<AdventureNodeData>;
}

export interface BatchHydrationProgress {
  done: number;
  total: number;
  currentTitle: string;
}

export function useAdventureNodeHydration({
  vault,
  canvasRegistry,
  logic,
  getCanvas,
  openEntity = (entityId) => modalUIStore.openZenMode(entityId),
  notify = (message, level) =>
    notificationStore.notify(message, level === "warning" ? "info" : level),
  service = new AdventureNodeHydrationService({ vault, canvasRegistry }),
}: UseAdventureNodeHydrationDeps) {
  let hydratingNodeIds = $state<Set<string>>(new Set());
  let isBatchRunning = $state(false);
  let batchProgress = $state<BatchHydrationProgress | null>(null);
  let lastError = $state<string | null>(null);
  let lastNotice = $state<string | null>(null);
  let errorScopeKey = $state<string | null>(null);

  const activeControllers = new Set<AbortController>();
  let requestToken = 0;

  const currentScopeKey = () => computeAdventureScopeKey(vault, getCanvas);

  /**
   * `requestToken` is an abort epoch, not a "latest request wins" counter:
   * starting hydration for one node must not invalidate a still-running
   * request for another node. Only `abort()` (or a vault/scope change)
   * makes an in-flight request stale.
   */
  function beginRequest(scopeKey: string) {
    const capturedVaultId = vault.activeVaultId ?? null;
    const token = requestToken;
    const controller = new AbortController();
    activeControllers.add(controller);
    const isCurrentRequest = () =>
      token === requestToken &&
      !controller.signal.aborted &&
      (vault.activeVaultId ?? null) === capturedVaultId &&
      currentScopeKey() === scopeKey;
    return { capturedVaultId, token, controller, isCurrentRequest };
  }

  function setScopedError(
    message: string | null,
    scopeKey = currentScopeKey(),
  ) {
    lastError = message;
    errorScopeKey = message === null ? null : scopeKey;
  }

  function setScopedNotice(
    message: string | null,
    scopeKey = currentScopeKey(),
  ) {
    lastNotice = message;
    if (message !== null) errorScopeKey = scopeKey;
  }

  function clearStatus() {
    lastError = null;
    lastNotice = null;
    errorScopeKey = null;
  }

  /**
   * Cancels in-flight work. Node and batch reservations are released by each
   * operation's own `finally` once its async work has unwound, so a new run
   * cannot start on top of one that is still finishing a Vault write.
   */
  function abort() {
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers.clear();
    requestToken += 1;
    clearStatus();
  }

  const liveGraph = () => ({ nodes: logic.nodes, edges: logic.edges });

  function applyNodeDataPatch(
    nodeId: string,
    patch: Partial<AdventureNodeData>,
  ): void {
    logic.nodes = logic.nodes.map((n) =>
      n.id === nodeId ? { ...n, data: { ...(n.data ?? {}), ...patch } } : n,
    );
  }

  function isHydratingNode(nodeId: string): boolean {
    return hydratingNodeIds.has(nodeId);
  }

  const actOneSummary = $derived(
    summarizeActOne(logic.nodes, vault.entities ?? {}, Boolean(vault.isGuest)),
  );

  function makeNodePersistCallback(
    capturedVaultId: string | null,
    canvasId: string,
  ) {
    return (persistedId: string, linkPatch: Partial<AdventureNodeData>) => {
      const sameScope =
        (vault.activeVaultId ?? null) === capturedVaultId &&
        getCanvas()?.id === canvasId;
      if (sameScope) applyNodeDataPatch(persistedId, linkPatch);
    };
  }

  function reportAsyncError(
    error: unknown,
    fallback: string,
    scopeKey: string,
    isCurrent: () => boolean,
  ): null {
    if (!isDomAbort(error) && isCurrent()) {
      const msg = error instanceof Error ? error.message : fallback;
      setScopedError(msg, scopeKey);
      notify(msg, "error");
    }
    return null;
  }

  function openExistingLinkedEntity(
    existingId: string,
    openOnComplete: boolean | undefined,
  ): string {
    if (openOnComplete !== false) openEntity(existingId);
    return existingId;
  }

  function resolveHydratableNode(nodeId: string, scopeKey: string) {
    const canvas = getCanvas();
    const targetNode = canvas?.id
      ? logic.nodes.find((n) => n.id === nodeId)
      : undefined;
    if (!canvas?.id || !targetNode) return null;

    const targetData = (targetNode.data ?? {}) as unknown as AdventureNodeData;
    if (targetData.detailState === "horizon") {
      const msg =
        "Expand this Horizon sketch before materializing it to your Vault.";
      setScopedError(msg, scopeKey);
      notify(msg, "info");
      return null;
    }
    return { canvas, canvasId: canvas.id };
  }

  function prepareNodeHydration(nodeId: string, scopeKey: string) {
    if (vault.isGuest) {
      setScopedError(
        "Guest sessions cannot materialize entities into the Vault.",
        scopeKey,
      );
      return null;
    }
    if (hydratingNodeIds.has(nodeId) || isBatchRunning) return null;
    return resolveHydratableNode(nodeId, scopeKey);
  }

  /** A stale result is dropped, but recovery steps are always shown. */
  function reportStaleResult(result: HydrateCanvasNodeResult): null {
    if (!result.ok && result.reason === "orphaned_entry")
      notify(result.error, "error");
    return null;
  }

  function applyHydrateSuccess(
    nodeId: string,
    scopeKey: string,
    result: Extract<HydrateCanvasNodeResult, { ok: true }>,
    openOnComplete: boolean | undefined,
  ): string {
    // Only the link fields: never overwrite edits made while hydration ran.
    if (result.updatedNodeData)
      applyNodeDataPatch(
        nodeId,
        pickHydrationLinkFields(result.updatedNodeData),
      );
    if (result.aiFallback && result.warnings.length > 0) {
      setScopedNotice(result.warnings[0], scopeKey);
    } else if (result.clearedStaleEntityId) {
      setScopedNotice(
        `Replaced missing Vault link with "${result.title}".`,
        scopeKey,
      );
    }
    if (!result.reusedExisting) {
      notify(`Materialized "${result.title}" to Vault`, "success");
    }
    return openExistingLinkedEntity(result.entityId, openOnComplete);
  }

  async function hydrateNode(
    nodeId: string,
    options: HydrateNodeActionOptions = {},
  ): Promise<string | null> {
    const scopeKey = currentScopeKey();
    const prepared = prepareNodeHydration(nodeId, scopeKey);
    if (!prepared) return null;
    if (options.nodeDataPatch)
      applyNodeDataPatch(nodeId, options.nodeDataPatch);

    const req = beginRequest(scopeKey);
    hydratingNodeIds = new Set([...hydratingNodeIds, nodeId]);
    clearStatus();

    try {
      const result = await service.hydrateNode({
        canvasId: prepared.canvasId,
        nodeId,
        nodes: logic.nodes,
        edges: logic.edges,
        canvas: prepared.canvas,
        useAI: options.useAI ?? false,
        hydrationKindOverride: options.hydrationKindOverride,
        visibilityOverride: options.visibilityOverride,
        signal: req.controller.signal,
        getLiveGraph: liveGraph,
        onNodeDataPersisted: makeNodePersistCallback(
          req.capturedVaultId,
          prepared.canvasId,
        ),
      });
      if (!req.isCurrentRequest()) return reportStaleResult(result);
      if (!result.ok) {
        setScopedError(result.error, scopeKey);
        notify(result.error, result.reason === "horizon" ? "info" : "error");
        return null;
      }
      return applyHydrateSuccess(
        nodeId,
        scopeKey,
        result,
        options.openOnComplete,
      );
    } catch (error) {
      return reportAsyncError(
        error,
        "Failed to materialize node to Vault.",
        scopeKey,
        req.isCurrentRequest,
      );
    } finally {
      activeControllers.delete(req.controller);
      const next = new Set(hydratingNodeIds);
      next.delete(nodeId);
      hydratingNodeIds = next;
    }
  }

  async function viewOrHydrateNode(
    nodeId: string,
    nodeData: AdventureNodeData,
    options: { openOnComplete?: boolean } = {},
  ): Promise<string | null> {
    const existingId = nodeData.entityId?.trim();
    const hasLinked = Boolean(existingId && vault.entities?.[existingId]);
    if (vault.isGuest) {
      return hasLinked && existingId
        ? openExistingLinkedEntity(existingId, options.openOnComplete)
        : null;
    }
    if (hasLinked && existingId) {
      return rewireAndOpenLinked(existingId, options.openOnComplete);
    }
    // The canvas card shortcut has no room for an AI disclosure, so it
    // hydrates on-device; AI hydration is offered in the node drawer.
    return hydrateNode(nodeId, {
      openOnComplete: options.openOnComplete ?? true,
      useAI: false,
    });
  }

  function applyBatchResult(
    scopeKey: string,
    result: MaterializeActOneResult,
  ): MaterializeActOneResult {
    const outcome = describeBatchResult(result);
    if (outcome.level === "error") {
      setScopedError(outcome.message, scopeKey);
      notify(outcome.message, "error");
    } else if (outcome.level === "success") {
      notify(outcome.message, "success");
    } else if (outcome.level === "warning") {
      setScopedNotice(outcome.message, scopeKey);
      notify(outcome.message, "warning");
    } else if (!result.aborted || currentScopeKey() === scopeKey) {
      setScopedNotice(outcome.message, scopeKey);
    }
    return result;
  }

  function resolveBatchCanvasId(scopeKey: string): string | null {
    if (vault.isGuest) {
      setScopedError(
        "Guest sessions cannot materialize entities into the Vault.",
        scopeKey,
      );
      return null;
    }
    if (isBatchRunning || hydratingNodeIds.size > 0) return null;
    return getCanvas()?.id ?? null;
  }

  async function executeActOneBatch(
    canvasId: string,
    scopeKey: string,
    options: { useAI?: boolean },
  ): Promise<MaterializeActOneResult | null> {
    const req = beginRequest(scopeKey);
    isBatchRunning = true;
    batchProgress = null;
    clearStatus();

    try {
      const result = await service.materializeActOne({
        canvasId,
        nodes: logic.nodes,
        edges: logic.edges,
        canvas: getCanvas(),
        useAI: options.useAI ?? false,
        signal: req.controller.signal,
        getLiveGraph: liveGraph,
        onProgress: (progress) => {
          if (req.isCurrentRequest()) batchProgress = { ...progress };
        },
        onNodeDataPersisted: makeNodePersistCallback(
          req.capturedVaultId,
          canvasId,
        ),
      });
      if ((vault.activeVaultId ?? null) !== req.capturedVaultId) {
        // Recovery steps are shown even after a Vault switch.
        if (result.recoveryMessage) notify(result.recoveryMessage, "error");
        return null;
      }
      return applyBatchResult(scopeKey, result);
    } catch (error) {
      return reportAsyncError(
        error,
        "Act I materialization failed.",
        scopeKey,
        req.isCurrentRequest,
      );
    } finally {
      activeControllers.delete(req.controller);
      isBatchRunning = false;
      batchProgress = null;
    }
  }

  async function materializeActOne(
    options: { useAI?: boolean } = {},
  ): Promise<MaterializeActOneResult | null> {
    const scopeKey = currentScopeKey();
    const canvasId = resolveBatchCanvasId(scopeKey);
    if (!canvasId) return null;
    return executeActOneBatch(canvasId, scopeKey, options);
  }

  async function wireHydratedConnections(
    request: { signal?: AbortSignal; capturedVaultId?: string | null } = {},
  ): Promise<void> {
    if (vault.isGuest) return;
    const canvas = getCanvas();
    if (!canvas?.id) return;
    await service.wireConnections({
      canvasId: canvas.id,
      nodes: logic.nodes,
      edges: logic.edges,
      canvas,
      ...request,
    });
  }

  /** Re-wires links, then opens the entry only if the scope is unchanged. */
  async function rewireAndOpenLinked(
    existingId: string,
    openOnComplete: boolean | undefined,
  ): Promise<string | null> {
    const req = beginRequest(currentScopeKey());
    try {
      await wireHydratedConnections({
        signal: req.controller.signal,
        capturedVaultId: req.capturedVaultId,
      });
    } catch (error) {
      if (!isDomAbort(error))
        console.warn("[AdventureHydration] Re-wiring failed:", error);
    } finally {
      activeControllers.delete(req.controller);
    }
    if (!req.isCurrentRequest()) return null;
    return openExistingLinkedEntity(existingId, openOnComplete);
  }

  return {
    hydrateNode,
    viewOrHydrateNode,
    materializeActOne,
    wireHydratedConnections,
    updateNodeHydrationPreference: applyNodeDataPatch,
    isHydratingNode,
    abort,
    clearStatus,
    get isHydratingAny() {
      return hydratingNodeIds.size > 0;
    },
    get isBatchRunning() {
      return isBatchRunning;
    },
    get batchProgress() {
      return batchProgress;
    },
    get actOneSummary() {
      return actOneSummary;
    },
    get lastError() {
      return errorScopeKey === currentScopeKey() ? lastError : null;
    },
    get lastNotice() {
      return errorScopeKey === currentScopeKey() ? lastNotice : null;
    },
  };
}
