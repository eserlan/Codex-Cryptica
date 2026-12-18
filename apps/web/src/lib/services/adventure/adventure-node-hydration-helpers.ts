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
  isAdventureNodeHydratable,
  type AdventureEdge,
  type AdventureEdgeType,
  type AdventureHydrationKind,
  type AdventureNode,
  type AdventureNodeData,
  type AdventureNodeHydrationContext,
  type AdventureNodeType,
  type HydrateAdventureNodeOptions,
  type HydratedAdventureEntityDraft,
} from "generator-engine/adventure";
import { onlineStatus } from "#lib/stores/online.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import {
  flowEdgeToCanvasEdge,
  flowNodeToCanvasNode,
} from "#lib/components/canvas/canvas-workspace-helpers.js";
import type {
  CanvasLikeNode,
  HydrateCanvasNodeResult,
  HydrationLinkPatch,
  HydrationVaultPort,
  MaterializeActOneResult,
} from "./adventure-node-hydration-contracts";

export type HydrationFailure = Extract<HydrateCanvasNodeResult, { ok: false }>;

export const hydrationFailure = (
  reason: HydrationFailure["reason"],
  error: string,
): HydrationFailure => ({ ok: false, reason, error });

/** A node, its direct neighbours and the edges that touch it. */
export function focusSubgraph(
  graph: {
    nodes: readonly CanvasLikeNode[];
    edges: readonly (Edge | CanvasEdge)[];
  },
  nodeId: string,
) {
  const edges = graph.edges.filter(
    (e) => e.source === nodeId || e.target === nodeId,
  );
  const ids = new Set([nodeId, ...edges.flatMap((e) => [e.source, e.target])]);
  return { nodes: graph.nodes.filter((n) => ids.has(n.id)), edges };
}

/** Finds the node to hydrate and checks it is detailed enough to hydrate. */
export function findHydrationTarget(
  nodes: readonly CanvasLikeNode[],
  nodeId: string,
):
  | { ok: true; advNodes: AdventureNode[]; targetNode: AdventureNode }
  | { ok: false; failure: HydrationFailure } {
  const advNodes = nodes
    .map(toAdventureNode)
    .filter((n): n is AdventureNode => n !== null);
  const targetNode = advNodes.find((n) => n.id === nodeId);
  if (!targetNode) {
    return {
      ok: false,
      failure: hydrationFailure(
        "not_found",
        "Adventure node was not found on this canvas.",
      ),
    };
  }
  const guard = isAdventureNodeHydratable(targetNode);
  if (!guard.ok) {
    return {
      ok: false,
      failure: hydrationFailure(
        "horizon",
        guard.reason ??
          "Expand this Horizon sketch before materializing it to your Vault.",
      ),
    };
  }
  return { ok: true, advNodes, targetNode };
}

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

const MARKDOWN_INLINE_IMAGE = /!\[([^\]]*)\]\([^)]*\)/g;
const MARKDOWN_REFERENCE_IMAGE = /!\[([^\]]*)\]\[[^\]]*\]/g;
const HTML_IMAGE = /<img\b[^>]*>/gi;
const HTML_ALT = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

/**
 * Removes images from generated text before it is saved, keeping their alt
 * text. Model output must never make a reader's browser fetch from a host
 * the model picked (reports render entry text with images allowed).
 */
function stripEmbeddedImages<T extends string | undefined>(text: T): T {
  if (!text) return text;
  return text
    .replace(MARKDOWN_INLINE_IMAGE, "$1")
    .replace(MARKDOWN_REFERENCE_IMAGE, "$1")
    .replace(HTML_IMAGE, (tag) => {
      const alt = HTML_ALT.exec(tag);
      return alt ? (alt[1] ?? alt[2] ?? "") : "";
    }) as T;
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
        content: stripEmbeddedImages(draft.content),
        lore: stripEmbeddedImages(draft.lore),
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

export function buildHydrationLinkPatch(params: {
  entityId: string;
  draft: HydratedAdventureEntityDraft;
  nowMs: number;
  hydrationKindOverride?: AdventureHydrationKind;
}): HydrationLinkPatch {
  return {
    entityId: params.entityId,
    entityCategory: params.draft.entityType,
    hydratedAt: params.nowMs,
    hydratedVisibility: params.draft.visibility,
    ...(params.hydrationKindOverride
      ? { hydrationKindOverride: params.hydrationKindOverride }
      : {}),
  };
}
