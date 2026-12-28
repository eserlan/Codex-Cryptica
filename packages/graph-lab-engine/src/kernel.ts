import type { LabGraph } from "./lab-graph";

/** Positions are padded to whole rows so they can be uploaded as a texture. */
export const TEXTURE_WIDTH = 256;
/** Passed as `pinned` when no node is being dragged. */
export const NO_PIN = 0xffffffff;

export const STACK_SIZE = 128;

export interface LayoutKernel {
  /** x, y pairs. The kernel writes here and the renderer reads from here. */
  readonly xy: Float32Array;
  /** Moves the graph one step. The pinned node keeps the position it has. */
  tick(alpha: number, pinned: number): void;
}

export interface KernelSizes {
  xy: number;
  velocity: number;
  /** Quadtree cells. Nodes that no longer fit still count in larger cells. */
  cells: number;
}

export function kernelSizes(graph: LabGraph): KernelSizes {
  const count = graph.nodes.length;
  const rows = Math.max(1, Math.ceil(count / TEXTURE_WIDTH));
  return {
    xy: rows * TEXTURE_WIDTH * 2,
    velocity: count * 2,
    cells: count * 4 + 64,
  };
}
