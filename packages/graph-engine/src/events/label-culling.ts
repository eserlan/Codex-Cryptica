import type { Core, NodeSingular } from "cytoscape";
import { LOW_DETAIL_ZOOM } from "./zoom-detail";

export const LABEL_CULLED_CLASS = "label-culled";
export const DEFAULT_CULL_DEBOUNCE_MS = 80;
const VIEWPORT_PADDING_PX = 220;
const COLLISION_PADDING_PX = 2;

export interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface LabelCullingOptions {
  /** Optional predicate to skip culling and clear classes when labels are off. */
  isLabelsEnabled?: () => boolean;
  /** Extra padding in rendered pixels around each label box when testing overlap. */
  padding?: number;
}

export interface LabelCullingResult {
  kept: number;
  culled: number;
  skipped: boolean;
}

interface Candidate {
  node: NodeSingular;
  id: string;
  tier: number;
  degree: number;
  box: LabelBox;
}

function boxesOverlap(a: LabelBox, b: LabelBox, padding: number): boolean {
  return (
    a.x1 - padding < b.x2 &&
    a.x2 + padding > b.x1 &&
    a.y1 - padding < b.y2 &&
    a.y2 + padding > b.y1
  );
}

function boxInViewport(box: LabelBox, width: number, height: number): boolean {
  return (
    box.x2 > box.x1 &&
    box.y2 > box.y1 &&
    box.x1 < width &&
    box.x2 > 0 &&
    box.y1 < height &&
    box.y2 > 0
  );
}

/**
 * Priority tiers for keeping a node label visible:
 * 4: :selected
 * 3: .neighborhood (1-hop focus)
 * 2: .hovered
 * 1: isImportant
 * 0: regular node
 */
export function getNodeLabelPriorityTier(node: NodeSingular): number {
  if (typeof node.selected === "function" && node.selected()) return 4;
  if (typeof node.hasClass === "function") {
    if (node.hasClass("neighborhood")) return 3;
    if (node.hasClass("hovered")) return 2;
  }
  if (typeof node.data === "function" && Boolean(node.data("isImportant"))) {
    return 1;
  }
  return 0;
}

function compareCandidates(a: Candidate, b: Candidate): number {
  if (a.tier !== b.tier) return b.tier - a.tier;
  if (a.degree !== b.degree) return b.degree - a.degree;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function estimateFallbackLabelBox(
  node: NodeSingular,
  zoom: number,
): LabelBox | null {
  if (typeof node.renderedPosition !== "function") return null;
  const label = String(node.data?.("label") ?? "");
  if (!label) return null;
  const pos = node.renderedPosition();
  const baseFont =
    typeof node.numericStyle === "function"
      ? node.numericStyle("font-size")
      : 10;
  const fontSize = baseFont * zoom;
  const width = Math.max(fontSize, label.length * fontSize * 0.6);
  const height = fontSize * 1.2;
  return {
    x1: pos.x - width / 2,
    y1: pos.y + 8,
    x2: pos.x + width / 2,
    y2: pos.y + 8 + height,
  };
}

function getRenderedLabelBox(
  node: NodeSingular,
  zoom: number,
): LabelBox | null {
  if (typeof node.renderedBoundingBox === "function") {
    const box = node.renderedBoundingBox({
      includeNodes: false,
      includeLabels: true,
      includeOverlays: false,
    });
    if (box && box.x2 > box.x1 && box.y2 > box.y1) {
      return { x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2 };
    }
  }
  return estimateFallbackLabelBox(node, zoom);
}

function unmarkCulled(node: NodeSingular): void {
  if (node.hasClass?.(LABEL_CULLED_CLASS)) {
    node.removeClass(LABEL_CULLED_CLASS);
  }
}

function isNodeEligibleForLabel(
  node: NodeSingular,
  width: number,
  height: number,
): boolean {
  if (typeof node.visible === "function" && !node.visible()) return false;
  if (
    typeof node.effectiveOpacity === "function" &&
    node.effectiveOpacity() <= 0
  ) {
    return false;
  }
  if (node.hasClass?.("dimmed")) return false;
  if (typeof node.renderedPosition === "function") {
    const pos = node.renderedPosition();
    const inBounds =
      pos.x >= -VIEWPORT_PADDING_PX &&
      pos.x <= width + VIEWPORT_PADDING_PX &&
      pos.y >= -VIEWPORT_PADDING_PX &&
      pos.y <= height + VIEWPORT_PADDING_PX;
    if (!inBounds) return false;
  }
  return true;
}

function isLabelPaintedAtZoom(node: NodeSingular, zoom: number): boolean {
  const styleLabel =
    typeof node.style === "function"
      ? node.style("label")
      : node.data?.("label");
  if (!styleLabel) return false;
  if (typeof node.numericStyle !== "function") return true;
  if (node.numericStyle("text-opacity") <= 0) return false;
  return (
    node.numericStyle("font-size") * zoom >=
    node.numericStyle("min-zoomed-font-size")
  );
}

function collectViewportCandidates(
  allNodes: ReturnType<Core["nodes"]>,
  zoom: number,
  width: number,
  height: number,
): Candidate[] {
  const candidates: Candidate[] = [];
  allNodes.forEach((node: NodeSingular) => {
    unmarkCulled(node);
    if (!isNodeEligibleForLabel(node, width, height)) return;
    if (!isLabelPaintedAtZoom(node, zoom)) return;
    const box = getRenderedLabelBox(node, zoom);
    if (!box || !boxInViewport(box, width, height)) return;
    candidates.push({
      node,
      id: node.id(),
      tier: getNodeLabelPriorityTier(node),
      degree: typeof node.degree === "function" ? node.degree(false) : 0,
      box,
    });
  });
  return candidates;
}

function applyGreedyCulling(
  candidates: Candidate[],
  padding: number,
): { kept: number; culled: number } {
  candidates.sort(compareCandidates);
  const keptBoxes: LabelBox[] = [];
  let kept = 0;
  let culled = 0;

  for (const candidate of candidates) {
    // Selected, 1-hop neighborhood, and hovered nodes are never culled
    const collides =
      candidate.tier < 2 &&
      keptBoxes.some((keptBox) =>
        boxesOverlap(candidate.box, keptBox, padding),
      );

    if (collides) {
      candidate.node.addClass(LABEL_CULLED_CLASS);
      culled += 1;
    } else {
      keptBoxes.push(candidate.box);
      kept += 1;
    }
  }
  return { kept, culled };
}

function isLowOrMediumLod(
  allNodes: ReturnType<Core["nodes"]>,
  zoom: number,
): boolean {
  if (zoom < LOW_DETAIL_ZOOM) return true;
  const firstNode = allNodes.first();
  if (firstNode.length === 0 || typeof firstNode.hasClass !== "function") {
    return false;
  }
  return firstNode.hasClass("lod-low") || firstNode.hasClass("lod-medium");
}

/** Removes `.label-culled` from every node in the graph. */
export function clearCulledNodeLabels(cy: Core): void {
  if (
    !cy ||
    (typeof cy.destroyed === "function" && cy.destroyed()) ||
    typeof cy.nodes !== "function"
  ) {
    return;
  }
  const culled = cy.nodes(`.${LABEL_CULLED_CLASS}`);
  if (culled.length === 0) return;
  if (typeof cy.batch === "function") {
    cy.batch(() => {
      culled.removeClass(LABEL_CULLED_CLASS);
    });
  } else {
    culled.removeClass(LABEL_CULLED_CLASS);
  }
}

/**
 * Viewport-aware, deterministic greedy node-label collision culling.
 *
 * Keeps higher-priority labels (`:selected` > `.neighborhood` > `.hovered` >
 * `isImportant` > higher degree > deterministic ID) and adds `.label-culled`
 * to lower-priority labels whose rendered boxes overlap an already-kept label.
 */
export function cullOverlappingNodeLabels(
  cy: Core,
  options: LabelCullingOptions = {},
): LabelCullingResult {
  if (
    !cy ||
    cy.destroyed?.() ||
    typeof cy.nodes !== "function" ||
    typeof cy.zoom !== "function"
  ) {
    return { kept: 0, culled: 0, skipped: true };
  }

  if (options.isLabelsEnabled && !options.isLabelsEnabled()) {
    clearCulledNodeLabels(cy);
    return { kept: 0, culled: 0, skipped: true };
  }

  const zoom = cy.zoom();
  const allNodes = cy.nodes();
  if (allNodes.length === 0 || isLowOrMediumLod(allNodes, zoom)) {
    clearCulledNodeLabels(cy);
    return { kept: 0, culled: 0, skipped: true };
  }

  const width = typeof cy.width === "function" ? cy.width() : 0;
  const height = typeof cy.height === "function" ? cy.height() : 0;
  if (width <= 0 || height <= 0) {
    return { kept: 0, culled: 0, skipped: true };
  }

  const padding = options.padding ?? COLLISION_PADDING_PX;
  let counts = { kept: 0, culled: 0 };

  const run = () => {
    const candidates = collectViewportCandidates(allNodes, zoom, width, height);
    counts = applyGreedyCulling(candidates, padding);
  };

  if (typeof cy.batch === "function") {
    cy.batch(run);
  } else {
    run();
  }

  return { ...counts, skipped: false };
}

export interface SetupLabelCullingOptions extends LabelCullingOptions {
  debounceMs?: number;
}

/**
 * Attaches debounced viewport/layout/selection listeners to keep node labels
 * collision-free without impacting pan/zoom FPS. Returns a cleanup function.
 */
export function setupLabelCollisionCulling(
  cy: Core,
  options: SetupLabelCullingOptions = {},
): () => void {
  const debounceMs = options.debounceMs ?? DEFAULT_CULL_DEBOUNCE_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const scheduleCull = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      cullOverlappingNodeLabels(cy, options);
    }, debounceMs);
  };

  const runImmediate = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    cullOverlappingNodeLabels(cy, options);
  };

  const onViewport = () => scheduleCull();
  const onLayoutStop = () => runImmediate();
  const onSelectChange = (evt: any) => {
    if (evt?.target?.removeClass) {
      evt.target.removeClass(LABEL_CULLED_CLASS);
    }
    scheduleCull();
  };

  cy.on("pan zoom", onViewport);
  cy.on("layoutstop", onLayoutStop);
  cy.on("select unselect", "node", onSelectChange);

  return () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    cy.off("pan zoom", onViewport);
    cy.off("layoutstop", onLayoutStop);
    cy.off("select unselect", "node", onSelectChange);
    clearCulledNodeLabels(cy);
  };
}
