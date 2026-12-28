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
    const a = graph.edges[e * 2] * 2;
    const b = graph.edges[e * 2 + 1] * 2;
    const dx = xy[b] - xy[a];
    const dy = xy[b + 1] - xy[a + 1];
    const along =
      ((at.x - xy[a]) * dx + (at.y - xy[a + 1]) * dy) /
      (dx * dx + dy * dy || 1);
    const t = Math.min(1, Math.max(0, along));
    const ox = xy[a] + dx * t - at.x;
    const oy = xy[a + 1] + dy * t - at.y;
    const distance = ox * ox + oy * oy;
    if (distance <= nearest) {
      nearest = distance;
      best = e;
    }
  }
  return best;
}

const LABEL_CELL = { width: 110, height: 26 };
/** Labels show once the node is at least this many pixels in radius. */
const LABEL_MIN_RADIUS = 9;

/**
 * The nodes to label: those on screen and large enough, most connected first,
 * at most one per patch of screen so that labels do not pile up.
 */
export function pickLabels(
  graph: LabGraph,
  xy: Float32Array,
  camera: Camera,
  size: Size,
  max: number,
): number[] {
  const picked: number[] = [];
  const taken = new Set<number>();
  const minRadius = LABEL_MIN_RADIUS / camera.zoom;
  for (const i of graph.byDegree) {
    if (picked.length === max) break;
    // Nodes only get smaller from here on.
    if (graph.radius[i] < minRadius) break;
    const at = toScreen(camera, size, { x: xy[i * 2], y: xy[i * 2 + 1] });
    if (at.x < 0 || at.y < 0 || at.x > size.width || at.y > size.height)
      continue;
    const labelY = at.y + graph.radius[i] * camera.zoom;
    const cell =
      Math.floor(at.x / LABEL_CELL.width) +
      Math.floor(labelY / LABEL_CELL.height) * 1000;
    if (taken.has(cell)) continue;
    taken.add(cell);
    picked.push(i);
  }
  return picked;
}
