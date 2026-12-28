import type { PictureSpec } from "./picture-store";

/**
 * The parts of a Cytoscape element that only renderers use. This file and
 * `three-graph-renderer.ts` are the only ones that read Cytoscape's internals;
 * `cytoscape-contract.test.ts` checks them against the real library.
 */
export interface StyleProperty {
  value: any;
  pfValue: any;
  strValue: string;
  units?: string;
}

export interface GraphElement {
  _private: { rscratch: Record<string, any> };
  pstyle(name: string): StyleProperty;
  isNode(): boolean;
  removed(): boolean;
  visible(): boolean;
  effectiveOpacity(): number;
  position(): { x: number; y: number };
  width(): number;
  height(): number;
}

/** What Cytoscape's own base renderer works out for every renderer. */
export interface LabelSource {
  getLabelText(element: GraphElement, prefix: null): string;
}

const BORDER_STYLES = ["solid", "dashed", "dotted", "double"];
/** Numbers per node: place, fill, border, glow, measures and kinds. */
export const NODE_NUMBERS = 21;
/** Where the picture's layer goes among them. */
export const NODE_PICTURE = 20;
/** Numbers per piece of a line: curve, end, colour, stroke, dashes, underlay. */
export const LINE_NUMBERS = 22;
/** Numbers per arrow: tip, direction, size and colour. */
export const ARROW_NUMBERS = 8;

export interface NodeRecord {
  numbers: Float32Array;
  picture: PictureSpec | null;
  /** Distance from its middle to its furthest edge. */
  reach: number;
  label: LabelRecord | null;
  press: PressRecord | null;
}

export interface EdgeRecord {
  /** One or more pieces, `LINE_NUMBERS` each. */
  lines: Float32Array;
  arrow: Float32Array | null;
  straight: boolean;
  label: LabelRecord | null;
  press: PressRecord | null;
}

export interface LabelRecord {
  lines: string[];
  /** The middle of the text, and its top. */
  x: number;
  y: number;
  width: number;
  height: number;
  lineHeight: number;
  descent: number;
  font: string;
  fontSize: number;
  smallest: number;
  colour: string;
  opacity: number;
  outline: { colour: string; width: number; opacity: number } | null;
  box: {
    padding: number;
    fill: string;
    fillOpacity: number;
    border: string;
    borderWidth: number;
    borderOpacity: number;
    borderStyle: string;
  } | null;
}

/** The shade over something while it is pressed. */
export interface PressRecord {
  colour: string;
  opacity: number;
  /** A box for a node, points along the line for a connection. */
  box: { x: number; y: number; width: number; height: number } | null;
  points: number[];
  curved: boolean;
  thickness: number;
}

type Rgb = [number, number, number];

const share = ([r, g, b]: Rgb): Rgb => [r / 255, g / 255, b / 255];
const css = ([r, g, b]: Rgb) => `rgb(${r},${g},${b})`;

/** One radius for the shader's round nodes; the app never makes ovals. */
const radiusOf = (node: GraphElement) =>
  Math.min(node.width(), node.height()) / 2;

function percent(property: StyleProperty, fallback: number): number {
  const at = (value: unknown) => (Array.isArray(value) ? value[0] : value);
  const amount = Number(at(property.pfValue));
  const units = at(property.units);
  return units === "%" && Number.isFinite(amount) ? amount : fallback;
}

function pictureOf(node: GraphElement): PictureSpec | null {
  const [url] = [node.pstyle("background-image").value].flat();
  if (typeof url !== "string" || !url || url === "none") return null;
  const cover = [node.pstyle("background-fit").value].flat()[0] === "cover";
  return {
    url,
    cover,
    width: cover ? 1 : percent(node.pstyle("background-width"), 1),
    height: cover ? 1 : percent(node.pstyle("background-height"), 1),
    x: percent(node.pstyle("background-position-x"), 0.5),
    y: percent(node.pstyle("background-position-y"), 0.5),
  };
}

export function readNode(
  node: GraphElement,
  labels: LabelSource,
): NodeRecord | null {
  if (node.removed() || !node.visible()) return null;
  const { x, y } = node.position();
  const radius = radiusOf(node);
  const borderWidth = node.pstyle("border-width").pfValue;
  const glowOpacity = node.pstyle("underlay-opacity").value;
  const glowReach = node.pstyle("underlay-padding").pfValue;
  const numbers = new Float32Array([
    x,
    y,
    ...share(node.pstyle("background-color").value),
    node.pstyle("background-opacity").value,
    ...share(node.pstyle("border-color").value),
    node.pstyle("border-opacity").value,
    ...share(node.pstyle("underlay-color").value),
    glowOpacity,
    radius,
    borderWidth,
    glowReach,
    node.effectiveOpacity(),
    Math.max(0, BORDER_STYLES.indexOf(node.pstyle("border-style").value)),
    node.pstyle("underlay-shape").value === "ellipse" ? 0 : 1,
    -1,
  ]);
  const size = radius * 2;
  return {
    numbers,
    picture: pictureOf(node),
    reach: radius + Math.max(borderWidth / 2, glowOpacity ? glowReach : 0),
    label: readLabel(node, labels),
    press: readPress(node, {
      box: { x: x - radius, y: y - radius, width: size, height: size },
    }),
  };
}

function dashesOf(edge: GraphElement): number[] {
  const style = edge.pstyle("line-style").value;
  if (style === "dotted") return [1, 1, 0, 0];
  if (style !== "dashed") return [0, 0, 0, 0];
  const pattern: number[] = edge.pstyle("line-dash-pattern").pfValue;
  const [line = 0, gap = 0, line2 = 0, gap2 = 0] = pattern;
  return [line, gap, line2, gap2];
}

/** The connection as curves of start, bend and end. */
function curvesOf(edge: GraphElement): { curves: number[][]; bent: boolean } {
  const { allpts, edgeType } = edge._private.rscratch;
  const points: number[] = allpts;
  const curves: number[][] = [];
  const bent = !["straight", "haystack", "segments"].includes(edgeType);
  if (bent) {
    for (let i = 0; i + 5 < points.length; i += 4)
      curves.push(points.slice(i, i + 6));
  } else {
    for (let i = 0; i + 3 < points.length; i += 2) {
      const [ax, ay, bx, by] = points.slice(i, i + 4);
      curves.push([ax, ay, (ax + bx) / 2, (ay + by) / 2, bx, by]);
    }
  }
  return { curves, bent };
}

/** Ends a line at the back of its arrow, as see-through colours would add up. */
function stopAtArrow(curve: number[], tip: number[], length: number): void {
  const [, , bx, by, cx, cy] = curve;
  const room = Math.hypot(bx - cx, by - cy);
  const shorter = length - Math.hypot(tip[0] - cx, tip[1] - cy);
  if (shorter <= 0 || room <= 0) return;
  const part = Math.min(1, shorter / room);
  curve[4] = cx + (bx - cx) * part;
  curve[5] = cy + (by - cy) * part;
}

/** Cytoscape's own rule for how large an arrow is. */
const arrowSize = (width: number, scale: number) =>
  Math.max((width * 13.37) ** 0.9, 29) * scale;

const finite = (...values: unknown[]) =>
  values.every((value) => typeof value === "number" && Number.isFinite(value));

function readArrow(edge: GraphElement, opacity: number): Float32Array | null {
  const { edgeType, arrowEndX, arrowEndY, tgtArrowAngle } =
    edge._private.rscratch;
  if (edgeType === "haystack") return null;
  if (edge.pstyle("target-arrow-shape").value === "none") return null;
  if (!finite(arrowEndX, arrowEndY, tgtArrowAngle)) return null;
  return new Float32Array([
    arrowEndX,
    arrowEndY,
    tgtArrowAngle,
    arrowSize(edge.pstyle("width").pfValue, edge.pstyle("arrow-scale").value),
    ...share(edge.pstyle("target-arrow-color").value),
    opacity,
  ]);
}

export function readEdge(
  edge: GraphElement,
  labels: LabelSource,
): EdgeRecord | null {
  if (edge.removed() || !edge.visible()) return null;
  const { allpts, badLine } = edge._private.rscratch;
  if (badLine || !allpts || !finite(...allpts)) return null;

  const opacity = edge.effectiveOpacity() * edge.pstyle("line-opacity").value;
  const arrow = readArrow(edge, opacity);
  const { curves, bent } = curvesOf(edge);
  // Before the arrow shortens it: the press shade covers the whole line.
  const press = readPress(edge, { points: [...allpts], curved: bent });
  const last = curves.at(-1);
  if (arrow && last) stopAtArrow(last, [arrow[0], arrow[1]], arrow[3] * 0.3);

  const style = [
    ...share(edge.pstyle("line-color").value),
    opacity,
    edge.pstyle("width").pfValue,
    edge.pstyle("line-cap").value === "round" ? 1 : 0,
    edge.pstyle("line-dash-offset").pfValue,
    edge.pstyle("underlay-padding").pfValue,
    ...dashesOf(edge),
    ...share(edge.pstyle("underlay-color").value),
    edge.pstyle("underlay-opacity").value,
  ];
  return {
    lines: new Float32Array(curves.flatMap((curve) => [...curve, ...style])),
    arrow,
    straight: !bent,
    label: readLabel(edge, labels),
    press,
  };
}

function boxOf(element: GraphElement): LabelRecord["box"] {
  const fillOpacity = element.pstyle("text-background-opacity").value;
  const borderWidth = element.pstyle("text-border-width").pfValue;
  const borderOpacity = element.pstyle("text-border-opacity").value;
  if (!fillOpacity && !(borderWidth && borderOpacity)) return null;
  return {
    padding: element.pstyle("text-background-padding").pfValue,
    fill: css(element.pstyle("text-background-color").value),
    fillOpacity,
    border: css(element.pstyle("text-border-color").value),
    borderWidth,
    borderOpacity,
    borderStyle: element.pstyle("text-border-style").value,
  };
}

function outlineOf(element: GraphElement): LabelRecord["outline"] {
  const width = element.pstyle("text-outline-width").pfValue;
  if (!width) return null;
  return {
    colour: css(element.pstyle("text-outline-color").value),
    width,
    opacity: element.pstyle("text-outline-opacity").value,
  };
}

function readLabel(
  element: GraphElement,
  labels: LabelSource,
): LabelRecord | null {
  const opacity =
    element.effectiveOpacity() * element.pstyle("text-opacity").value;
  if (!opacity) return null;
  const text = labels.getLabelText(element, null);
  const scratch = element._private.rscratch;
  const { labelX, labelY, labelWidth, labelHeight } = scratch;
  if (!text || !finite(labelX, labelY, labelWidth, labelHeight)) return null;

  const wrapped = element.pstyle("text-wrap").value === "wrap";
  const lines: string[] = wrapped ? scratch.labelWrapCachedLines : [text];
  // Names hang below their point; a connection's text is centred on it.
  const above = element.isNode() ? 0 : labelHeight / 2;
  const fontSize = element.pstyle("font-size").pfValue;
  const font = ["font-style", "font-weight"].map(
    (name) => element.pstyle(name).strValue,
  );
  return {
    lines,
    x: labelX + element.pstyle("text-margin-x").pfValue,
    y: labelY + element.pstyle("text-margin-y").pfValue - above,
    width: labelWidth,
    height: labelHeight,
    lineHeight: scratch.labelLineHeight || labelHeight / lines.length,
    descent: scratch.labelActualDescent || 0,
    font: `${font.join(" ")} ${fontSize}px ${element.pstyle("font-family").strValue}`,
    fontSize,
    smallest: element.pstyle("min-zoomed-font-size").pfValue,
    colour: css(element.pstyle("color").value),
    opacity,
    outline: outlineOf(element),
    box: boxOf(element),
  };
}

function readPress(
  element: GraphElement,
  shape: Partial<Pick<PressRecord, "box" | "points" | "curved">>,
): PressRecord | null {
  const opacity = element.pstyle("overlay-opacity").value;
  if (!opacity) return null;
  const padding = element.pstyle("overlay-padding").pfValue;
  const box = shape.box && {
    x: shape.box.x - padding,
    y: shape.box.y - padding,
    width: shape.box.width + padding * 2,
    height: shape.box.height + padding * 2,
  };
  return {
    colour: css(element.pstyle("overlay-color").value),
    opacity,
    box: box ?? null,
    points: shape.points ?? [],
    curved: shape.curved ?? false,
    thickness: padding * 2,
  };
}
