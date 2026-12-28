import {
  EMPHASIS,
  pickLabels,
  pointOnEdge,
  toScreen,
  type Camera,
  type Focus,
  type LabGraph,
  type LabelBox,
  type Size,
} from "graph-lab-engine";
import type { GraphLook, NodeLook } from "./look";

/** Text this small on screen is left out, as in the main graph. */
const MIN_PIXELS = 8;
const NODE_GAP = 8;
const NODE_WIDTH = 80;
const EDGE_SIZE = 9;
const EDGE_WIDTH = 120;
const EDGE_RISE = 10;
const EDGE_PADDING = 3;

type Measure = (text: string) => number;

/** Breaks text between words, so that lines fit unless one word is too long. */
export function wrapText(
  text: string,
  maxWidth: number,
  measure: Measure,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (line && measure(longer) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = longer;
    }
  }
  return line ? [...lines, line] : lines;
}

export function shortenText(
  text: string,
  maxWidth: number,
  measure: Measure,
): string {
  if (measure(text) <= maxWidth) return text;
  let end = text.length;
  while (end > 0 && measure(`${text.slice(0, end)}…`) > maxWidth) end--;
  return `${text.slice(0, end).trimEnd()}…`;
}

interface NodeText {
  lines: string[];
  width: number;
}

/** Names on a 2D canvas above the graph, so the text is always sharp. */
export class LabelLayer {
  readonly canvas = document.createElement("canvas");
  private readonly context = this.canvas.getContext("2d");
  private size: Size = { width: 0, height: 0 };
  private ratio = 1;
  private readonly nodeTexts: (NodeText | undefined)[] = [];
  private readonly edgeTexts = new Map<number, NodeText>();

  constructor(
    private readonly graph: LabGraph,
    private readonly xy: Float32Array,
    private readonly look: GraphLook,
  ) {
    // Text measured before the theme's font arrived would wrap wrongly.
    void document.fonts?.ready.then(() => {
      this.nodeTexts.length = 0;
      this.edgeTexts.clear();
    });
  }

  resize(size: Size, ratio: number): void {
    this.size = size;
    this.ratio = ratio;
    this.canvas.width = Math.round(size.width * ratio);
    this.canvas.height = Math.round(size.height * ratio);
  }

  /** `looks` holds the look of every node, by index. */
  draw(camera: Camera, focus: Focus, looks: NodeLook[]): void {
    const { context, graph, size, look } = this;
    if (!context) return;
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    context.textAlign = "center";
    context.textBaseline = "top";
    context.lineJoin = "round";
    this.drawEdgeNames(context, camera, focus);

    const rankOf = (i: number) => {
      const emphasis = focus.nodes[i];
      if (emphasis === EMPHASIS.selected) return 4;
      if (emphasis === EMPHASIS.near) return 3;
      if (i === focus.hovered) return 2;
      return graph.nodes[i].isImportant ? 1 : 0;
    };
    const boxOf = (i: number): LabelBox | null => {
      const { labelSize } = looks[i];
      if (focus.nodes[i] === EMPHASIS.faded) return null;
      if (labelSize * camera.zoom < MIN_PIXELS) return null;
      const { lines, width } = this.nodeText(context, i, looks[i]);
      return {
        x: this.xy[i * 2],
        y: this.xy[i * 2 + 1] + graph.radius[i] + NODE_GAP,
        width,
        height: lines.length * labelSize,
      };
    };
    context.fillStyle = look.text;
    for (const i of pickLabels(graph, camera, size, rankOf, boxOf))
      this.drawNodeName(context, camera, i, looks[i]);
    context.globalAlpha = 1;
  }

  private nodeFont({ bold, labelSize }: NodeLook, zoom = 1): string {
    return `${bold ? "bold " : ""}${labelSize * zoom}px ${this.look.nodeFont}`;
  }

  /** Measured once per node, in graph units; zooming only scales the result. */
  private nodeText(
    context: CanvasRenderingContext2D,
    i: number,
    look: NodeLook,
  ): NodeText {
    const known = this.nodeTexts[i];
    if (known) return known;
    context.font = this.nodeFont(look);
    const measure = (text: string) => context.measureText(text).width;
    const { label, isPast } = this.graph.nodes[i];
    const lines = wrapText(isPast ? `${label}*` : label, NODE_WIDTH, measure);
    const width = Math.max(0, ...lines.map(measure));
    return (this.nodeTexts[i] = { lines, width });
  }

  private drawNodeName(
    context: CanvasRenderingContext2D,
    camera: Camera,
    i: number,
    look: NodeLook,
  ): void {
    const { zoom } = camera;
    const { lines, width } = this.nodeText(context, i, look);
    const lineHeight = look.labelSize * zoom;
    const at = toScreen(camera, this.size, {
      x: this.xy[i * 2],
      y: this.xy[i * 2 + 1] + this.graph.radius[i] + NODE_GAP,
    });
    const alpha = look.opacity * look.labelOpacity;
    if (look.labelBox) {
      context.globalAlpha = alpha * 0.5;
      context.strokeStyle = look.labelBox;
      context.lineWidth = 1.5 * zoom;
      context.strokeRect(
        at.x - (width * zoom) / 2,
        at.y,
        width * zoom,
        lines.length * lineHeight,
      );
    }
    context.globalAlpha = alpha;
    context.font = this.nodeFont(look, zoom);
    lines.forEach((line, row) => {
      const y = at.y + row * lineHeight;
      if (look.labelHalo) {
        context.strokeStyle = this.look.background;
        context.lineWidth = 4 * zoom;
        context.strokeText(line, at.x, y);
      }
      context.fillText(line, at.x, y);
    });
  }

  /** Connections of the selection say what they are. */
  private drawEdgeNames(
    context: CanvasRenderingContext2D,
    camera: Camera,
    focus: Focus,
  ): void {
    const { graph, look } = this;
    const { zoom } = camera;
    if (EDGE_SIZE * zoom < MIN_PIXELS) return;
    focus.edges.forEach((emphasis, e) => {
      if (emphasis !== EMPHASIS.near) return;
      const { lines, width } = this.edgeText(context, e);
      if (!lines[0]) return;
      const middle = pointOnEdge(graph, this.xy, e, 0.5);
      const at = toScreen(camera, this.size, {
        x: middle.x,
        y: middle.y - EDGE_RISE - EDGE_SIZE / 2,
      });
      const padding = EDGE_PADDING * zoom;
      const { opacity } = look.edge(graph.links[e].type, emphasis);
      context.globalAlpha = opacity * look.edgeLabelOpacity;
      context.fillStyle = look.background;
      context.fillRect(
        at.x - (width * zoom) / 2 - padding,
        at.y - padding,
        width * zoom + padding * 2,
        EDGE_SIZE * zoom + padding * 2,
      );
      context.globalAlpha = opacity;
      context.fillStyle = look.text;
      context.font = `${EDGE_SIZE * zoom}px ${look.edgeFont}`;
      context.fillText(lines[0], at.x, at.y);
    });
  }

  private edgeText(context: CanvasRenderingContext2D, e: number): NodeText {
    const known = this.edgeTexts.get(e);
    if (known) return known;
    context.font = `${EDGE_SIZE}px ${this.look.edgeFont}`;
    const measure = (text: string) => context.measureText(text).width;
    const { label, type } = this.graph.links[e];
    const line = shortenText(label ?? type, EDGE_WIDTH, measure);
    const text = { lines: [line], width: measure(line) };
    this.edgeTexts.set(e, text);
    return text;
  }
}
