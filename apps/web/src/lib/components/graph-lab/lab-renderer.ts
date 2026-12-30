import type { Camera, Focus, LabGraph, Size } from "graph-lab-engine";

export interface NodeArt {
  url: string;
  /** Silhouettes sit inside the node on its own colour; pictures fill it. */
  silhouette: boolean;
  /** The part of a picture to keep in view when it is cropped. */
  focus?: string;
}

/**
 * Draws a graph into its own elements inside a host. Positions are read from
 * `xy` on every draw, so the layout never hands anything over.
 */
export interface LabRenderer {
  /** `moved` says whether positions changed since the last draw. */
  draw(camera: Camera, moved: boolean): void;
  resize(size: Size): void;
  setFocus(focus: Focus): void;
  /** Shows a picture on one node. */
  setArt(node: number, art: NodeArt): void;
  destroy(): void;
}

export interface RendererOptions {
  host: HTMLElement;
  graph: LabGraph;
  xy: Float32Array;
  size: Size;
}
