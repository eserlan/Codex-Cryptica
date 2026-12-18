/**
 * Web Vault & Canvas Hydration Service for Adventure Canvas Nodes (#6026).
 * Single-node hydration lives here; Canvas link persistence, connection
 * wiring and the Act I batch are delegated to their own modules.
 */

import type { Canvas, CanvasEdge } from "@codex/canvas-engine";
import type { Edge } from "@xyflow/svelte";
import type { Entity } from "schema";
import {
  collectNodeHydrationContext,
  type AdventureNode,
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
import { materializeActOneBatch } from "./adventure-node-hydration-batch";
import { applyPlannedVaultConnections } from "./adventure-node-hydration-connections";
import {
  hydrationSourceFingerprint,
  type AdventureNodeHydrationDependencies,
  type CanvasLikeNode,
  type HydrateCanvasNodeParams,
  type HydrateCanvasNodeResult,
  type HydrationVaultPort,
  type LiveCanvasGraph,
  type MaterializeActOneParams,
  type MaterializeActOneResult,
} from "./adventure-node-hydration-contracts";
import {
  buildHydrationLinkPatch,
  createVaultEntityFromDraft,
  defaultHydrateDraft,
  defaultIsAIAllowed,
  extractScenarioMetadata,
  findHydrationTarget,
  focusSubgraph,
  hydrationFailure,
  type HydrationFailure,
  isAbortError,
  isActOneHydratableNode,
  toAdventureEdge,
  toAdventureNode,
} from "./adventure-node-hydration-helpers";
import { HydrationLinkWriter } from "./adventure-node-hydration-link-writer";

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

const fail = hydrationFailure;

interface ResolvedTargetContext {
  canvasId: string;
  capturedVaultId: string | null;
  canvas: Canvas | undefined;
  rawNodes: readonly CanvasLikeNode[];
  rawEdges: readonly (Edge | CanvasEdge)[];
  advNodes: AdventureNode[];
  targetNode: AdventureNode;
}

interface CreatedEntity {
  entityId: string;
  draft: HydratedAdventureEntityDraft;
}

export class AdventureNodeHydrationService {
  private readonly vaultPort: HydrationVaultPort;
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
  private readonly links: HydrationLinkWriter;

  constructor(deps: AdventureNodeHydrationDependencies = {}) {
    this.vaultPort = deps.vault ?? vault;
    this.artworkResolver = deps.artworkResolver ?? adventureNodeArtworkResolver;
    this.hydrateDraftFn = deps.hydrateDraft ?? defaultHydrateDraft;
    this.isAIAllowedFn = deps.isAIAllowed ?? defaultIsAIAllowed;
    this.getThemeIdFn = deps.getThemeId ?? (() => themeStore.worldThemeId);
    this.clock = deps.clock ?? systemClock;
    this.links = new HydrationLinkWriter(
      this.vaultPort,
      deps.canvasRegistry ?? canvasRegistry,
      this.clock,
    );
  }

  /** AI runs only when asked for and allowed; otherwise all work is local. */
  private isAIEffective(useAI: boolean | undefined): boolean {
    return Boolean(useAI) && this.isAIAllowedFn();
  }

  private loadCatalogue(localOnly: boolean) {
    return this.artworkResolver.loadCatalogue({ localOnly });
  }

  private loadGraph(
    params: Pick<
      HydrateCanvasNodeParams,
      "canvasId" | "canvas" | "nodes" | "edges"
    >,
  ): LiveCanvasGraph & { canvas: Canvas | undefined } {
    const canvas = this.links.resolveCanvas(params.canvasId, params.canvas);
    return {
      canvas,
      nodes: params.nodes ?? canvas?.nodes ?? [],
      edges: params.edges ?? canvas?.edges ?? [],
    };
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
    const graph = this.loadGraph(params);
    const capturedVaultId =
      params.capturedVaultId ?? this.vaultPort.activeVaultId ?? null;
    return applyPlannedVaultConnections({
      vaultPort: this.vaultPort,
      rawNodes: graph.nodes,
      rawEdges: graph.edges,
      focusNodeId: params.focusNodeId,
      signal: params.signal,
      isSameVault: () => this.links.isSameVault(capturedVaultId),
    });
  }

  private async resolveDraftAndCreateEntity(
    ctx: ResolvedTargetContext,
    params: HydrateCanvasNodeParams & {
      preloadedCatalogue?: LoadedAdventureArtworkCatalogue;
    },
  ): Promise<({ ok: true } & CreatedEntity) | HydrationFailure> {
    const context = collectNodeHydrationContext({
      node: ctx.targetNode,
      nodes: ctx.advNodes,
      edges: ctx.rawEdges.map(toAdventureEdge),
      ...extractScenarioMetadata(ctx.canvas, this.getThemeIdFn()),
      hydrationKindOverride: params.hydrationKindOverride,
    });
    const useAI = this.isAIEffective(params.useAI);
    const catalogue =
      params.preloadedCatalogue ?? (await this.loadCatalogue(!useAI));
    throwIfAborted(params.signal);
    if (!this.links.isSameVault(ctx.capturedVaultId))
      return fail(
        "vault_changed",
        "Active Vault changed before hydration could finish.",
      );

    const draft = await this.hydrateDraftFn(context, {
      useAI,
      aiDisabled: !this.isAIAllowedFn(),
      hydrationKindOverride: params.hydrationKindOverride,
      visibilityOverride: params.visibilityOverride,
      signal: params.signal,
      artworkAssets: catalogue.assets,
      artworkAliases: catalogue.aliases,
    });
    throwIfAborted(params.signal);
    if (!this.links.isSameVault(ctx.capturedVaultId))
      return fail(
        "vault_changed",
        "Active Vault changed before entity creation.",
      );
    const created = await createVaultEntityFromDraft(
      this.vaultPort,
      draft,
      params.signal,
    );
    if (!created.ok) return created;
    // Entity creation cannot be interrupted, so a cancel that arrived while
    // it ran is honoured here, before the item is linked or counted.
    if (params.signal?.aborted) {
      if (
        await this.links.rollBackEntity(ctx.capturedVaultId, created.entityId)
      )
        throwIfAborted(params.signal);
      // Cleanup could not be confirmed (e.g. the Vault was switched), so the
      // cancel is reported as needing recovery rather than as clean.
      return fail(
        "orphaned_entry",
        `Hydration was cancelled after "${draft.title}" was created, so it is not linked to the Canvas. Remove the unlinked Vault entry "${draft.title}" before trying again.`,
      );
    }
    return { ok: true, entityId: created.entityId, draft };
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
   * Once the link is saved the item is committed: connection wiring is
   * best-effort, and a cancel here stops wiring without un-counting it.
   */
  private async wireCommittedNode(
    ctx: ResolvedTargetContext,
    graph: LiveCanvasGraph,
    signal?: AbortSignal,
  ): Promise<PlannedVaultConnection[]> {
    try {
      const local = focusSubgraph(graph, ctx.targetNode.id);
      return await this.wireConnections({
        canvasId: ctx.canvasId,
        nodes: local.nodes,
        edges: local.edges,
        focusNodeId: ctx.targetNode.id,
        signal,
        capturedVaultId: ctx.capturedVaultId,
      });
    } catch (error) {
      if (isAbortError(error, signal)) return [];
      throw error;
    }
  }

  private async finalizeHydratedNode(
    ctx: ResolvedTargetContext,
    params: HydrateCanvasNodeParams,
    created: CreatedEntity,
    clearedStaleEntityId: boolean,
  ): Promise<HydrateCanvasNodeResult> {
    const linkPatch = buildHydrationLinkPatch({
      entityId: created.entityId,
      draft: created.draft,
      nowMs: this.clock.now(),
      hydrationKindOverride: params.hydrationKindOverride,
    });
    const persisted = await this.links.persistLink({
      canvasId: ctx.canvasId,
      capturedVaultId: ctx.capturedVaultId,
      nodeId: ctx.targetNode.id,
      linkPatch,
      sourceFingerprint: hydrationSourceFingerprint(ctx.targetNode.data),
      fallbackGraph: { nodes: ctx.rawNodes, edges: ctx.rawEdges },
      getLiveGraph: params.getLiveGraph,
    });
    if (persisted.status !== "saved")
      return this.links.rollBackUnlinked(ctx.capturedVaultId, {
        reason: persisted.status,
        entityId: created.entityId,
        entryTitle: created.draft.title,
        nodeTitle: ctx.targetNode.data.title,
      });
    params.onNodeDataPersisted?.(ctx.targetNode.id, linkPatch);
    const createdConnections = await this.wireCommittedNode(
      ctx,
      persisted.graph,
      params.signal,
    );
    return {
      ok: true,
      entityId: created.entityId,
      title: created.draft.title,
      entityType: created.draft.entityType,
      reusedExisting: false,
      clearedStaleEntityId,
      aiFallback: created.draft.aiFallback,
      warnings: created.draft.warnings,
      createdConnections,
      updatedNodeData: persisted.nodeData as AdventureNode["data"],
    };
  }

  private resolveTargetNode(
    params: HydrateCanvasNodeParams,
  ):
    | { ok: true; ctx: ResolvedTargetContext }
    | { ok: false; failure: HydrateCanvasNodeResult } {
    const graph = this.loadGraph(params);
    const found = findHydrationTarget(graph.nodes, params.nodeId);
    if (!found.ok) return found;
    return {
      ok: true,
      ctx: {
        canvasId: params.canvasId,
        capturedVaultId: this.vaultPort.activeVaultId ?? null,
        canvas: graph.canvas,
        rawNodes: graph.nodes,
        rawEdges: graph.edges,
        advNodes: found.advNodes,
        targetNode: found.targetNode,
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
    return this.finalizeHydratedNode(ctx, params, created, Boolean(existingId));
  }

  materializeActOne(
    params: MaterializeActOneParams,
  ): Promise<MaterializeActOneResult> {
    return materializeActOneBatch(
      {
        isGuest: Boolean(this.vaultPort.isGuest),
        entities: this.vaultPort.entities ?? {},
        loadGraph: (p) => this.loadGraph(p),
        readStoredGraph: (canvasId) => this.links.readStoredGraph(canvasId),
        loadCatalogue: (localOnly) => this.loadCatalogue(localOnly),
        isAIEffective: (useAI) => this.isAIEffective(useAI),
        hydrateNode: (p, catalogue) => this.hydrateNode(p, catalogue),
      },
      params,
    );
  }
}

export const adventureNodeHydrationService =
  new AdventureNodeHydrationService();
