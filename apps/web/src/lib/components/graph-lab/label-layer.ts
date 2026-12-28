import {
  EMPHASIS,
  pickLabels,
  toScreen,
  type Camera,
  type Focus,
  type LabGraph,
  type Size,
} from "graph-lab-engine";
import type { LabColours } from "./lab-renderer";

const MAX_LABELS = 160;
const MAX_CHARACTERS = 28;

const shorten = (text: string) =>
  text.length > MAX_CHARACTERS
    ? `${text.slice(0, MAX_CHARACTERS - 1).trimEnd()}…`
    : text;

/** Names on a 2D canvas above the graph, so the text is always sharp. */
export class LabelLayer {
  readonly canvas = document.createElement("canvas");
  private readonly context = this.canvas.getContext("2d");
  private size: Size = { width: 0, height: 0 };
  private ratio = 1;

  constructor(
    private readonly graph: LabGraph,
    private readonly xy: Float32Array,
    private readonly colours: LabColours,
  ) {}

  resize(size: Size, ratio: number): void {
    this.size = size;
    this.ratio = ratio;
    this.canvas.width = Math.round(size.width * ratio);
    this.canvas.height = Math.round(size.height * ratio);
  }

  draw(camera: Camera, focus: Focus): void {
    const { context, graph, xy, size, colours } = this;
    if (!context) return;
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    const fontSize = Math.min(16, Math.max(11, 11 * camera.zoom));
    context.font = `${fontSize}px ${colours.font}`;
    context.textAlign = "center";
    context.textBaseline = "top";
    context.lineJoin = "round";
    context.lineWidth = 4;
    context.strokeStyle = colours.background;
    context.fillStyle = colours.text;
    for (const i of pickLabels(graph, xy, camera, size, MAX_LABELS)) {
      if (focus.nodes[i] === EMPHASIS.faded) continue;
      const at = toScreen(camera, size, { x: xy[i * 2], y: xy[i * 2 + 1] });
      const y = at.y + graph.radius[i] * camera.zoom + 4;
      const text = shorten(graph.nodes[i].label);
      context.strokeText(text, at.x, y);
      context.fillText(text, at.x, y);
    }
  }
}
