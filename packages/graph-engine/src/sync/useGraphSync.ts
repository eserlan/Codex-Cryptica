import type { Core } from "cytoscape";
import {
  performanceRecorder,
  type PerformanceRecorder,
} from "@codex/performance-observability";
import type { GraphNode, GraphEdge } from "../transformer";
import type { LayoutRequest } from "../LayoutManager";
import { applyFit } from "../fit-bounds";

export interface SyncOptions {
  elements: (GraphNode | GraphEdge)[];
  vaultStatus:
    | "loading"
    | "idle"
    | "error"
    | "saving"
    | "saved"
    | "needs-permission";
  initialLoaded: boolean;
  isTemporalMetadataEqual: (a: any, b: any) => boolean;
  activeLabels?: Set<string>;
  labelFilterMode?: "AND" | "OR";
  activeCategories?: Set<string>;
  /**
   * The caller has established that only a large-graph focus set changed.
   * Retained elements are therefore known to have unchanged data and filter
   * state, so reconciliation may limit work to the membership delta.
   */
  focusMembershipOnly?: boolean;
  skipRenderedWeightSync?: boolean;
  performanceRecorder?: PerformanceRecorder;
  onFirstElements?: () => void;
  onLayoutUpdate?: (req: LayoutRequest) => void;
}

const isNodeRendered = (node: any) =>
  !node.hasClass("filtered-out") &&
  !node.hasClass("category-filtered-out") &&
  !node.hasClass("timeline-hidden");

const syncRenderedWeights = (
  elementMap: Map<string, any>,
  elements: (GraphNode | GraphEdge)[],
) => {
  const graphNodes: any[] = [];

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.group !== "nodes") continue;

    const node = elementMap.get(el.data.id);
    if (node) graphNodes.push(node);
  }

  const visibleNodeIds = new Set<string>();
  for (let i = 0; i < graphNodes.length; i++) {
    const node = graphNodes[i];
    if (isNodeRendered(node)) visibleNodeIds.add(node.id());
  }

  const weights = new Map<string, number>();
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.group !== "edges") continue;
    const sourceId = (el as GraphEdge).data.source;
    const targetId = (el as GraphEdge).data.target;
    if (
      sourceId &&
      targetId &&
      visibleNodeIds.has(sourceId) &&
      visibleNodeIds.has(targetId)
    ) {
      weights.set(sourceId, (weights.get(sourceId) ?? 0) + 1);
      if (targetId !== sourceId) {
        weights.set(targetId, (weights.get(targetId) ?? 0) + 1);
      }
    }
  }

  for (let i = 0; i < graphNodes.length; i++) {
    const node = graphNodes[i];
    const nextWeight = weights.get(node.id()) ?? 0;
    if (node.data("weight") !== nextWeight) {
      node.data("weight", nextWeight);
    }
  }
};

/**
 * Pass 1 — Reconcile existing elements against the target set.
 * Partitions current cy elements into a reusable `elementMap` (kept) and
 * `elementsToRemove` (stale). The caller removes stale elements inside its
 * outer renderer batch so every reconciliation phase is atomic.
 */
function reconcileElements(
  cy: Core,
  elements: (GraphNode | GraphEdge)[],
): { elementMap: Map<string, any>; elementsToRemove: any[] } {
  const targetIds = new Set(elements.map((el) => el.data.id));
  const elementMap = new Map<string, any>();
  const elementsToRemove: any[] = [];

  cy.elements().forEach((el) => {
    const id = el.id();
    if (!targetIds.has(id)) elementsToRemove.push(el);
    else elementMap.set(id, el);
  });

  return { elementMap, elementsToRemove };
}

/** Guarantees every renderer batch is closed, even if a Cytoscape call fails. */
function runInRendererBatch(cy: Core, work: () => void) {
  cy.startBatch();
  try {
    work();
  } finally {
    cy.endBatch();
  }
}

function hasFinitePosition(position?: { x: number; y: number }): boolean {
  return Number.isFinite(position?.x) && Number.isFinite(position?.y);
}

function addedElementId(node: any): string | undefined {
  return typeof node.id === "function"
    ? node.id()
    : ((node as any).id ?? (node as any).data?.id);
}

function registerAddedNode(
  node: any,
  sourceNodes: Map<string, GraphNode>,
  elementMap: Map<string, any>,
): void {
  const id = addedElementId(node);
  if (!id) return;

  elementMap.set(id, node);
  const source = sourceNodes.get(id);
  if (!hasFinitePosition(source?.position)) {
    node.data?.("isPendingLayout", true);
  }
  if (source?.position) node.position?.(source.position);
}

/**
 * A link is marked as waiting when an end has no saved position. Only a layout
 * clears that mark, and none runs for a link alone, so one added between nodes
 * that are already on screen would stay invisible.
 */
function revealBetweenPlacedNodes(
  edge: GraphEdge,
  elementMap: Map<string, any>,
): GraphEdge {
  const { isPendingLayout, ...data } = edge.data as GraphEdge["data"] & {
    isPendingLayout?: boolean;
  };
  if (!isPendingLayout) return edge;
  const waits = [data.source, data.target].some((id) => {
    const node = elementMap.get(id!);
    return node.data("isPendingLayout") || node.hasClass("pending-layout");
  });
  return waits ? edge : { ...edge, data, classes: undefined };
}

/**
 * Pass 2 — Add elements present in the target set but absent from cy.
 * New nodes are tagged `pending-layout` and seeded with any supplied position;
 * edges are only added once both endpoints exist. Newly added elements are
 * registered in `elementMap` so the data/filter pass can reach them.
 */
function addNewElements(
  cy: Core,
  elements: (GraphNode | GraphEdge)[],
  elementMap: Map<string, any>,
): { newNodes: GraphNode[]; addedEdgeCount: number } {
  const newNodes: GraphNode[] = [];
  const newEdges: GraphEdge[] = [];
  elements.forEach((el) => {
    if (!elementMap.has(el.data.id)) {
      if (!("source" in el.data)) {
        newNodes.push(el as GraphNode);
      } else {
        newEdges.push(el as GraphEdge);
      }
    }
  });

  let addedEdgeCount = 0;
  if (newNodes.length > 0 || newEdges.length > 0) {
    if (newNodes.length > 0) {
      // ⚡ Bolt Optimization: Replace O(N^2) nested .forEach + .find with an O(N) Map lookup.
      // This avoids N array iterations when applying initial node positions.
      const newNodesMap = new Map<string, GraphNode>();
      for (let i = 0; i < newNodes.length; i++) {
        if (!newNodesMap.has(newNodes[i].data.id)) {
          newNodesMap.set(newNodes[i].data.id, newNodes[i]);
        }
      }

      const addedNodes = cy.add(newNodes);
      addedNodes.addClass("pending-layout");

      addedNodes.forEach((node) =>
        registerAddedNode(node, newNodesMap, elementMap),
      );
    }
    const validEdges = newEdges.filter((edge) => {
      const sourceId = edge.data.source!;
      const targetId = edge.data.target!;
      const src = elementMap.get(sourceId);
      const tgt = elementMap.get(targetId);
      return (
        Boolean(src && tgt) &&
        (typeof src.isNode === "function" ? src.isNode() : true) &&
        (typeof tgt.isNode === "function" ? tgt.isNode() : true)
      );
    });
    if (validEdges.length > 0) {
      cy.add(
        validEdges.map((edge) => revealBetweenPlacedNodes(edge, elementMap)),
      ).forEach((e) => {
        const id =
          typeof e.id === "function"
            ? e.id()
            : ((e as any).id ?? (e as any).data?.id);
        if (id) {
          elementMap.set(id, e);
        }
      });
      addedEdgeCount = validEdges.length;
    }
  }

  return { newNodes, addedEdgeCount };
}

/**
 * Incremental data patch for a single element. Diffs `el.data` against the live
 * cy node data and only writes the keys that actually changed (with bespoke
 * equality for temporal metadata, arrays, coordinates and metadata objects),
 * then strips keys that no longer exist.
 */
/**
 * Data keys written after the transform by other graph components. A sync
 * must neither strip them nor overwrite them: doing so on an unchanged graph
 * emitted ~1,500 `data` events per re-sync (each dirtying a node's style and
 * waking every data listener) only for the owner to put the value back.
 */
const RUNTIME_OWNED_KEYS = new Set([
  // ImageManager
  "resolvedImage",
  "isSilhouette",
  "appliedSilhouetteKey",
]);

function patchElementData(
  node: any,
  el: GraphNode | GraphEdge,
  isTemporalMetadataEqual: (a: any, b: any) => boolean,
  renderedWeightsManaged: boolean,
) {
  const currentData = node.data();
  const newData = el.data as Record<string, any>;
  const patch: Record<string, any> = {};
  let hasChanges = false;

  for (const k in newData) {
    if (k === "id" || !Object.hasOwn(newData, k)) continue;

    // Bugfix: Do not re-apply isPendingLayout to existing nodes.
    // This prevents nodes that were already placed by LayoutManager from
    // becoming invisible just because Svelte hasn't saved their coordinates yet.
    if (k === "isPendingLayout") continue;
    // Rendered weights are recomputed after this pass; the transform's
    // total-connection weight would only be written and then reverted.
    if (k === "weight" && renderedWeightsManaged) continue;

    const newVal = newData[k];
    const curVal = currentData[k];
    let isMatch = newVal === curVal;

    if (!isMatch) {
      if (
        el.group === "nodes" &&
        (k === "date" || k === "start_date" || k === "end_date")
      )
        isMatch = isTemporalMetadataEqual(newVal, curVal);
      else if (Array.isArray(newVal))
        isMatch =
          Array.isArray(curVal) &&
          newVal.length === curVal.length &&
          newVal.every((v, i) => v === curVal[i]);
      else if (
        typeof newVal === "object" &&
        newVal !== null &&
        curVal !== null &&
        typeof curVal === "object"
      ) {
        if (k === "coordinates")
          isMatch = newVal.x === curVal.x && newVal.y === curVal.y;
        else if (k === "metadata")
          isMatch =
            !!curVal &&
            newVal.coordinates?.x === curVal.coordinates?.x &&
            newVal.coordinates?.y === curVal.coordinates?.y &&
            newVal.isRevealed === curVal.isRevealed;
      }
    }

    if (!isMatch) {
      patch[k] = newVal;
      hasChanges = true;
    }
  }

  // Remove keys that no longer exist in newData (e.g. isPendingLayout)
  for (const k in currentData) {
    if (k !== "id" && !Object.hasOwn(newData, k)) {
      // Do not strip properties managed by other components.
      if (RUNTIME_OWNED_KEYS.has(k)) continue;
      if (k === "isPendingLayout") continue;
      if (k === "weight" && renderedWeightsManaged) continue;

      node.removeData(k);
      // If the source image path is removed, clear the resolved image so ImageManager can clean up
      if (k === "image" || k === "thumbnail") {
        node.removeData("resolvedImage");
      }
    }
  }

  if (hasChanges) {
    node.data(patch);
    // If the image or thumbnail properties changed, clear the resolvedImage
    // so that ImageManager is forced to re-fetch and apply the new one.
    if ("image" in patch || "thumbnail" in patch) {
      node.removeData("resolvedImage");
    }
  }
}

interface FilterContext {
  /** Active labels, pre-lowercased once per sync. */
  labels: string[];
  labelFilterMode?: "AND" | "OR";
  activeCategories?: Set<string>;
  /** Reused scratch buffer for lowercasing node labels (avoids per-node allocation). */
  lowerScratch: string[];
}

/**
 * Apply category + label visibility classes to a single node. Edges are skipped.
 */
function applyFilterClasses(
  node: any,
  el: GraphNode | GraphEdge,
  ctx: FilterContext,
) {
  if (el.group !== "nodes") return;
  const { labels, labelFilterMode, activeCategories, lowerScratch } = ctx;

  // Category Filter
  if (activeCategories && activeCategories.size > 0) {
    if (activeCategories.has(el.data.type as string)) {
      node.removeClass("category-filtered-out");
    } else {
      node.addClass("category-filtered-out");
    }
  } else {
    node.removeClass("category-filtered-out");
  }

  // Label Filter
  if (labels.length > 0 && el.data.labels) {
    const nodeLabels = el.data.labels as string[];
    lowerScratch.length = nodeLabels.length;
    for (let j = 0; j < nodeLabels.length; j++) {
      lowerScratch[j] = nodeLabels[j].toLowerCase();
    }

    let hasMatch = false;
    if (labelFilterMode === "AND") {
      hasMatch = true;
      for (let i = 0; i < labels.length; i++) {
        if (!lowerScratch.includes(labels[i])) {
          hasMatch = false;
          break;
        }
      }
    } else {
      for (let i = 0; i < labels.length; i++) {
        if (lowerScratch.includes(labels[i])) {
          hasMatch = true;
          break;
        }
      }
    }

    if (hasMatch) {
      node.removeClass("filtered-out");
    } else {
      node.addClass("filtered-out");
    }
  } else if (labels.length > 0) {
    node.addClass("filtered-out");
  } else {
    node.removeClass("filtered-out");
  }
}

/**
 * Pass 3 — Incremental data sync + filtering.
 * Patches changed data and (re)applies visibility classes per element, then
 * recomputes rendered edge weights from the now-filtered graph. The caller
 * owns the outer Cytoscape batch.
 */
function syncDataAndFilters(
  elements: (GraphNode | GraphEdge)[],
  elementMap: Map<string, any>,
  options: SyncOptions,
) {
  const {
    isTemporalMetadataEqual,
    activeLabels,
    labelFilterMode,
    activeCategories,
  } = options;

  const ctx: FilterContext = {
    labels: activeLabels
      ? Array.from(activeLabels).map((l) => l.toLowerCase())
      : [],
    labelFilterMode,
    activeCategories,
    lowerScratch: [],
  };

  elements.forEach((el) => {
    const node = elementMap.get(el.data.id);
    if (!node) return;

    patchElementData(
      node,
      el,
      isTemporalMetadataEqual,
      !options.skipRenderedWeightSync,
    );
    applyFilterClasses(node, el, ctx);
  });

  if (!options.skipRenderedWeightSync) {
    syncRenderedWeights(elementMap, elements);
  }
}

/**
 * Focus-set transitions retain data and filters for their shared membership.
 * Apply visibility classes only to newly added nodes; weight reconciliation is
 * deliberately global because retained nodes can gain or lose visible edges.
 */
function syncFocusMembershipDelta(
  elements: (GraphNode | GraphEdge)[],
  elementMap: Map<string, any>,
  addedNodeIds: Set<string>,
  options: SyncOptions,
) {
  const ctx: FilterContext = {
    labels: options.activeLabels
      ? Array.from(options.activeLabels).map((label) => label.toLowerCase())
      : [],
    labelFilterMode: options.labelFilterMode,
    activeCategories: options.activeCategories,
    lowerScratch: [],
  };

  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    if (element.group !== "nodes" || !addedNodeIds.has(element.data.id))
      continue;
    const node = elementMap.get(element.data.id);
    if (node) applyFilterClasses(node, element, ctx);
  }

  if (!options.skipRenderedWeightSync) {
    syncRenderedWeights(elementMap, elements);
  }
}

export function resolveLayoutTrigger(
  isFirstElements: boolean,
  hasDeletions: boolean,
  hasNewNodes: boolean,
  isVaultLoading: boolean,
  initialLoaded: boolean,
  elementsToRemove: { isNode: () => boolean }[],
): LayoutRequest | null {
  if (!hasNewNodes && !hasDeletions && !isFirstElements) return null;
  if (isFirstElements) return null; // handled by onFirstElements + cy.fit
  if (isVaultLoading) return null;
  const hasRemovedNodes = elementsToRemove.some((el) => el.isNode());
  return {
    reason: "Elements Update",
    isForced: hasDeletions,
    hasNewNodes,
    hasRemovedNodes,
  };
}

function countRenderedElements(elements: (GraphNode | GraphEdge)[]) {
  let renderedNodeCount = 0;
  let renderedEdgeCount = 0;
  for (let i = 0; i < elements.length; i++) {
    if (elements[i].group === "nodes") renderedNodeCount++;
    else if (elements[i].group === "edges") renderedEdgeCount++;
  }
  return { renderedNodeCount, renderedEdgeCount };
}

export function syncGraphElements(cy: Core, options: SyncOptions) {
  const { elements, vaultStatus, initialLoaded } = options;
  const isVaultLoading = vaultStatus === "loading";
  const recorder = options.performanceRecorder ?? performanceRecorder;
  const reconcileSpan = recorder.start("graph_sync_reconcile");

  try {
    // Reconcile the target once, then perform every renderer mutation in one
    // batch so Cytoscape does not redraw between remove/add/filter phases.
    const { elementMap, elementsToRemove } = reconcileElements(cy, elements);
    let newNodes: GraphNode[] = [];
    let addedEdgeCount = 0;
    runInRendererBatch(cy, () => {
      const removeSpan = recorder.start("graph_sync_remove");
      if (elementsToRemove.length > 0) {
        cy.remove(cy.collection(elementsToRemove));
      }
      removeSpan.complete(() => ({
        removedNodeCount: elementsToRemove.filter((element) => element.isNode())
          .length,
        removedEdgeCount: elementsToRemove.filter(
          (element) => !element.isNode(),
        ).length,
      }));

      const addSpan = recorder.start("graph_sync_add");
      ({ newNodes, addedEdgeCount } = addNewElements(cy, elements, elementMap));
      addSpan.complete(() => ({
        addedNodeCount: newNodes.length,
        addedEdgeCount,
      }));

      const patchSpan = recorder.start("graph_sync_patch_filter");
      if (options.focusMembershipOnly) {
        syncFocusMembershipDelta(
          elements,
          elementMap,
          new Set(newNodes.map((node) => node.data.id)),
          options,
        );
      } else {
        syncDataAndFilters(elements, elementMap, options);
      }
      patchSpan.complete(() => countRenderedElements(elements));
    });

    const isFirstElements = !initialLoaded && elements.length > 0;
    const hasDeletions = elementsToRemove.length > 0;
    const hasNewNodes = newNodes.length > 0;

    if (hasNewNodes || hasDeletions || isFirstElements) {
      if (isFirstElements) {
        options.onFirstElements?.();
        applyFit(cy as any, 40);
      } else {
        const req = resolveLayoutTrigger(
          isFirstElements,
          hasDeletions,
          hasNewNodes,
          isVaultLoading,
          initialLoaded,
          elementsToRemove,
        );
        if (req) options.onLayoutUpdate?.(req);
      }
    }
    reconcileSpan.complete(() => countRenderedElements(elements));
  } catch (err) {
    reconcileSpan.fail("unexpected");
    console.error("[GraphSync] Error syncing elements", err);
  }
}
