import { Color, LinearSRGBColorSpace } from "three";
import type { Focus, LabGraph, LabNode } from "graph-lab-engine";
import { EdgeCurves } from "./edge-curves";
import type { GraphLook, LineStyle, NodeLook } from "./look";

const LINE_STYLES: LineStyle[] = ["solid", "dashed", "dotted", "double"];

type Rgb = [number, number, number];

/** Keeps the theme's own values: the shaders write straight to the screen. */
export const toRgb = (css: string): Rgb => {
  const { r, g, b } = new Color().setStyle(css, LinearSRGBColorSpace);
  return [r, g, b];
};

interface PackedLook {
  look: NodeLook;
  /** Fill, border, glow, measures without the radius, and kinds. */
  fill: number[];
  border: number[];
  glow: number[];
}

/** Indexes from least to most prominent, so highlights are drawn on top. */
function drawingOrder(emphasis: Uint8Array): Uint32Array {
  return Uint32Array.from(emphasis.keys()).sort(
    (a, b) => emphasis[a] - emphasis[b] || a - b,
  );
}

/**
 * Everything the node shader needs besides positions, in drawing order. Most
 * nodes share one of a few looks, so each of those is worked out only once.
 */
export class NodeBuffers {
  readonly node: Uint32Array;
  readonly fill: Float32Array;
  readonly border: Float32Array;
  readonly glow: Float32Array;
  readonly measures: Float32Array;
  readonly kinds: Float32Array;
  /** By node index, unlike the buffers. */
  readonly looks: NodeLook[] = [];
  private readonly packed = new Map<string, PackedLook>();

  constructor(
    private readonly graph: LabGraph,
    private readonly look: GraphLook,
  ) {
    const count = graph.nodes.length;
    this.node = new Uint32Array(count);
    this.fill = new Float32Array(count * 4);
    this.border = new Float32Array(count * 4);
    this.glow = new Float32Array(count * 4);
    this.measures = new Float32Array(count * 4);
    this.kinds = new Float32Array(count * 3);
  }

  /** Layers from `ownArt` up hold a node's own picture. */
  update(focus: Focus, layers: Float32Array, ownArt: number): void {
    drawingOrder(focus.nodes).forEach((i, slot) => {
      const { look, fill, border, glow } = this.packedLook(
        this.graph.nodes[i],
        focus.nodes[i],
        layers[i] >= ownArt,
      );
      this.looks[i] = look;
      this.node[slot] = i;
      this.fill.set(fill, slot * 4);
      this.border.set(border, slot * 4);
      this.glow.set(glow, slot * 4);
      this.measures.set(
        [this.graph.radius[i], look.borderWidth, look.glowReach, look.opacity],
        slot * 4,
      );
      this.kinds.set(
        [
          LINE_STYLES.indexOf(look.borderStyle),
          look.glowShape === "square" ? 1 : 0,
          layers[i],
        ],
        slot * 3,
      );
    });
  }

  private packedLook(
    node: LabNode,
    emphasis: number,
    hasPicture: boolean,
  ): PackedLook {
    const { type, status, isImportant, isRevealed, isChatEnabled } = node;
    const key = JSON.stringify([
      type,
      status,
      !!isImportant,
      !!isRevealed,
      !!isChatEnabled,
      emphasis,
      hasPicture,
    ]);
    let packed = this.packed.get(key);
    if (!packed) {
      const look = this.look.node(node, emphasis, hasPicture);
      packed = {
        look,
        fill: [...toRgb(look.fill), look.fillOpacity],
        border: [...toRgb(look.border), look.borderOpacity],
        glow: [...toRgb(look.glow), look.glowOpacity],
      };
      this.packed.set(key, packed);
    }
    return packed;
  }
}

/** The same for connections; their arrows share these buffers. */
export class EdgeBuffers {
  readonly curve: Float32Array;
  readonly finish: Float32Array;
  readonly paint: Float32Array;
  private order: Uint32Array = new Uint32Array();
  private readonly curves: EdgeCurves;
  private readonly paints = new Map<string, number[]>();

  constructor(
    private readonly graph: LabGraph,
    private readonly look: GraphLook,
  ) {
    const count = graph.links.length;
    this.curves = new EdgeCurves(graph, look.shield);
    this.curve = new Float32Array(count * 4);
    this.finish = new Float32Array(count * 2);
    this.paint = new Float32Array(count * 4);
  }

  update(focus: Focus): void {
    const { links } = this.graph;
    this.order = drawingOrder(focus.edges);
    this.order.forEach((e, slot) => {
      this.paint.set(this.paintFor(links[e].type, focus.edges[e]), slot * 4);
    });
  }

  /** Needed after `update` too, as that can change the drawing order. */
  place(xy: Float32Array, reach: Float32Array): void {
    this.curves.update(xy, reach);
    const { curve, finish, order } = this;
    const { values } = this.curves;
    for (let slot = 0; slot < order.length; slot++) {
      const from = order[slot] * 6;
      for (let k = 0; k < 4; k++) curve[slot * 4 + k] = values[from + k];
      finish[slot * 2] = values[from + 4];
      finish[slot * 2 + 1] = values[from + 5];
    }
  }

  private paintFor(type: string, emphasis: number): number[] {
    const key = `${emphasis} ${type}`;
    let paint = this.paints.get(key);
    if (!paint) {
      const { colour, opacity } = this.look.edge(type, emphasis);
      paint = [...toRgb(colour), opacity];
      this.paints.set(key, paint);
    }
    return paint;
  }
}
