/**
 * Web Vault & Canvas Hydration Service for Adventure Canvas Nodes (#6026).
 */

import type { Canvas, CanvasEdge } from "@codex/canvas-engine";
import type { Edge } from "@xyflow/svelte";
import type { Entity } from "schema";
import {
  collectNodeHydrationContext,
  isAdventureNodeHydratable,
  type AdventureNode,
  type AdventureNodeData,
  type HydratedAdventureEntityDraft,
  type PlannedVaultConnection,
} from "generator-engine/adventure";
import { throwIfAborted } from "generator-engine/staged-runtime";
import { themeStore } from "#lib/stores/theme.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { canvasRegistry } from "#lib/stores/canvas-registry.svelte.js";
import { systemClock, type Clock } from "#lib/utils/runtime-deps.js";
import {
  AdventureNodeArtworkResolver,
  adventureNodeArtworkResolver,
  type LoadedAdventureArtworkCatalogue,
} from "./adventure-node-artwork";
import {
  applyPlannedVaultConnections,
  buildBatchResult,
  buildHydratedNodeData,
  buildUpdatedCanvasSnapshot,
  collectActOneTargets,
  createVaultEntityFromDraft,
  defaultHydrateDraft,
  defaultIsAIAllowed,
  extractScenarioMetadata,
  isAbortError,
  isActOneHydratableNode,
  toAdventureEdge,
  toAdventureNode,
  type AdventureNodeHydrationDependencies,
  type CanvasLikeNode,
  type HydrateCanvasNodeParams,
  type HydrateCanvasNodeResult,
  type HydrationVaultPort,
  type MaterializeActOneParams,
  type MaterializeActOneResult,
} from "./adventure-node-hydration-helpers";

export {
  isActOneHydratableNode,
  toAdventureNode,
  type AdventureNodeHydrationDependencies,
  type CanvasLikeNode,
  type HydrateCanvasNodeParams,
  type HydrateCanvasNodeResult,
  type HydrationVaultPort,
  type MaterializeActOneParams,
  type MaterializeActOneResult,
};

const fail = <
  R extends Extract<HydrateCanvasNodeResult, { ok: false }>["reason"],
>(
  reason: R,
  error: string,
) => ({ ok: false as const, reason, error });

interface ResolvedTargetContext {
  canvasId: string;
  capturedVaultId: string | null;
  canvas: Canvas | undefined;
  rawNodes: readonly CanvasLikeNode[];
  rawEdges: readonly (Edge | CanvasEdge)[];
  advNodes: AdventureNode[];
  targetNode: AdventureNode;
}

type BatchLoopParams = MaterializeActOneParams & {
  workingNodes: CanvasLikeNode[];
  workingEdges: readonly (Edge | CanvasEdge)[];
  targets: AdventureNode[];
  catalogue: LoadedAdventureArtworkCatalogue;
};

export class AdventureNodeHydrationService {
  private readonly vaultPort: HydrationVaultPort;
  private readonly registryPort: { readonly canvases?: Record<string, Canvas> };
  private readonly artworkResolver: Pick<
    AdventureNodeArtworkResolver,
    "loadCatalogue"
  >;
  private readonly hydrateDraftFn: NonNullable<
    AdventureNodeHydrationDependencies["hydrateDraft"]
  >;
  private readonly isAIAllowedFn: () => boolean;
  private readonly getThemeIdFn: () => string | undefined;
  private readonly clock: Clock;

  constructor(deps: AdventureNodeHydrationDependencies = {}) {
    this.vaultPort = deps.vault ?? vault;
    this.registryPort = deps.canvasRegistry ?? canvasRegistry;
    this.artworkResolver = deps.artworkResolver ?? adventureNodeArtworkResolver;
    this.hydrateDraftFn = deps.hydrateDraft ?? defaultHydrateDraft;
    this.isAIAllowedFn = deps.isAIAllowed ?? defaultIsAIAllowed;
    this.getThemeIdFn = deps.getThemeId ?? (() => themeStore.worldThemeId);
    this.clock = deps.clock ?? systemClock;
  }

  private resolveCanvas(canvasId: string, provided?: Canvas) {
    return (
      provided ??
      this.vaultPort.canvases?.[canvasId] ??
      this.registryPort.canvases?.[canvasId]
    );
  }

  private isSameVault(capturedVaultId: string | null | undefined): boolean {
    return (this.vaultPort.activeVaultId ?? null) === (capturedVaultId ?? null);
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

  private async saveCanvasSnapshot(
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

  private async persistNodeUpdate(
    ctx: Pick<
      ResolvedTargetContext,
      "canvasId" | "capturedVaultId" | "canvas" | "rawNodes" | "rawEdges"
    > & { nodeId: string; nextData: AdventureNodeData },
  ): Promise<{ ok: boolean; updatedRawNodes: CanvasLikeNode[] }> {
    const updatedRawNodes = ctx.rawNodes.map((n) =>
      n.id === ctx.nodeId ? { ...n, data: ctx.nextData } : n,
    );
    if (!ctx.canvasId) return { ok: true, updatedRawNodes };
    if (!this.isSameVault(ctx.capturedVaultId))
      return { ok: false, updatedRawNodes };

    const undo = this.swapCanvasSnapshot(
      ctx.canvasId,
      buildUpdatedCanvasSnapshot({
        canvasId: ctx.canvasId,
        baseCanvas: this.resolveCanvas(ctx.canvasId, ctx.canvas),
        updatedRawNodes,
        rawEdges: ctx.rawEdges,
        nowMs: this.clock.now(),
      }),
    );
    const ok = await this.saveCanvasSnapshot(ctx.canvasId, ctx.capturedVaultId);
    if (!ok) undo();
    return { ok, updatedRawNodes };
  }

  async wireConnections(params: {
    canvasId: string;
    nodes?: readonly CanvasLikeNode[];
    edges?: readonly (Edge | CanvasEdge)[];
    canvas?: Canvas;
    focusNodeId?: string;
    signal?: AbortSignal;
    capturedVaultId?: string | null;
  }): Promise<PlannedVaultConnection[]> {
    const canvas = this.resolveCanvas(params.canvasId, params.canvas);
    const capturedVaultId =
      params.capturedVaultId ?? this.vaultPort.activeVaultId ?? null;
    return applyPlannedVaultConnections({
      vaultPort: this.vaultPort,
      rawNodes: params.nodes ?? canvas?.nodes ?? [],
      rawEdges: params.edges ?? canvas?.edges ?? [],
      focusNodeId: params.focusNodeId,
      signal: params.signal,
      isSameVault: () => this.isSameVault(capturedVaultId),
    });
  }

  private async resolveDraftAndCreateEntity(
    ctx: ResolvedTargetContext,
    params: Pick<
      HydrateCanvasNodeParams,
      "hydrationKindOverride" | "visibilityOverride" | "useAI" | "signal"
    > & { preloadedCatalogue?: LoadedAdventureArtworkCatalogue },
  ) {
    const context = collectNodeHydrationContext({
      node: ctx.targetNode,
      nodes: ctx.advNodes,
      edges: ctx.rawEdges.map(toAdventureEdge),
      ...extractScenarioMetadata(ctx.canvas, this.getThemeIdFn()),
      hydrationKindOverride: params.hydrationKindOverride,
    });
    const catalogue =
      params.preloadedCatalogue ?? (await this.artworkResolver.loadCatalogue());
    throwIfAborted(params.signal);
    if (!this.isSameVault(ctx.capturedVaultId))
      return fail(
        "vault_changed",
        "Active Vault changed before hydration could finish.",
      );

    const aiAllowed = this.isAIAllowedFn();
    const draft = await this.hydrateDraftFn(context, {
      useAI: Boolean(params.useAI ?? true) && aiAllowed,
      aiDisabled: !aiAllowed,
      hydrationKindOverride: params.hydrationKindOverride,
      visibilityOverride: params.visibilityOverride,
      signal: params.signal,
      artworkAssets: catalogue.assets,
      artworkAliases: catalogue.aliases,
    });
    throwIfAborted(params.signal);
    if (!this.isSameVault(ctx.capturedVaultId))
      return fail(
        "vault_changed",
        "Active Vault changed before entity creation.",
      );
    const created = await createVaultEntityFromDraft(
      this.vaultPort,
      draft,
      params.signal,
    );
    return created.ok
      ? { ok: true as const, entityId: created.entityId, draft }
      : created;
  }

  private async reuseLinkedEntity(
    ctx: ResolvedTargetContext,
    existingId: string,
    existingEntity: NonNullable<HydrationVaultPort["entities"]>[string],
    signal?: AbortSignal,
  ): Promise<HydrateCanvasNodeResult> {
    const createdConnections = await this.wireConnections({
      canvasId: ctx.canvasId,
      nodes: ctx.rawNodes,
      edges: ctx.rawEdges,
      canvas: ctx.canvas,
      focusNodeId: ctx.targetNode.id,
      signal,
      capturedVaultId: ctx.capturedVaultId,
    });
    return {
      ok: true,
      entityId: existingId,
      title: existingEntity?.title ?? ctx.targetNode.data.title,
      entityType: (existingEntity?.type ??
        ctx.targetNode.data.entityCategory ??
        "note") as Entity["type"],
      reusedExisting: true,
      clearedStaleEntityId: false,
      aiFallback: false,
      warnings: [],
      createdConnections,
      updatedNodeData: ctx.targetNode.data,
    };
  }

  /**
   * The entity exists but its Canvas link was not saved. Delete it so a retry
   * starts clean instead of creating a duplicate the node never points to.
   */
  private async rollBackUnlinkedEntity(
    capturedVaultId: string | null,
    params: { entityId: string; draft: HydratedAdventureEntityDraft },
  ): Promise<HydrateCanvasNodeResult> {
    let removed = false;
    try {
      // Never delete by ID in a different Vault than the one it was created in.
      if (this.vaultPort.deleteEntity && this.isSameVault(capturedVaultId)) {
        await this.vaultPort.deleteEntity(params.entityId);
        removed = true;
      }
    } catch {
      removed = false;
    }
    return fail(
      "save_failed",
      removed
        ? `Saving the Canvas link for "${params.draft.title}" failed, so the new Vault entry was removed. Try again.`
        : `Created "${params.draft.title}", but saving its link on the Canvas failed. Remove the unlinked Vault entry before trying again.`,
    );
  }

  /**
   * Once the entity and its link are saved the item is committed: connection
   * wiring is best-effort, and a cancel that lands here stops wiring without
   * un-counting the committed item.
   */
  private async wireCommittedNode(
    ctx: ResolvedTargetContext,
    params: Pick<HydrateCanvasNodeParams, "signal">,
    persisted: { updatedRawNodes: CanvasLikeNode[] },
  ): Promise<PlannedVaultConnection[]> {
    try {
      return await this.wireConnections({
        canvasId: ctx.canvasId,
        nodes: persisted.updatedRawNodes,
        edges: ctx.rawEdges,
        canvas: this.resolveCanvas(ctx.canvasId, ctx.canvas),
        focusNodeId: ctx.targetNode.id,
        signal: params.signal,
        capturedVaultId: ctx.capturedVaultId,
      });
    } catch (error) {
      if (isAbortError(error, params.signal)) return [];
      throw error;
    }
  }

  private async finalizeHydratedNode(
    ctx: ResolvedTargetContext,
    params: Pick<
      HydrateCanvasNodeParams,
      "hydrationKindOverride" | "signal" | "onNodeDataPersisted"
    > & {
      entityId: string;
      draft: HydratedAdventureEntityDraft;
      clearedStaleEntityId: boolean;
    },
  ): Promise<HydrateCanvasNodeResult> {
    const updatedNodeData = buildHydratedNodeData({
      nodeData: ctx.targetNode.data,
      entityId: params.entityId,
      draft: params.draft,
      nowMs: this.clock.now(),
      hydrationKindOverride: params.hydrationKindOverride,
    });
    const persisted = await this.persistNodeUpdate({
      ...ctx,
      nodeId: ctx.targetNode.id,
      nextData: updatedNodeData,
    });
    if (!persisted.ok)
      return this.rollBackUnlinkedEntity(ctx.capturedVaultId, params);
    params.onNodeDataPersisted?.(ctx.targetNode.id, updatedNodeData);
    const createdConnections = await this.wireCommittedNode(
      ctx,
      params,
      persisted,
    );
    return {
      ok: true,
      entityId: params.entityId,
      title: params.draft.title,
      entityType: params.draft.entityType,
      reusedExisting: false,
      clearedStaleEntityId: params.clearedStaleEntityId,
      aiFallback: params.draft.aiFallback,
      warnings: params.draft.warnings,
      createdConnections,
      updatedNodeData,
    };
  }

  private loadCanvasContext(
    params: Pick<
      HydrateCanvasNodeParams,
      "canvasId" | "canvas" | "nodes" | "edges"
    >,
  ) {
    const canvas = this.resolveCanvas(params.canvasId, params.canvas);
    return {
      canvas,
      rawNodes: params.nodes ?? canvas?.nodes ?? [],
      rawEdges: params.edges ?? canvas?.edges ?? [],
    };
  }

  private resolveTargetNode(
    params: HydrateCanvasNodeParams,
  ):
    | { ok: true; ctx: ResolvedTargetContext }
    | { ok: false; failure: HydrateCanvasNodeResult } {
    const { canvas, rawNodes, rawEdges } = this.loadCanvasContext(params);
    const advNodes = rawNodes
      .map(toAdventureNode)
      .filter((n): n is AdventureNode => n !== null);
    const targetNode = advNodes.find((n) => n.id === params.nodeId);
    if (!targetNode)
      return {
        ok: false,
        failure: fail(
          "not_found",
          "Adventure node was not found on this canvas.",
        ),
      };
    const guard = isAdventureNodeHydratable(targetNode);
    if (!guard.ok) {
      return {
        ok: false,
        failure: fail(
          "horizon",
          guard.reason ??
            "Expand this Horizon sketch before materializing it to your Vault.",
        ),
      };
    }
    return {
      ok: true,
      ctx: {
        canvasId: params.canvasId,
        capturedVaultId: this.vaultPort.activeVaultId ?? null,
        canvas,
        rawNodes,
        rawEdges,
        advNodes,
        targetNode,
      },
    };
  }

  async hydrateNode(
    params: HydrateCanvasNodeParams,
    preloadedCatalogue?: LoadedAdventureArtworkCatalogue,
  ): Promise<HydrateCanvasNodeResult> {
    throwIfAborted(params.signal);
    if (this.vaultPort.isGuest)
      return fail(
        "guest",
        "Guest sessions cannot materialize entities into the Vault.",
      );
    const resolved = this.resolveTargetNode(params);
    if (!resolved.ok) return resolved.failure;
    const { ctx } = resolved;

    const existingId = ctx.targetNode.data.entityId?.trim();
    const existingEntity = existingId
      ? this.vaultPort.entities?.[existingId]
      : undefined;
    if (existingId && existingEntity)
      return this.reuseLinkedEntity(
        ctx,
        existingId,
        existingEntity,
        params.signal,
      );

    const created = await this.resolveDraftAndCreateEntity(ctx, {
      ...params,
      preloadedCatalogue,
    });
    if (!created.ok) return created;
    return this.finalizeHydratedNode(ctx, {
      ...params,
      ...created,
      clearedStaleEntityId: Boolean(existingId),
    });
  }

  private async hydrateActOneStep(
    params: BatchLoopParams & { target: AdventureNode },
  ) {
    let nextNodes = params.workingNodes;
    try {
      const result = await this.hydrateNode(
        {
          canvasId: params.canvasId,
          nodeId: params.target.id,
          nodes: nextNodes,
          edges: params.workingEdges,
          canvas: this.resolveCanvas(params.canvasId, params.canvas),
          useAI: params.useAI,
          signal: params.signal,
          onNodeDataPersisted: (id, nextData) => {
            nextNodes = nextNodes.map((n) =>
              n.id === id ? { ...n, data: nextData } : n,
            );
            params.onNodeDataPersisted?.(id, nextData);
          },
        },
        params.catalogue,
      );
      return { ok: true as const, result, nextNodes };
    } catch (error) {
      if (isAbortError(error, params.signal)) {
        return { ok: false as const, aborted: true as const };
      }
      throw error;
    }
  }

  async materializeActOne(
    params: MaterializeActOneParams,
  ): Promise<MaterializeActOneResult> {
    throwIfAborted(params.signal);
    if (this.vaultPort.isGuest) {
      return buildBatchResult({
        ok: false,
        error: "Guest sessions cannot materialize entities into the Vault.",
      });
    }

    const { canvas, rawNodes, rawEdges } = this.loadCanvasContext(params);
    const targets = collectActOneTargets(
      rawNodes,
      this.vaultPort.entities ?? {},
    );
    if (targets.length === 0) return buildBatchResult();

    const catalogue = await this.artworkResolver.loadCatalogue();
    throwIfAborted(params.signal);

    return this.runActOneLoop({
      ...params,
      canvas,
      workingNodes: [...rawNodes],
      workingEdges: [...rawEdges],
      targets,
      catalogue,
    });
  }

  private recordActOneStepOutcome(
    result: HydrateCanvasNodeResult,
    acc: {
      totalCount: number;
      createdEntityIds: string[];
      createdConnections: PlannedVaultConnection[];
      warnings: string[];
      skippedCount: number;
    },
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

  private async runActOneLoop(
    params: BatchLoopParams,
  ): Promise<MaterializeActOneResult> {
    let workingNodes = params.workingNodes;
    const acc = {
      totalCount: params.targets.length,
      createdEntityIds: [] as string[],
      createdConnections: [] as PlannedVaultConnection[],
      warnings: [] as string[],
      skippedCount: 0,
    };
    const abortBatch = () =>
      buildBatchResult({
        ...acc,
        ok: false,
        aborted: true,
        hydratedCount: acc.createdEntityIds.length,
      });

    for (let index = 0; index < params.targets.length; index++) {
      const target = params.targets[index];
      if (params.signal?.aborted) return abortBatch();
      params.onProgress?.({
        done: index,
        total: params.targets.length,
        currentTitle: target.data.title || "Untitled Node",
        nodeId: target.id,
      });

      const step = await this.hydrateActOneStep({
        ...params,
        target,
        workingNodes,
      });
      if (!step.ok) return abortBatch();
      workingNodes = step.nextNodes;
      const abortedByVault = this.recordActOneStepOutcome(step.result, acc);
      if (abortedByVault) return abortedByVault;
    }

    params.onProgress?.({
      done: params.targets.length,
      total: params.targets.length,
      currentTitle: "",
      nodeId: "",
    });
    return buildBatchResult({
      ...acc,
      hydratedCount: acc.createdEntityIds.length,
    });
  }
}

export const adventureNodeHydrationService =
  new AdventureNodeHydrationService();
