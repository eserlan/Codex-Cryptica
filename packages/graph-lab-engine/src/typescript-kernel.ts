import { STACK_SIZE, kernelSizes, type LayoutKernel } from "./kernel";
import type { LabGraph } from "./lab-graph";

// The same algorithm as `blood/main.blood`: a Barnes-Hut force layout. Both do
// their arithmetic in the same order, so they must produce identical positions.

const LEAF = 0x80000000;
const MAX_DEPTH = 24;
const REPULSION = 9000;
const SOFTENING = 400;
const THETA2 = 0.81;
const LINK_LENGTH = 170;
const GRAVITY = 0.012;
const DAMPING = 0.6;
const MAX_STEP = 120;

const limit = (v: number) =>
  v > MAX_STEP ? MAX_STEP : v < -MAX_STEP ? -MAX_STEP : v;

const quad = (x: number, y: number, cx: number, cy: number) =>
  (x >= cx ? 1 : 0) + (y >= cy ? 2 : 0);

export class TypeScriptKernel implements LayoutKernel {
  readonly xy: Float32Array;
  private readonly velocity: Float32Array;
  private readonly kids: Uint32Array;
  /** Mass, mass-weighted x and y, and size of each cell. */
  private readonly cells: Float64Array;
  private readonly stack = new Uint32Array(STACK_SIZE);
  private readonly degree: Float32Array;
  private readonly edges: Uint32Array;

  constructor(graph: LabGraph) {
    const sizes = kernelSizes(graph);
    this.degree = graph.degree;
    this.edges = graph.edges;
    this.xy = new Float32Array(sizes.xy);
    this.xy.set(graph.start);
    this.velocity = new Float32Array(sizes.velocity);
    this.kids = new Uint32Array(sizes.cells * 4);
    this.cells = new Float64Array(sizes.cells * 4);
  }

  tick(alpha: number, pinned: number): void {
    if (this.degree.length === 0) return;
    this.build();
    this.repel(alpha);
    this.attract(alpha);
    this.advance(alpha, pinned);
  }

  private mass(i: number): number {
    return 1 + this.degree[i] * 0.25;
  }

  private openCell(cell: number, size: number): void {
    this.kids.fill(0, cell * 4, cell * 4 + 4);
    this.cells.fill(0, cell * 4, cell * 4 + 3);
    this.cells[cell * 4 + 3] = size;
  }

  private addMass(cell: number, m: number, x: number, y: number): void {
    this.cells[cell * 4] += m;
    this.cells[cell * 4 + 1] += m * x;
    this.cells[cell * 4 + 2] += m * y;
  }

  private bounds() {
    const { xy } = this;
    let x0 = xy[0];
    let x1 = x0;
    let y0 = xy[1];
    let y1 = y0;
    for (let i = 1; i < this.degree.length; i++) {
      const x = xy[i * 2];
      const y = xy[i * 2 + 1];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    return {
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      size: Math.max(x1 - x0, y1 - y0) + 1,
    };
  }

  // One loop, step for step like the Blood version it is compared with.
  // fallow-ignore-next-line complexity
  private build(): void {
    const { xy, kids } = this;
    const root = this.bounds();
    const capacity = kids.length / 4;
    this.openCell(0, root.size);
    let count = 1;

    for (let i = 0; i < this.degree.length; i++) {
      const x = xy[i * 2];
      const y = xy[i * 2 + 1];
      const m = this.mass(i);
      let cell = 0;
      let cx = root.x;
      let cy = root.y;
      let half = root.size / 2;
      let depth = 0;
      for (;;) {
        this.addMass(cell, m, x, y);
        if (depth === MAX_DEPTH) break;
        const slot = cell * 4 + quad(x, y, cx, cy);
        const kid = kids[slot];
        if (kid === 0) {
          kids[slot] = LEAF | i;
          break;
        }
        half /= 2;
        cx += x >= cx ? half : -half;
        cy += y >= cy ? half : -half;
        depth++;
        if (kid < LEAF) {
          cell = kid;
          continue;
        }
        // Full tree: this node still counts towards the cells above it.
        if (count === capacity) break;
        const j = kid - LEAF;
        const jx = xy[j * 2];
        const jy = xy[j * 2 + 1];
        this.openCell(count, half * 2);
        this.addMass(count, this.mass(j), jx, jy);
        if (depth < MAX_DEPTH) kids[count * 4 + quad(jx, jy, cx, cy)] = kid;
        kids[slot] = count;
        cell = count++;
      }
    }
  }

  // As above.
  // fallow-ignore-next-line complexity
  private repel(alpha: number): void {
    const { xy, kids, cells, stack, velocity } = this;
    for (let i = 0; i < this.degree.length; i++) {
      const x = xy[i * 2];
      const y = xy[i * 2 + 1];
      let fx = 0;
      let fy = 0;
      stack[0] = 0;
      let top = 1;
      while (top > 0) {
        const c = stack[--top] * 4;
        const m = cells[c];
        const dx = x - cells[c + 1] / m;
        const dy = y - cells[c + 2] / m;
        const d2 = dx * dx + dy * dy;
        const size = cells[c + 3];
        if (size * size < THETA2 * d2) {
          const f = m / (d2 + SOFTENING);
          fx += dx * f;
          fy += dy * f;
          continue;
        }
        for (let k = 0; k < 4; k++) {
          const kid = kids[c + k];
          if (kid === 0) continue;
          if (kid < LEAF) {
            stack[top++] = kid;
            continue;
          }
          const j = kid - LEAF;
          if (j === i) continue;
          const ex = x - xy[j * 2];
          const ey = y - xy[j * 2 + 1];
          const g = this.mass(j) / (ex * ex + ey * ey + SOFTENING);
          fx += ex * g;
          fy += ey * g;
        }
      }
      velocity[i * 2] += (fx * REPULSION * alpha) / 100;
      velocity[i * 2 + 1] += (fy * REPULSION * alpha) / 100;
    }
  }

  private attract(alpha: number): void {
    const { xy, degree, edges, velocity } = this;
    for (let e = 0; e < edges.length; e += 2) {
      const a = edges[e];
      const b = edges[e + 1];
      const dx = xy[b * 2] - xy[a * 2];
      const dy = xy[b * 2 + 1] - xy[a * 2 + 1];
      const da = degree[a];
      const db = degree[b];
      const length = Math.sqrt(dx * dx + dy * dy + 0.01);
      const f = (((length - LINK_LENGTH) / length) * alpha) / Math.min(da, db);
      const share = da / (da + db);
      velocity[b * 2] -= dx * f * share;
      velocity[b * 2 + 1] -= dy * f * share;
      velocity[a * 2] += dx * f * (1 - share);
      velocity[a * 2 + 1] += dy * f * (1 - share);
    }
  }

  private advance(alpha: number, pinned: number): void {
    const { xy, velocity } = this;
    for (let i = 0; i < this.degree.length; i++) {
      if (i === pinned) {
        velocity[i * 2] = 0;
        velocity[i * 2 + 1] = 0;
        continue;
      }
      const x = xy[i * 2];
      const y = xy[i * 2 + 1];
      const vx = limit((velocity[i * 2] - x * GRAVITY * alpha) * DAMPING);
      const vy = limit((velocity[i * 2 + 1] - y * GRAVITY * alpha) * DAMPING);
      velocity[i * 2] = vx;
      velocity[i * 2 + 1] = vy;
      xy[i * 2] = x + vx;
      xy[i * 2 + 1] = y + vy;
    }
  }
}
