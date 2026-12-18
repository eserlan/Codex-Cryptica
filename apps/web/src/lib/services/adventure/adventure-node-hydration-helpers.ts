/**
 * Pure Canvas/Flow conversion, scenario metadata extraction, and Act I eligibility
 * helpers for Adventure Canvas Node Hydration (#6026).
 */

import type { Canvas, CanvasEdge, CanvasNode } from "@codex/canvas-engine";
import type { Edge, Node } from "@xyflow/svelte";
import type { Entity } from "schema";
import {
  ADVENTURE_EDGE_TYPE_SET,
  ADVENTURE_NODE_TYPE_SET,
  hydrateAdventureNodeDraft,
  planAdventureVaultConnections,
  type AdventureEdge,
  type AdventureEdgeType,
  type AdventureHydrationKind,
  type AdventureNode,
  type AdventureNodeData,
  type AdventureNodeHydrationContext,
  type AdventureNodeType,
  type ExistingVaultEntityConnections,
  type HydrateAdventureNodeOptions,
  type HydratedAdventureEntityDraft,
  type PlannedVaultConnection,
} from "generator-engine/adventure";
import { throwIfAborted } from "generator-engine/staged-runtime";
import { onlineStatus } from "#lib/stores/online.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import type { Clock } from "#lib/utils/runtime-deps.js";
import {
  flowEdgeToCanvasEdge,
  flowNodeToCanvasNode,
} from "#lib/components/canvas/canvas-workspace-helpers.js";
import type { AdventureNodeArtworkResolver } from "./adventure-node-artwork";

const ACT_ONE_NODE_ORDER: Readonly<Record<string, number>> = {
  location: 0,
  npc: 1,
  clue: 2,
  threat: 3,
};

const HYDRATABLE_BATCH_TYPES = new Set<AdventureNodeType>([
  "location",
  "npc",
  "clue",
  "threat",
]);

export interface CanvasLikeNode {
  id: string;
  type?: string;
  position?: { x: number; y: number };
  width?: number;
  height?: number;
  parentId?: string;
  extent?: unknown;
  style?: unknown;
  data?: unknown;
}

export interface HydrationVaultPort {
  readonly isGuest?: boolean;
  readonly activeVaultId?: string | null;
  readonly entities?: Record<string, LocalEntity | Entity | undefined>;
  readonly canvases?: Record<string, Canvas>;
  createEntity?: (
    type: Entity["type"],
    title: string,
    initialData?: Partial<Entity>,
  ) => Promise<string>;
  saveCanvas?: (
    canvasId: string,
    options?: { explicitVaultId?: string },
  ) => Promise<boolean | void>;
  /** Used to roll back an entity whose Canvas link could not be saved. */
  deleteEntity?: (entityId: string) => Promise<unknown>;
  addConnection?: (
    sourceId: string,
    targetId: string,
    type: string,
    label?: string,
    strength?: number,
  ) => Promise<boolean>;
  setConnectionHidden?: (
    sourceId: string,
    targetId: string,
    type: string,
    hidden: boolean,
  ) => Promise<boolean>;
}

export interface AdventureNodeHydrationDependencies {
  vault?: HydrationVaultPort;
  canvasRegistry?: { readonly canvases?: Record<string, Canvas> };
  artworkResolver?: Pick<AdventureNodeArtworkResolver, "loadCatalogue">;
  hydrateDraft?: (
    context: AdventureNodeHydrationContext,
    options: HydrateAdventureNodeOptions,
  ) => Promise<HydratedAdventureEntityDraft>;
  isAIAllowed?: () => boolean;
  getThemeId?: () => string | undefined;
  clock?: Clock;
}

export interface HydrateCanvasNodeParams {
  canvasId: string;
  nodeId: string;
  nodes?: readonly CanvasLikeNode[];
  edges?: readonly (Edge | CanvasEdge)[];
  canvas?: Canvas;
  useAI?: boolean;
  hydrationKindOverride?: AdventureHydrationKind;
  visibilityOverride?: "visible" | "hidden";
  signal?: AbortSignal;
  onNodeDataPersisted?: (nodeId: string, nextData: AdventureNodeData) => void;
}

export type HydrateCanvasNodeResult =
  | {
      ok: true;
      entityId: string;
      title: string;
      entityType: Entity["type"];
      reusedExisting: boolean;
      clearedStaleEntityId: boolean;
      aiFallback: boolean;
      warnings: string[];
      createdConnections: PlannedVaultConnection[];
      updatedNodeData: AdventureNodeData;
    }
  | {
      ok: false;
      reason:
        | "guest"
        | "horizon"
        | "not_found"
        | "vault_changed"
        | "save_failed";
      error: string;
    };

export interface MaterializeActOneParams {
  canvasId: string;
  nodes?: readonly CanvasLikeNode[];
  edges?: readonly (Edge | CanvasEdge)[];
  canvas?: Canvas;
  useAI?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: {
    done: number;
    total: number;
    currentTitle: string;
    nodeId: string;
  }) => void;
  onNodeDataPersisted?: (nodeId: string, nextData: AdventureNodeData) => void;
}

export interface MaterializeActOneResult {
  ok: boolean;
  aborted: boolean;
  hydratedCount: number;
  skippedCount: number;
  totalCount: number;
  createdEntityIds: string[];
  createdConnections: PlannedVaultConnection[];
  warnings: string[];
  error?: string;
}

export function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  return (
    Boolean(signal?.aborted) ||
    (error instanceof DOMException && error.name === "AbortError")
  );
}

export function toAdventureNode(raw: CanvasLikeNode): AdventureNode | null {
  const data = (raw.data ?? {}) as Partial<AdventureNodeData>;
  const candidate = typeof data.type === "string" ? data.type : raw.type;
  if (!candidate || !ADVENTURE_NODE_TYPE_SET.has(candidate)) return null;
  const nodeType = candidate as AdventureNodeType;
  return {
    id: raw.id,
    type: nodeType,
    position: raw.position ?? { x: 0, y: 0 },
    data: {
      ...data,
      title: typeof data.title === "string" ? data.title : "",
      type: nodeType,
    },
  };
}

export function toAdventureEdge(raw: Edge | CanvasEdge): AdventureEdge {
  const data = (raw.data ?? {}) as Record<string, unknown>;
  const candidate =
    typeof raw.type === "string" && ADVENTURE_EDGE_TYPE_SET.has(raw.type)
      ? raw.type
      : typeof data.type === "string" && ADVENTURE_EDGE_TYPE_SET.has(data.type)
        ? data.type
        : "";
  const edgeType = ADVENTURE_EDGE_TYPE_SET.has(candidate)
    ? (candidate as AdventureEdgeType)
    : "leads_to";
  const label =
    typeof raw.label === "string" && raw.label
      ? raw.label
      : typeof data.label === "string" && data.label
        ? data.label
        : undefined;
  return {
    id: raw.id || `edge-${raw.source}-${raw.target}`,
    source: raw.source,
    target: raw.target,
    ...(label ? { label } : {}),
    type: edgeType,
  };
}

function toCanvasNodeArray(nodes: readonly CanvasLikeNode[]): CanvasNode[] {
  return nodes.flatMap((n) => {
    if (
      n.type === "file" &&
      "file" in n &&
      !(n.data as Record<string, unknown> | undefined)?.file
    ) {
      return [n as CanvasNode];
    }
    const converted = flowNodeToCanvasNode(n as unknown as Node);
    return converted ? [converted] : [];
  });
}

function pickString(...candidates: unknown[]): string | undefined {
  for (const value of candidates) {
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}

export function extractScenarioMetadata(
  canvas: Canvas | undefined,
  fallbackThemeId?: string,
) {
  const metadata = (canvas?.metadata ?? {}) as Record<string, unknown>;
  const scenario = (metadata.adventureScenario ?? null) as Record<
    string,
    unknown
  > | null;
  const lockedTruth = (scenario?.lockedTruth ?? null) as Record<
    string,
    unknown
  > | null;
  const genre =
    pickString(scenario?.genre, metadata.genre) ?? "Classic Fantasy";
  const themeId = pickString(
    scenario?.themeId,
    metadata.themeId,
    fallbackThemeId,
  );
  const scenarioTitle = pickString(scenario?.title, canvas?.name);
  const scenarioSummary = pickString(scenario?.summary);
  const hiddenTruth = pickString(lockedTruth?.hiddenTruth);
  const midpointTurn = pickString(lockedTruth?.midpointTurn);
  return {
    genre,
    ...(themeId ? { themeId } : {}),
    ...(scenarioTitle ? { scenarioTitle } : {}),
    ...(scenarioSummary ? { scenarioSummary } : {}),
    ...(hiddenTruth ? { hiddenTruth } : {}),
    ...(midpointTurn ? { midpointTurn } : {}),
  };
}

export function isActOneHydratableNode(
  node: AdventureNode,
  entities: Record<string, LocalEntity | Entity | undefined> | undefined,
): boolean {
  if (!HYDRATABLE_BATCH_TYPES.has(node.type)) return false;
  if (node.data.detailState === "horizon") return false;
  if (node.data.act !== undefined && node.data.act !== 1) return false;
  const linkedId = node.data.entityId?.trim();
  return !(linkedId && entities?.[linkedId]);
}

export function buildBatchResult(
  partial: Partial<MaterializeActOneResult> = {},
): MaterializeActOneResult {
  return {
    ok: true,
    aborted: false,
    hydratedCount: 0,
    skippedCount: 0,
    totalCount: 0,
    createdEntityIds: [],
    createdConnections: [],
    warnings: [],
    ...partial,
  };
}

export function defaultIsAIAllowed(): boolean {
  const online = typeof navigator === "undefined" || navigator.onLine;
  return onlineStatus.current && online && !discoveryPolicyStore.aiDisabled;
}

export async function defaultHydrateDraft(
  context: AdventureNodeHydrationContext,
  options: HydrateAdventureNodeOptions,
): Promise<HydratedAdventureEntityDraft> {
  if (options.useAI && !options.aiDisabled) {
    const { generatorEngine } =
      await import("#lib/services/seo/generator-engine.js");
    return generatorEngine.hydrateAdventureNode(context, options);
  }
  return hydrateAdventureNodeDraft(context, {
    ...options,
    useAI: false,
    aiDisabled: true,
  });
}

export function collectActOneTargets(
  rawNodes: readonly CanvasLikeNode[],
  entities: Record<string, LocalEntity | Entity | undefined>,
): AdventureNode[] {
  return rawNodes
    .map(toAdventureNode)
    .filter((n): n is AdventureNode => n !== null)
    .filter((n) => isActOneHydratableNode(n, entities))
    .sort(
      (a, b) =>
        (ACT_ONE_NODE_ORDER[a.type] ?? 99) - (ACT_ONE_NODE_ORDER[b.type] ?? 99),
    );
}

export function buildUpdatedCanvasSnapshot(params: {
  canvasId: string;
  baseCanvas: Canvas | undefined;
  updatedRawNodes: readonly CanvasLikeNode[];
  rawEdges: readonly (Edge | CanvasEdge)[];
  nowMs: number;
}): Canvas {
  const base = params.baseCanvas ?? {
    id: params.canvasId,
    name: "Untitled Workspace",
    slug: params.canvasId,
    nodes: [],
    edges: [],
  };
  return {
    ...base,
    nodes: toCanvasNodeArray(params.updatedRawNodes),
    edges: params.rawEdges.map((e) => flowEdgeToCanvasEdge(e as Edge)),
    lastModified: params.nowMs,
  };
}

export async function createVaultEntityFromDraft(
  vaultPort: HydrationVaultPort,
  draft: HydratedAdventureEntityDraft,
  signal?: AbortSignal,
): Promise<
  | { ok: true; entityId: string }
  | { ok: false; reason: "save_failed"; error: string }
> {
  if (!vaultPort.createEntity) {
    return {
      ok: false,
      reason: "save_failed",
      error: "Vault entity creation is unavailable.",
    };
  }
  try {
    const entityId = await vaultPort.createEntity(
      draft.entityType,
      draft.title,
      {
        content: draft.content,
        lore: draft.lore,
        kind: draft.kind,
        visibility: draft.visibility,
        labels: draft.labels,
        silhouette: draft.silhouette,
        ...(draft.illustrationId
          ? { illustrationId: draft.illustrationId }
          : {}),
      },
    );
    return { ok: true, entityId };
  } catch (error) {
    if (isAbortError(error, signal)) throw error;
    return {
      ok: false,
      reason: "save_failed",
      error:
        error instanceof Error
          ? error.message
          : "Failed to create Vault entity.",
    };
  }
}

async function applySingleVaultConnection(
  vaultPort: HydrationVaultPort,
  conn: PlannedVaultConnection,
  signal?: AbortSignal,
): Promise<boolean> {
  try {
    if (conn.action === "hide") {
      if (!vaultPort.setConnectionHidden) return false;
      const hidden = await vaultPort.setConnectionHidden(
        conn.sourceEntityId,
        conn.targetEntityId,
        conn.type,
        true,
      );
      return hidden !== false;
    }
    if (!vaultPort.addConnection) return false;
    const added = await vaultPort.addConnection(
      conn.sourceEntityId,
      conn.targetEntityId,
      conn.type,
      conn.label,
    );
    if (added === false) return false;
    if (conn.hidden && vaultPort.setConnectionHidden) {
      await vaultPort.setConnectionHidden(
        conn.sourceEntityId,
        conn.targetEntityId,
        conn.type,
        true,
      );
    }
    return true;
  } catch (error) {
    if (isAbortError(error, signal)) throw error;
    console.warn("[AdventureHydration] Failed to wire connection:", error);
    return false;
  }
}

export function buildHydratedNodeData(params: {
  nodeData: AdventureNodeData;
  entityId: string;
  draft: HydratedAdventureEntityDraft;
  nowMs: number;
  hydrationKindOverride?: HydrateCanvasNodeParams["hydrationKindOverride"];
}): AdventureNodeData {
  return {
    ...params.nodeData,
    entityId: params.entityId,
    entityCategory: params.draft.entityType,
    hydratedAt: params.nowMs,
    hydratedVisibility: params.draft.visibility,
    ...(params.hydrationKindOverride
      ? { hydrationKindOverride: params.hydrationKindOverride }
      : {}),
  };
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
