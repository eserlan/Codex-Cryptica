import type { LabGraph } from "graph-lab-engine";
import { SHIELD } from "./look";

/** Distance from a shield's middle to its border, for a shield of size 1. */
function shieldBorder(dx: number, dy: number): number {
  let nearest = Infinity;
  for (let i = 0; i < SHIELD.length; i += 2) {
    const next = (i + 2) % SHIELD.length;
    // Points away from the shield, square to this side.
    const outX = SHIELD[next + 1] - SHIELD[i + 1];
    const outY = SHIELD[i] - SHIELD[next];
    const facing = outX * dx + outY * dy;
    if (facing <= 0) continue;
    const distance = (outX * SHIELD[i] + outY * SHIELD[i + 1]) / facing;
    nearest = Math.min(nearest, distance);
  }
  return nearest;
}

/**
 * Where every connection runs: its start, bending point and end, as six
 * numbers each. They run from border to border, so this has to be worked out
 * again whenever nodes move or change size.
 */
export class EdgeCurves {
  readonly values: Float32Array;

  constructor(
    private readonly graph: LabGraph,
    private readonly shield: boolean,
  ) {
    this.values = new Float32Array(graph.links.length * 6);
  }

  /** `reach` is each node's radius with its border included. */
  update(xy: Float32Array, reach: Float32Array): void {
    const { edges, bends } = this.graph;
    for (let e = 0; e < bends.length; e++) {
      const from = edges[e * 2];
      const to = edges[e * 2 + 1];
      const at = e * 6;
      const alongX = xy[to * 2] - xy[from * 2];
      const alongY = xy[to * 2 + 1] - xy[from * 2 + 1];
      this.leave(at, xy, from, reach, alongX, alongY);
      this.leave(at + 4, xy, to, reach, -alongX, -alongY);

      const bend = bends[e] / Math.max(Math.hypot(alongX, alongY), 0.001);
      const { values } = this;
      const x = (values[at] + values[at + 4]) / 2 - alongY * bend;
      const y = (values[at + 1] + values[at + 5]) / 2 + alongX * bend;
      values[at + 2] = x;
      values[at + 3] = y;
      if (!bend) continue;
      // A bent line leaves each node towards the bending point instead.
      this.leave(at, xy, from, reach, x - xy[from * 2], y - xy[from * 2 + 1]);
      this.leave(at + 4, xy, to, reach, x - xy[to * 2], y - xy[to * 2 + 1]);
    }
  }

  /** Stores where a line in some direction crosses a node's border. */
  private leave(
    at: number,
    xy: Float32Array,
    node: number,
    reach: Float32Array,
    x: number,
    y: number,
  ): void {
    const length = Math.max(Math.hypot(x, y), 0.001);
    const dx = x / length;
    const dy = y / length;
    const border = this.shield && (dx || dy) ? shieldBorder(dx, dy) : 1;
    this.values[at] = xy[node * 2] + dx * reach[node] * border;
    this.values[at + 1] = xy[node * 2 + 1] + dy * reach[node] * border;
  }
}
