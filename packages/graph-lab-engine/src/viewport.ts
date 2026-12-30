import type { LabGraph } from "./lab-graph";

/** The world point in the middle of the view, and screen pixels per unit. */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 4;

const clampZoom = (zoom: number) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

export function toWorld(camera: Camera, size: Size, at: Point): Point {
  return {
    x: camera.x + (at.x - size.width / 2) / camera.zoom,
    y: camera.y + (at.y - size.height / 2) / camera.zoom,
  };
}

export function toScreen(camera: Camera, size: Size, at: Point): Point {
  return {
    x: (at.x - camera.x) * camera.zoom + size.width / 2,
    y: (at.y - camera.y) * camera.zoom + size.height / 2,
  };
}

/** Zooms while keeping the world point under `at` where it is. */
export function zoomAt(
  camera: Camera,
  size: Size,
  at: Point,
  factor: number,
): Camera {
  const zoom = clampZoom(camera.zoom * factor);
  const fixed = toWorld(camera, size, at);
  return {
    x: fixed.x - (at.x - size.width / 2) / zoom,
    y: fixed.y - (at.y - size.height / 2) / zoom,
    zoom,
  };
}

/** Pixels kept free around the graph for the names of its outer nodes. */
const LABEL_ROOM = { width: 130, height: 80 };

/** A camera that shows every node, or the origin when there are none. */
export function fitCamera(
  graph: LabGraph,
  xy: Float32Array,
  size: Size,
): Camera {
  if (graph.nodes.length === 0) return { x: 0, y: 0, zoom: 1 };
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  graph.radius.forEach((r, i) => {
    left = Math.min(left, xy[i * 2] - r);
    right = Math.max(right, xy[i * 2] + r);
    top = Math.min(top, xy[i * 2 + 1] - r);
    bottom = Math.max(bottom, xy[i * 2 + 1] + r);
  });
  const zoom = Math.min(
    Math.max(1, size.width - LABEL_ROOM.width) / (right - left),
    Math.max(1, size.height - LABEL_ROOM.height) / (bottom - top),
  );
  return {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    zoom: Math.min(1, clampZoom(zoom)),
  };
}

/** The topmost node within `slack` units of a world point, or -1. */
export function pickNode(
  graph: LabGraph,
  xy: Float32Array,
  at: Point,
  slack = 0,
): number {
  for (let i = graph.nodes.length - 1; i >= 0; i--) {
    const dx = xy[i * 2] - at.x;
    const dy = xy[i * 2 + 1] - at.y;
    const reach = graph.radius[i] + slack;
    if (dx * dx + dy * dy <= reach * reach) return i;
  }
  return -1;
}

/** Squared distance from a point to the line between two others. */
function distanceToLine(at: Point, from: Point, to: Point): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const along =
    ((at.x - from.x) * dx + (at.y - from.y) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.min(1, Math.max(0, along));
  return (from.x + dx * t - at.x) ** 2 + (from.y + dy * t - at.y) ** 2;
}

/** A point along a link: 0 is its source, 1 its target. */
export function pointOnEdge(
  graph: LabGraph,
  xy: Float32Array,
  edge: number,
  t: number,
): Point {
  const a = graph.edges[edge * 2] * 2;
  const b = graph.edges[edge * 2 + 1] * 2;
  const dx = xy[b] - xy[a];
  const dy = xy[b + 1] - xy[a + 1];
  // A quadratic curve, whose control point is `bend` to the side.
  const aside =
    (2 * t * (1 - t) * graph.bends[edge]) / Math.max(1e-6, Math.hypot(dx, dy));
  return {
    x: xy[a] + dx * t - dy * aside,
    y: xy[a + 1] + dy * t + dx * aside,
  };
}

const CURVE_STEPS = 8;

/** The nearest edge within `slack` units of a world point, or -1. */
export function pickEdge(
  graph: LabGraph,
  xy: Float32Array,
  at: Point,
  slack: number,
): number {
  let best = -1;
  let nearest = slack * slack;
  for (let e = 0; e < graph.links.length; e++) {
    const steps = graph.bends[e] === 0 ? 1 : CURVE_STEPS;
    let from = pointOnEdge(graph, xy, e, 0);
    for (let step = 1; step <= steps; step++) {
      const to = pointOnEdge(graph, xy, e, step / steps);
      const distance = distanceToLine(at, from, to);
      if (distance <= nearest) {
        nearest = distance;
        best = e;
      }
      from = to;
    }
  }
  return best;
}

export interface LabelBox {
  /** Middle of the top edge, in world units. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Labels at this rank or above are always kept. */
export const ALWAYS_LABELLED = 2;
const LABEL_GAP = 2;

/**
 * The labels to draw: those on screen, highest rank first and then most
 * connected, leaving out any that would cover one already chosen. `boxOf`
 * returns null for a node that has no label.
 */
export function pickLabels(
  graph: LabGraph,
  camera: Camera,
  size: Size,
  rankOf: (node: number) => number,
  boxOf: (node: number) => LabelBox | null,
): number[] {
  const halfWidth = size.width / 2 / camera.zoom;
  const halfHeight = size.height / 2 / camera.zoom;
  const visible: { node: number; rank: number; box: LabelBox }[] = [];
  for (const node of graph.byDegree) {
    const box = boxOf(node);
    if (
      box &&
      Math.abs(box.x - camera.x) < halfWidth + box.width / 2 &&
      Math.abs(box.y + box.height / 2 - camera.y) < halfHeight + box.height / 2
    )
      visible.push({ node, rank: rankOf(node), box });
  }
  visible.sort((a, b) => b.rank - a.rank);
  const gap = LABEL_GAP / camera.zoom;
  const kept: typeof visible = [];
  for (const label of visible) {
    const { box } = label;
    const covers = kept.some(
      ({ box: other }) =>
        Math.abs(box.x - other.x) < (box.width + other.width) / 2 + gap &&
        box.y < other.y + other.height + gap &&
        other.y < box.y + box.height + gap,
    );
    if (label.rank >= ALWAYS_LABELLED || !covers) kept.push(label);
  }
  return kept.map(({ node }) => node);
}
