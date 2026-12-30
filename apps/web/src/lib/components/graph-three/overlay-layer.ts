import type { LabelRecord, PressRecord } from "./element-look";
import type { View } from "./graph-scene";
import { SHIELD } from "../graph-lab/look";
import { placePicture, type PictureSpec } from "./picture-store";
import { SMALL_SIDE, type PlainPicture } from "./plain-pictures";

export interface OverlayColours {
  selection: string;
  selectionBorder: string;
  selectionOpacity: number;
  selectionBorderWidth: number;
  press: string;
  pressOpacity: number;
  pressSize: number;
}

/** A node's picture that the graphics card can't have. */
export interface OverlayPicture {
  x: number;
  y: number;
  /** Up to the inside of the border. */
  radius: number;
  /** Half the node's box, which the picture is placed in. */
  reach: number;
  opacity: number;
  shield: boolean;
  spec: PictureSpec;
  picture: PlainPicture;
}

export interface OverlayContent {
  pictures: OverlayPicture[];
  /** Connections' labels first, as names go over them. */
  labels: LabelRecord[];
  presses: PressRecord[];
  /** The corners of a selection box being drawn. */
  selection: [x1: number, y1: number, x2: number, y2: number] | null;
  /** Where the empty background is being pressed. */
  background: { x: number; y: number } | null;
}

/**
 * Whether text is large enough to draw. Cytoscape decides this by the size it
 * would prepare the text at, which goes up in steps of two.
 */
const isReadable = (
  { fontSize, smallest }: LabelRecord,
  scale: number,
): boolean => fontSize * 2 ** Math.ceil(Math.log2(scale)) >= smallest;

/** Names, press feedback and the selection box, on a 2D canvas on top. */
export class OverlayLayer {
  readonly canvas = document.createElement("canvas");
  private readonly context = this.canvas.getContext("2d");
  private ratio = 1;

  resize(width: number, height: number, ratio: number): void {
    this.ratio = ratio;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
  }

  draw(content: OverlayContent, view: View, colours: OverlayColours): void {
    const { context } = this;
    if (!context) return;
    const { width, height } = this.canvas;
    const scale = view.zoom * this.ratio;
    const left = view.pan.x * this.ratio;
    const top = view.pan.y * this.ratio;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, height);
    context.setTransform(scale, 0, 0, scale, left, top);

    for (const picture of content.pictures)
      drawPicture(context, picture, scale);
    for (const press of content.presses) drawPress(context, press);
    context.lineJoin = "round";
    context.textBaseline = "bottom";
    context.textAlign = "center";
    for (const label of content.labels) {
      if (!isReadable(label, scale)) continue;
      const x = label.x * scale + left;
      const y = label.y * scale + top;
      const reach = (label.width / 2 + (label.box?.padding ?? 0)) * scale;
      const drop = (label.height + (label.box?.padding ?? 0)) * scale;
      if (x + reach < 0 || x - reach > width) continue;
      if (y + drop < 0 || y - drop > height) continue;
      drawLabel(context, label);
    }
    context.globalAlpha = 1;
    this.drawGestures(context, content, view.zoom, colours);
  }

  private drawGestures(
    context: CanvasRenderingContext2D,
    { selection, background }: OverlayContent,
    zoom: number,
    colours: OverlayColours,
  ): void {
    if (selection) {
      const [x1, y1, x2, y2] = selection;
      const border = colours.selectionBorderWidth / zoom;
      context.globalAlpha = colours.selectionOpacity;
      context.fillStyle = colours.selection;
      context.fillRect(x1, y1, x2 - x1, y2 - y1);
      if (border > 0) {
        context.lineWidth = border;
        context.strokeStyle = colours.selectionBorder;
        context.strokeRect(x1, y1, x2 - x1, y2 - y1);
      }
    } else if (background) {
      context.globalAlpha = colours.pressOpacity;
      context.fillStyle = colours.press;
      context.beginPath();
      const { x, y } = background;
      context.arc(x, y, colours.pressSize / zoom, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
  }
}

function drawPicture(
  context: CanvasRenderingContext2D,
  { x, y, radius, reach, opacity, shield, spec, picture }: OverlayPicture,
  scale: number,
): void {
  const side = reach * 2;
  const [left, top, width, height] = placePicture(spec, picture, side);
  context.save();
  context.globalAlpha = opacity;
  context.imageSmoothingQuality = "high";
  context.beginPath();
  if (shield) {
    for (let i = 0; i < SHIELD.length; i += 2)
      context.lineTo(x + SHIELD[i] * radius, y + SHIELD[i + 1] * radius);
    context.closePath();
  } else context.arc(x, y, radius, 0, Math.PI * 2);
  context.clip();
  context.drawImage(
    side * scale > SMALL_SIDE ? picture.image : picture.small,
    x - reach + left,
    y - reach + top,
    width,
    height,
  );
  context.restore();
}

function drawPress(
  context: CanvasRenderingContext2D,
  { box, points, curved, colour, opacity, thickness }: PressRecord,
): void {
  context.globalAlpha = opacity;
  context.beginPath();
  if (box) {
    const { x, y, width, height } = box;
    context.fillStyle = colour;
    context.roundRect(x, y, width, height, Math.min(width / 4, height / 4, 8));
    context.fill();
  } else {
    const [x, y, ...rest] = points;
    context.moveTo(x, y);
    const step = curved ? 4 : 2;
    for (let i = 0; i + step <= rest.length; i += step) {
      if (curved)
        context.quadraticCurveTo(
          rest[i],
          rest[i + 1],
          rest[i + 2],
          rest[i + 3],
        );
      else context.lineTo(rest[i], rest[i + 1]);
    }
    context.strokeStyle = colour;
    context.lineWidth = thickness;
    context.lineCap = "round";
    context.stroke();
    context.lineCap = "butt";
  }
  context.globalAlpha = 1;
}

const LABEL_DASHES: Record<string, number[]> = {
  dotted: [1, 1],
  dashed: [4, 2],
};

function drawBox(
  context: CanvasRenderingContext2D,
  { x, y, width, height, opacity }: LabelRecord,
  box: NonNullable<LabelRecord["box"]>,
): void {
  const { padding } = box;
  const area = [
    x - width / 2 - padding,
    y - padding,
    width + padding * 2,
    height + padding * 2,
  ] as const;
  if (box.fillOpacity > 0) {
    context.globalAlpha = opacity * box.fillOpacity;
    context.fillStyle = box.fill;
    context.fillRect(...area);
  }
  if (box.borderWidth > 0 && box.borderOpacity > 0) {
    context.globalAlpha = opacity * box.borderOpacity;
    context.strokeStyle = box.border;
    context.lineWidth = box.borderWidth;
    context.setLineDash(LABEL_DASHES[box.borderStyle] ?? []);
    context.strokeRect(...area);
    context.setLineDash([]);
  }
}

function drawLabel(
  context: CanvasRenderingContext2D,
  label: LabelRecord,
): void {
  if (label.box) drawBox(context, label, label.box);
  context.font = label.font;
  const { outline, lines, lineHeight } = label;
  // The bottom of the last line sits at the bottom of the text.
  let y =
    label.y + label.height - label.descent - (lines.length - 1) * lineHeight;
  for (const line of lines) {
    if (outline) {
      context.globalAlpha = label.opacity * outline.opacity;
      context.strokeStyle = outline.colour;
      // Drawn along the letters' edges, so half of it falls inside them.
      context.lineWidth = outline.width * 2;
      context.strokeText(line, label.x, y);
    }
    context.globalAlpha = label.opacity;
    context.fillStyle = label.colour;
    context.fillText(line, label.x, y);
    y += lineHeight;
  }
}
