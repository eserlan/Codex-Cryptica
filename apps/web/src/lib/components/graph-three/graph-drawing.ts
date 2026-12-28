import { CLOSE_UP, CLOSE_UP_SIDE } from "../graph-lab/three-shaders";
import { SIDE } from "../graph-lab/art-texture";
import {
  ARROW_NUMBERS,
  LINE_NUMBERS,
  NODE_NUMBERS,
  NODE_PICTURE,
  readEdge,
  readNode,
  type EdgeRecord,
  type GraphElement,
  type LabelRecord,
  type LabelSource,
  type NodeRecord,
  type PressRecord,
} from "./element-look";
import { GraphScene, type View } from "./graph-scene";
import {
  OverlayLayer,
  type OverlayColours,
  type OverlayContent,
  type OverlayPicture,
} from "./overlay-layer";
import { PictureStore, type PictureSpec } from "./picture-store";
import { canRead, PlainPictures } from "./plain-pictures";

/** 64 KB each, before the smaller copies for zooming out. */
const MOST_PICTURES = 512;
/** 1 MB each; only a few nodes fit on screen when they are this large. */
const MOST_CLOSE_UPS = 24;
/** How often to work out which pictures are in view. */
const LOOK_INTERVAL_MS = 150;
/** Share of the screen around it whose pictures are loaded too. */
const MARGIN = 0.25;

/** Elements in the order to draw them, last on top. */
export type DrawingOrder = readonly GraphElement[];

export type Gestures = Pick<OverlayContent, "selection" | "background">;

export interface DrawingDependencies {
  scene: GraphScene;
  overlay: OverlayLayer;
  labels: LabelSource;
  /** Asks for another frame. */
  redraw: () => void;
  /** Works out geometry for elements that have none yet. */
  prepare: (elements: GraphElement[]) => void;
  now?: () => number;
  createStore?: (
    side: number,
    most: number,
    changed: () => void,
  ) => PictureStore;
  createPlain?: (changed: () => void) => PlainPictures;
}

/** Joins records into the scene's numbers and says how many there were. */
function fill(
  copies: GraphScene["nodes"],
  parts: Float32Array[],
  stride: number,
): void {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const numbers = copies.room(total / stride);
  let at = 0;
  for (const part of parts) {
    numbers.set(part, at);
    at += part.length;
  }
  copies.show(total / stride);
}

/**
 * Draws what Cytoscape holds. Each element's look is kept until Cytoscape says
 * the element changed, so panning and zooming only move the camera.
 */
export class GraphDrawing {
  private readonly nodeRecords = new WeakMap<GraphElement, NodeRecord | null>();
  private readonly edgeRecords = new WeakMap<GraphElement, EdgeRecord | null>();
  private readonly pictures: PictureStore;
  private readonly closeUps: PictureStore;
  /** Pictures from sites that only let them be shown, not read. */
  private readonly plain: PlainPictures;
  private shield = false;
  private readonly now: () => number;
  private order: DrawingOrder | undefined;
  private stale = true;
  /** The nodes on screen, by their place in the scene's numbers. */
  private nodes: NodeRecord[] = [];
  /** Those whose picture goes on the 2D canvas. */
  private plainNodes: NodeRecord[] = [];
  private labels: LabelRecord[] = [];
  private presses: PressRecord[] = [];
  private size = { width: 0, height: 0 };
  private ratio = 1;
  private view: View | undefined;
  private lookedAt = -Infinity;
  private lookAgain = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly deps: DrawingDependencies) {
    this.now = deps.now ?? (() => performance.now());
    const create =
      deps.createStore ??
      ((side, most, changed) => new PictureStore(side, most, changed));
    const changed = () => {
      this.showPictures();
      deps.redraw();
    };
    const most = Math.min(MOST_PICTURES, deps.scene.mostPictures);
    this.pictures = create(SIDE, most, changed);
    this.closeUps = create(CLOSE_UP_SIDE, MOST_CLOSE_UPS, changed);
    this.plain =
      deps.createPlain?.(deps.redraw) ?? new PlainPictures(deps.redraw);
  }

  /** Forgets how these look, so that the next frame reads them again. */
  invalidate(elements: Iterable<GraphElement>): void {
    for (const element of elements) {
      this.nodeRecords.delete(element);
      this.edgeRecords.delete(element);
      this.stale = true;
    }
  }

  resize(width: number, height: number, ratio: number): void {
    this.size = { width, height };
    this.ratio = ratio;
    this.deps.scene.resize(width, height, ratio);
    this.deps.overlay.resize(width, height, ratio);
    this.lookAgain = true;
  }

  draw(
    order: DrawingOrder,
    view: View,
    gestures: Gestures,
    colours: OverlayColours,
  ): void {
    const { scene, overlay } = this.deps;
    if (this.stale || order !== this.order) this.collect(order);
    if (!this.view || !sameView(view, this.view)) this.lookAgain = true;
    this.view = view;
    if (this.lookAgain) this.lookForPictures(view);

    const now = this.now();
    const waiting = [this.pictures.upload(now), this.closeUps.upload(now)];
    if (waiting.includes(true)) this.later();
    scene.setPictures(this.pictures.texture, this.closeUps.texture);
    scene.render(view);
    const { labels, presses } = this;
    const pictures = this.plainPictures(view);
    overlay.draw({ pictures, labels, presses, ...gestures }, view, colours);
  }

  destroy(): void {
    clearTimeout(this.timer);
    this.pictures.destroy();
    this.closeUps.destroy();
    this.plain.destroy();
    this.deps.scene.destroy();
    this.deps.overlay.canvas.remove();
  }

  private collect(order: DrawingOrder): void {
    this.order = order;
    this.stale = false;
    this.deps.prepare(
      order.filter(
        (element) =>
          !this.nodeRecords.has(element) && !this.edgeRecords.has(element),
      ),
    );
    const nodes: NodeRecord[] = [];
    const edges: EdgeRecord[] = [];
    let shield: boolean | undefined;
    for (const element of order) {
      if (element.isNode()) {
        const record = this.record(this.nodeRecords, element, readNode);
        if (record) nodes.push(record);
        shield ??= element.pstyle("shape").value === "polygon";
      } else {
        const record = this.record(this.edgeRecords, element, readEdge);
        if (record) edges.push(record);
      }
    }
    const { scene } = this.deps;
    this.shield = shield ?? false;
    scene.setShapes(
      this.shield,
      edges.some(({ straight }) => !straight),
    );
    const lines = edges.map((edge) => edge.lines);
    fill(scene.lines, lines, LINE_NUMBERS);
    fill(scene.arrows, defined(edges.map(({ arrow }) => arrow)), ARROW_NUMBERS);
    const numbers = nodes.map((node) => node.numbers);
    fill(scene.nodes, numbers, NODE_NUMBERS);

    this.nodes = nodes;
    this.plainNodes = nodes.filter(
      ({ picture }) => picture && !canRead(picture.url),
    );
    const all = [...edges, ...nodes];
    this.labels = defined(all.map(({ label }) => label));
    this.presses = defined(all.map(({ press }) => press));
    this.showPictures();
    this.lookAgain = true;
  }

  private record<T>(
    records: WeakMap<GraphElement, T | null>,
    element: GraphElement,
    read: (element: GraphElement, labels: LabelSource) => T | null,
  ): T | null {
    let record = records.get(element);
    if (record === undefined) {
      record = read(element, this.deps.labels);
      records.set(element, record);
    }
    return record;
  }

  /** Asks for the pictures in view, but not on every frame while moving. */
  private lookForPictures({ zoom, pan }: View): void {
    const now = this.now();
    if (now - this.lookedAt < LOOK_INTERVAL_MS) return this.later();
    this.lookedAt = now;
    this.lookAgain = false;
    const within = (node: NodeRecord, margin: number) =>
      this.isWithin(node, { zoom, pan }, margin);
    const wantedPlain: PictureSpec[] = [];
    const wanted: PictureSpec[] = [];
    const wantedUpClose: PictureSpec[] = [];
    for (const node of this.nodes) {
      if (!node.picture || !within(node, MARGIN)) continue;
      if (!canRead(node.picture.url)) {
        wantedPlain.push(node.picture);
        continue;
      }
      wanted.push(node.picture);
      if (this.isCloseUp(node, zoom) && within(node, 0))
        wantedUpClose.push(node.picture);
    }
    this.pictures.want(wanted);
    this.closeUps.want(wantedUpClose);
    this.plain.want(wantedPlain);
    this.showPictures();
  }

  /** Whether a node is on screen, or as near it as the margin says. */
  private isWithin(
    { numbers, reach }: NodeRecord,
    { zoom, pan }: View,
    margin: number,
  ): boolean {
    const { width, height } = this.size;
    const x = numbers[0] * zoom + pan.x;
    const y = numbers[1] * zoom + pan.y;
    const far = reach * zoom;
    return (
      x + far >= -width * margin &&
      x - far <= width * (1 + margin) &&
      y + far >= -height * margin &&
      y - far <= height * (1 + margin)
    );
  }

  /** The pictures in view for the 2D canvas to draw. */
  private plainPictures(view: View): OverlayPicture[] {
    const pictures: OverlayPicture[] = [];
    for (const node of this.plainNodes) {
      const spec = node.picture;
      const picture = spec && this.plain.get(spec.url);
      if (!picture || !this.isWithin(node, view, 0)) continue;
      const [x, y] = node.numbers;
      const [reach, border, , opacity] = node.numbers.subarray(14, 18);
      const radius = Math.max(0, reach - border / 2);
      const { shield } = this;
      pictures.push({ x, y, radius, reach, opacity, shield, spec, picture });
    }
    return pictures;
  }

  /** Larger on screen than the ordinary pictures are. */
  private isCloseUp({ numbers }: NodeRecord, zoom: number): boolean {
    const radius = numbers[14];
    return radius * 2 * zoom * this.ratio > SIDE * 1.25;
  }

  /** Puts the layer of each picture that is ready into the scene's numbers. */
  private showPictures(): void {
    const { nodes, view } = this;
    const copies = this.deps.scene.nodes;
    const numbers = copies.room(nodes.length);
    nodes.forEach((node, i) => {
      let layer = -1;
      if (node.picture) {
        layer = this.pictures.layerOf(node.picture);
        if (view && this.isCloseUp(node, view.zoom)) {
          const close = this.closeUps.layerOf(node.picture);
          if (close >= 0) layer = CLOSE_UP + close;
        }
      }
      numbers[i * NODE_NUMBERS + NODE_PICTURE] = layer;
    });
    copies.show(nodes.length);
  }

  private later(): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      this.deps.redraw();
    }, LOOK_INTERVAL_MS);
  }
}

const defined = <T>(values: (T | null)[]): T[] =>
  values.filter((value): value is T => value !== null);

const sameView = (a: View, b: View) =>
  a.zoom === b.zoom && a.pan.x === b.pan.x && a.pan.y === b.pan.y;
