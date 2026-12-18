/**
 * Shared contracts for Adventure Canvas node hydration (#6026): ports,
 * parameters, results, and the hydration link fields a node carries.
 */

import type { Canvas, CanvasEdge } from "@codex/canvas-engine";
import type { Edge } from "@xyflow/svelte";
import type { Entity } from "schema";
import type {
  AdventureHydrationKind,
  AdventureNodeData,
  AdventureNodeHydrationContext,
  HydrateAdventureNodeOptions,
  HydratedAdventureEntityDraft,
  PlannedVaultConnection,
} from "generator-engine/adventure";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import type { Clock } from "#lib/utils/runtime-deps.js";
import type { AdventureNodeArtworkResolver } from "./adventure-node-artwork";

/** Fields hydration writes onto a node; everything else is user content. */
const HYDRATION_LINK_FIELDS = [
  "entityId",
  "entityCategory",
  "hydratedAt",
  "hydratedVisibility",
  "hydrationKindOverride",
] as const;

export type HydrationLinkPatch = Partial<
  Pick<AdventureNodeData, (typeof HYDRATION_LINK_FIELDS)[number]>
>;

export interface LiveCanvasGraph {
  nodes: readonly CanvasLikeNode[];
  edges: readonly (Edge | CanvasEdge)[];
}

const LINK_FIELD_SET: ReadonlySet<string> = new Set(HYDRATION_LINK_FIELDS);

export function pickHydrationLinkFields(data: unknown): HydrationLinkPatch {
  const record = (data ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    HYDRATION_LINK_FIELDS.filter((key) => record[key] !== undefined).map(
      (key) => [key, record[key]],
    ),
  ) as HydrationLinkPatch;
}

/**
 * Stable fingerprint of a node's user-authored content (all data except the
 * hydration link fields), used to detect edits made while hydration ran.
 */
export function hydrationSourceFingerprint(data: unknown): string {
  const record = (data ?? {}) as Record<string, unknown>;
  return JSON.stringify(
    Object.keys(record)
      .filter((key) => !LINK_FIELD_SET.has(key) && record[key] !== undefined)
      .sort()
      .map((key) => [key, record[key]]),
  );
}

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
    options?: { hidden?: boolean },
  ) => Promise<boolean>;
  setConnectionHidden?: (
    sourceId: string,
    targetId: string,
    type: string,
    hidden: boolean,
    label?: string,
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
  /** Fresh read of the on-screen graph, used when the link is saved. */
  getLiveGraph?: () => LiveCanvasGraph;
  /** Receives only the hydration link fields that were saved. */
  onNodeDataPersisted?: (nodeId: string, linkPatch: HydrationLinkPatch) => void;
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
        | "node_changed"
        | "save_failed"
        /** A Vault entry was created but could not be linked or removed. */
        | "orphaned_entry";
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
  getLiveGraph?: () => LiveCanvasGraph;
  onNodeDataPersisted?: (nodeId: string, linkPatch: HydrationLinkPatch) => void;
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
  /** Set when an unlinked Vault entry must be removed by hand. */
  recoveryMessage?: string;
}
