import { CONNECTION_COLORS } from "graph-engine";
import { EMPHASIS, type LabNode } from "graph-lab-engine";
import {
  deriveEntityTypePalette,
  type Category,
  type StylingTemplate,
} from "schema";

export type LineStyle = "solid" | "dashed" | "dotted" | "double";

/** How one node looks, in graph units and CSS colours. */
export interface NodeLook {
  fill: string;
  fillOpacity: number;
  border: string;
  borderOpacity: number;
  borderWidth: number;
  borderStyle: LineStyle;
  glow: string;
  glowOpacity: number;
  /** How far the glow reaches past the node. */
  glowReach: number;
  glowShape: "circle" | "square";
  opacity: number;
  labelOpacity: number;
  labelSize: number;
  bold: boolean;
  /** Colour of the box around the name, if it has one. */
  labelBox: string | null;
  /** A halo in the background colour behind the name. */
  labelHalo: boolean;
}

export interface EdgeLook {
  colour: string;
  opacity: number;
}

/** What is the same for the whole graph. */
export interface GraphLook {
  shield: boolean;
  background: string;
  text: string;
  nodeFont: string;
  edgeFont: string;
  edgeWidth: number;
  /** Lengths of line and gap in turn, or empty for a solid line. */
  dash: number[];
  dashOffset: number;
  roundDash: boolean;
  arrowScale: number;
  /** Opacity of the background-coloured outline around each edge. */
  edgeHalo: number;
  edgeLabelOpacity: number;
  /** Theme picture for nodes without one of their own. */
  texture(variant: number): string | null;
  node(node: LabNode, emphasis: number, hasPicture: boolean): NodeLook;
  edge(type: string, emphasis: number): EdgeLook;
}

/** The outline of the Fantasy shield, within a box from -1 to 1. */
export const SHIELD = [
  -0.82, -0.68, 0, -0.96, 0.82, -0.68, 0.72, 0.26, 0, 0.98, -0.72, 0.26,
];

const IMPORTANT = "#8b5cf6";
const DRAFT = "#2dd4bf";
const FADES: Record<number, number> = {
  [EMPHASIS.faded]: 0.08,
  [EMPHASIS.second]: 0.5,
  [EMPHASIS.near]: 0.75,
};
const DASHES: Record<string, number[]> = { dashed: [6, 3], dotted: [1, 1] };
const BLOOD_VARIANTS = ["blood", "blood-90", "blood-180", "blood-270"];

/**
 * The main graph's styling, worked out for drawing without Cytoscape. The
 * rules run in the same order as the stylesheet in `graph-engine`, so later
 * ones win; `look.test.ts` holds the two together.
 */
export function createLook(
  theme: StylingTemplate,
  categories: Category[],
): GraphLook {
  const { tokens, graph } = theme;
  const fantasy = theme.id === "fantasy";
  const palette = deriveEntityTypePalette(theme, categories);
  const width = graph.nodeBorderWidth;
  const themeShape = fantasy ? "square" : "circle";
  const surface = tokens.surface || tokens.background;

  const plainNode = (hasPicture: boolean): NodeLook => ({
    fill: surface,
    fillOpacity: fantasy && !hasPicture ? 0.5 : 1,
    border: tokens.primary,
    borderOpacity: fantasy ? 0.68 : 1,
    borderWidth: fantasy ? width : width + 2,
    borderStyle: "solid",
    glow: tokens.primary,
    glowOpacity: 0,
    glowReach: 0,
    glowShape: "circle",
    opacity: 1,
    labelOpacity: 1,
    labelSize: 10,
    bold: false,
    labelBox: null,
    labelHalo: false,
  });

  function applyMarks(look: NodeLook, node: LabNode): void {
    if (node.isImportant) {
      Object.assign(look, {
        border: IMPORTANT,
        borderWidth: width + (fantasy ? 5 : 14),
        borderStyle: "double",
        glow: IMPORTANT,
        glowOpacity: 0.35,
        glowReach: fantasy ? 24 : 30,
        glowShape: themeShape,
        labelSize: 12,
        bold: true,
        labelBox: IMPORTANT,
      } satisfies Partial<NodeLook>);
    }
    if (node.isRevealed) look.borderWidth = width + (fantasy ? 2 : 10);
    if (node.status === "draft") {
      Object.assign(look, {
        borderStyle: fantasy ? "dashed" : "solid",
        glow: DRAFT,
        glowOpacity: 0.25,
        glowReach: 12,
        glowShape: themeShape,
      } satisfies Partial<NodeLook>);
    }
  }

  function applySelection(look: NodeLook): void {
    Object.assign(look, {
      fill: tokens.surface,
      fillOpacity: 1,
      border: tokens.primary,
      borderWidth: width + 4,
      glow: tokens.primary,
      glowOpacity: fantasy ? 0 : 0.3,
      glowReach: 8,
      glowShape: themeShape,
      opacity: 1,
      labelOpacity: 1,
      labelHalo: true,
    } satisfies Partial<NodeLook>);
  }

  /** These rules come last in the stylesheet, so they beat the selection. */
  function applyFinalMarks(look: NodeLook, node: LabNode): void {
    if (node.type === "character" && node.isChatEnabled) {
      Object.assign(look, {
        glow: tokens.secondary || "#6366f1",
        glowOpacity: 0.35,
        glowReach: 5,
        glowShape: "circle",
      } satisfies Partial<NodeLook>);
    }
    if (node.status === "draft") look.opacity = look.labelOpacity = 0.4;
    if (node.type === "quicknote") {
      const accent = tokens.accent || "#f59e0b";
      Object.assign(look, {
        fill: accent,
        fillOpacity: 0.15,
        border: accent,
        borderWidth: 3,
        borderStyle: "dotted",
        glow: accent,
        glowOpacity: 0.15,
        glowReach: 8,
        glowShape: "circle",
        opacity: 0.9,
        labelOpacity: 0.9,
      } satisfies Partial<NodeLook>);
    }
  }

  return {
    shield: fantasy,
    background: tokens.background,
    text: tokens.text,
    nodeFont: tokens.fontHeader,
    edgeFont: tokens.fontBody,
    edgeWidth: (graph.edgeWidth ?? 1) + (fantasy ? 1 : 0),
    dash: fantasy ? [13, 4, 2, 5] : (DASHES[graph.edgeStyle] ?? []),
    dashOffset: fantasy ? 2 : 0,
    roundDash: fantasy,
    arrowScale: fantasy ? 0.45 : 0.6,
    edgeHalo: fantasy ? 0.18 : 0,
    edgeLabelOpacity: fantasy ? 0.68 : 0.92,
    texture(variant) {
      const file = tokens.texture;
      if (file !== "blood.svg") return file ? `/themes/${file}` : null;
      return `/themes/${BLOOD_VARIANTS[variant] ?? "blood"}.svg`;
    },
    node(node, emphasis, hasPicture) {
      const look = plainNode(hasPicture);
      const fade = FADES[emphasis];
      if (fade) look.opacity = fade;
      if (emphasis === EMPHASIS.second || emphasis === EMPHASIS.near)
        look.labelOpacity = fade;
      const category = categories.find(({ id }) => id === node.type);
      if (category) {
        look.fill = palette[node.type]?.fill ?? category.color;
        look.fillOpacity = 1;
        look.border = palette[node.type]?.border ?? category.color;
        look.borderWidth = width + (fantasy ? 1 : 4);
      }
      applyMarks(look, node);
      if (emphasis === EMPHASIS.selected) applySelection(look);
      applyFinalMarks(look, node);
      return look;
    },
    edge: (type, emphasis) => ({
      colour:
        CONNECTION_COLORS[type as keyof typeof CONNECTION_COLORS] ??
        graph.edgeColor,
      opacity: FADES[emphasis] ?? (fantasy ? 0.44 : 0.6),
    }),
  };
}
