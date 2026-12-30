import {
  NO_PIN,
  fitCamera,
  focusOn,
  pickEdge,
  pickNode,
  toWorld,
  zoomAt,
  type Camera,
  type LabGraph,
  type LabLink,
  type LayoutKernel,
  type Point,
  type Size,
} from "graph-lab-engine";
import { FrameStats, type FrameSummary } from "./frame-stats";
import type { LabRenderer, NodeArt } from "./lab-renderer";
import { SpeedTest, type SpeedResult } from "./speed-test";

/** The choices on the page, with their names. */
export const ENGINES = { blood: "Blood", typescript: "TypeScript" };
export const RENDERERS = { three: "Three.js", cytoscape: "Cytoscape" };

export type EngineName = keyof typeof ENGINES;
export type RendererName = keyof typeof RENDERERS;

export interface Measurement extends SpeedResult {
  id: number;
  renderer: RendererName;
  nodes: number;
}

export interface SessionDependencies {
  createKernel(engine: EngineName, graph: LabGraph): Promise<LayoutKernel>;
  createRenderer(
    name: RendererName,
    graph: LabGraph,
    xy: Float32Array,
    size: Size,
  ): Promise<LabRenderer>;
  loadArt(
    graph: LabGraph,
    show: (node: number, art: NodeArt) => void,
    signal: AbortSignal,
  ): Promise<void>;
  requestFrame(run: (now: number) => void): number;
  cancelFrame(id: number): void;
  now(): number;
}

const COOLING = 0.02;
const COLD = 0.004;
const WARM = 0.3;
const STATS_INTERVAL_MS = 500;
/** Screen pixels around a node or edge that still count as touching it. */
const REACH = 6;

const emptyGraph: LabGraph = {
  nodes: [],
  links: [],
  indexById: new Map(),
  edges: new Uint32Array(),
  bends: new Float32Array(),
  degree: new Float32Array(),
  radius: new Float32Array(),
  start: new Float32Array(),
  byDegree: new Uint32Array(),
};

/** Runs one graph: layout, camera, selection and timing. */
export class GraphLabSession {
  engine = $state<EngineName>("blood");
  renderer = $state<RendererName>("three");
  running = $state(true);
  loading = $state(true);
  measuring = $state(false);
  error = $state<string | null>(null);
  selected = $state.raw<ReadonlySet<string>>(new Set());
  hoveredId = $state<string | null>(null);
  stats = $state.raw<FrameSummary | null>(null);
  measurements = $state.raw<Measurement[]>([]);
  graph = $state.raw<LabGraph>(emptyGraph);

  private kernel: LayoutKernel | null = null;
  private view: LabRenderer | null = null;
  private camera: Camera = { x: 0, y: 0, zoom: 1 };
  private size: Size = { width: 1, height: 1 };
  private alpha = 1;
  private pinned = NO_PIN;
  /** Keeps everything in view until the user takes over the camera. */
  private following = true;
  private stale = true;
  /** Keeps drawing for a while after a picture is handed to the renderer. */
  private artUntil = 0;
  private frame = 0;
  private lastFrame = 0;
  private lastStats = 0;
  private frames = new FrameStats();
  private art = new AbortController();
  /** Only the latest start may finish; a newer one replaces it. */
  private run = 0;
  private test: SpeedTest | null = null;

  constructor(private readonly deps: SessionDependencies) {}

  /** Shows a graph. Nodes that were already there keep their places. */
  async show(graph: LabGraph): Promise<void> {
    const isUpdate = this.keepPositions(graph);
    this.graph = graph;
    this.selected = new Set(
      [...this.selected].filter((id) => graph.indexById.has(id)),
    );
    this.hoveredId = null;
    if (!isUpdate) this.following = true;
    // Not below what is left of a layout that has yet to run.
    this.alpha = isUpdate ? Math.max(this.alpha, WARM) : 1;
    await this.restart();
  }

  async use(options: {
    engine?: EngineName;
    renderer?: RendererName;
  }): Promise<void> {
    this.engine = options.engine ?? this.engine;
    this.renderer = options.renderer ?? this.renderer;
    this.keepPositions(this.graph);
    await this.restart();
  }

  resize(size: Size): void {
    if (size.width < 1 || size.height < 1) return;
    this.size = size;
    this.view?.resize(size);
    this.stale = true;
  }

  toggleRunning(): void {
    this.running = !this.running;
    if (this.running) this.alpha = Math.max(this.alpha, WARM);
  }

  fit(): void {
    this.following = true;
    this.stale = true;
  }

  pan(dx: number, dy: number): void {
    if (this.measuring) return;
    const { x, y, zoom } = this.camera;
    this.moveCamera({ x: x - dx / zoom, y: y - dy / zoom, zoom });
  }

  zoom(at: Point, factor: number): void {
    if (this.measuring) return;
    this.moveCamera(zoomAt(this.camera, this.size, at, factor));
  }

  nodeAt(at: Point): string | null {
    if (!this.kernel) return null;
    const node = pickNode(
      this.graph,
      this.kernel.xy,
      toWorld(this.camera, this.size, at),
      REACH / this.camera.zoom,
    );
    return this.graph.nodes[node]?.id ?? null;
  }

  edgeAt(at: Point): LabLink | null {
    if (!this.kernel) return null;
    const edge = pickEdge(
      this.graph,
      this.kernel.xy,
      toWorld(this.camera, this.size, at),
      REACH / this.camera.zoom,
    );
    return this.graph.links[edge] ?? null;
  }

  hover(id: string | null): void {
    if (id === this.hoveredId) return;
    this.hoveredId = id;
    this.applyFocus();
  }

  /** `add` keeps the current selection and toggles this node in it. */
  select(id: string | null, add = false): void {
    const next = new Set(add ? this.selected : []);
    if (id !== null && !(add && next.delete(id))) next.add(id);
    this.selected = next;
    this.applyFocus();
  }

  /** Holds a node under the pointer while the others make room for it. */
  drag(id: string, at: Point): void {
    const node = this.graph.indexById.get(id);
    if (node === undefined || !this.kernel || this.measuring) return;
    const world = toWorld(this.camera, this.size, at);
    this.kernel.xy[node * 2] = world.x;
    this.kernel.xy[node * 2 + 1] = world.y;
    this.pinned = node;
    this.following = false;
    this.stale = true;
  }

  drop(): void {
    this.pinned = NO_PIN;
  }

  /**
   * Makes the same gestures and selections every time and records how it
   * went. The layout keeps still, as it does in the main graph.
   */
  measure(): void {
    const { kernel, view, graph } = this;
    if (!kernel || !view || this.measuring) return;
    this.measuring = true;
    this.test = new SpeedTest(
      this.lastFrame,
      fitCamera(graph, kernel.xy, this.size),
      this.size,
      (on) => {
        view.setFocus(
          focusOn(graph, new Set(on ? graph.byDegree.slice(0, 1) : [])),
        );
        this.stale = true;
      },
      this.deps.now,
    );
  }

  destroy(): void {
    this.run++;
    this.stop();
  }

  private moveCamera(camera: Camera): void {
    this.camera = camera;
    this.following = false;
    this.stale = true;
  }

  private applyFocus(): void {
    // The speed test makes its own selections, and calls this when it is done.
    if (this.test) return;
    const { indexById } = this.graph;
    const selected = new Set(
      [...this.selected].flatMap((id) => indexById.get(id) ?? []),
    );
    const hovered = this.hoveredId ? indexById.get(this.hoveredId) : undefined;
    this.view?.setFocus(focusOn(this.graph, selected, hovered));
    this.stale = true;
  }

  /** Returns whether any node of the new graph was already there. */
  private keepPositions(next: LabGraph): boolean {
    // Between two layouts the latest places are in the graph itself.
    const xy = this.kernel?.xy ?? this.graph.start;
    let kept = false;
    next.nodes.forEach(({ id }, i) => {
      const old = this.graph.indexById.get(id);
      if (old === undefined) return;
      next.start[i * 2] = xy[old * 2];
      next.start[i * 2 + 1] = xy[old * 2 + 1];
      kept = true;
    });
    return kept;
  }

  private stop(): void {
    this.deps.cancelFrame(this.frame);
    this.art.abort();
    this.view?.destroy();
    this.view = null;
    this.kernel = null;
    this.pinned = NO_PIN;
    this.test = null;
    this.measuring = false;
  }

  private async restart(): Promise<void> {
    const run = ++this.run;
    this.stop();
    this.loading = true;
    this.error = null;
    this.stats = null;
    const { graph, engine, renderer } = this;
    let hasLayout = false;
    try {
      const kernel = await this.deps.createKernel(engine, graph);
      if (run !== this.run) return;
      hasLayout = true;
      const view = await this.deps.createRenderer(
        renderer,
        graph,
        kernel.xy,
        this.size,
      );
      if (run !== this.run) return view.destroy();
      this.start(kernel, view);
    } catch (error) {
      if (run !== this.run) return;
      console.error("[GraphLab] Could not start", error);
      this.error = !hasLayout
        ? "The layout could not be loaded. Check your connection, or choose the other layout."
        : renderer === "three"
          ? "Three.js could not start. This page needs WebGL 2. Try drawing with Cytoscape instead."
          : "The graph could not be drawn. Try reloading the page.";
    } finally {
      if (run === this.run) this.loading = false;
    }
  }

  private start(kernel: LayoutKernel, view: LabRenderer): void {
    this.kernel = kernel;
    this.view = view;
    // The page may have changed size while the renderer was starting.
    view.resize(this.size);
    this.applyFocus();
    this.frames = new FrameStats();
    this.lastFrame = this.lastStats = this.deps.now();
    this.art = new AbortController();
    void this.deps.loadArt(
      this.graph,
      (node, art) => {
        view.setArt(node, art);
        this.artUntil = this.deps.now() + 2000;
      },
      this.art.signal,
    );
    this.frame = this.deps.requestFrame(this.step);
  }

  private readonly step = (now: number): void => {
    this.frame = this.deps.requestFrame(this.step);
    const interval = now - this.lastFrame;
    this.lastFrame = now;
    try {
      const layoutMs = this.stepLayout();
      this.stepCamera(now, interval, layoutMs !== null);
      const drawMs = this.stepDraw(now, layoutMs !== null);
      this.frames.add(interval, layoutMs, drawMs);
      this.stepStats(now);
    } catch (error) {
      console.error("[GraphLab] Stopped", error);
      this.stop();
      this.error =
        "The graph stopped because of an error. Reload to try again.";
    }
  };

  /** Returns how long the layout took, or null if it had nothing to do. */
  private stepLayout(): number | null {
    const dragging = this.pinned !== NO_PIN;
    if (this.measuring) return null;
    const target = dragging ? WARM : 0;
    this.alpha += (target - this.alpha) * COOLING;
    if (dragging) this.alpha = Math.max(this.alpha, WARM / 2);
    if (!this.running || this.alpha < COLD) return null;
    const startedAt = this.deps.now();
    this.kernel!.tick(this.alpha, this.pinned);
    return this.deps.now() - startedAt;
  }

  private stepCamera(now: number, interval: number, moved: boolean): void {
    if (this.test) {
      const camera = this.test.step(now, interval);
      if (!camera) return;
      const { x, y, zoom } = this.camera;
      if (camera.x === x && camera.y === y && camera.zoom === zoom) return;
      this.camera = camera;
      this.stale = true;
    } else if (this.following && (moved || this.stale)) {
      this.camera = fitCamera(this.graph, this.kernel!.xy, this.size);
      this.stale = true;
    }
  }

  private stepDraw(now: number, moved: boolean): number | null {
    if (!moved && !this.stale && now > this.artUntil) return null;
    const startedAt = this.deps.now();
    // A dragged node moves even while the layout is paused.
    this.view!.draw(this.camera, moved || this.pinned !== NO_PIN);
    this.stale = false;
    return this.deps.now() - startedAt;
  }

  private stepStats(now: number): void {
    const result = this.test?.result;
    if (result) {
      this.measurements = [
        {
          ...result,
          id: this.measurements.length + 1,
          renderer: this.renderer,
          nodes: this.graph.nodes.length,
        },
        ...this.measurements,
      ];
      this.test = null;
      this.measuring = false;
      this.applyFocus();
      this.fit();
    } else if (now - this.lastStats >= STATS_INTERVAL_MS) {
      this.stats = this.frames.take();
    } else {
      return;
    }
    this.lastStats = now;
  }
}
