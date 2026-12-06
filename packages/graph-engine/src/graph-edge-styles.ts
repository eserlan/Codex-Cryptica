import type { StylingTemplate } from "schema";
import { CONNECTION_COLORS } from "./defaults";
import { sanitizeFontForCytoscape } from "./graph-style-font";

const getFantasyEdgeStyle = (
  template: StylingTemplate,
): Record<string, string | number | number[]> => {
  if (template.id !== "fantasy") return {};

  return {
    width: (template.graph.edgeWidth ?? 1) + 1,
    "line-style": "dashed",
    "line-dash-pattern": [13, 4, 2, 5],
    "line-dash-offset": 2,
    "line-cap": "round",
    "arrow-scale": 0.45,
    opacity: 0.44,
    "underlay-color": template.tokens.background,
    "underlay-opacity": 0.18,
    "underlay-padding": 2,
    "text-background-opacity": 0.68,
  };
};

export const getEdgeStyles = (template: StylingTemplate): any[] => {
  const { tokens, graph } = template;
  return [
    {
      selector: "edge",
      style: {
        width: graph.edgeWidth ?? 1,
        "line-color": graph.edgeColor,
        "line-style": graph.edgeStyle,
        "target-arrow-color": graph.edgeColor,
        "curve-style": "bezier",
        "target-arrow-shape": "triangle",
        "arrow-scale": 0.6,
        // Edges need to stay legible against dark backgrounds. At 0.35 the
        // default (non-friendly/enemy/neutral) edge color washes out to
        // invisible — semantic connection types like member_of/participant_of
        // hit this default path, so keep base opacity high enough to read.
        opacity: 0.6,
        // Hide edge labels by default so dense graphs do not flood the viewport
        // with opaque label backplates; reveal them for focused, selected, or
        // hovered edges below.
        label: "",
        // Keep relationship labels horizontal. Autorotation turns labels on
        // steep or reciprocal edges into hard-to-scan text and makes crowded
        // clusters look denser than they are.
        "text-rotation": "none",
        "font-size": 9,
        "min-zoomed-font-size": 8,
        "font-family": sanitizeFontForCytoscape(tokens.fontBody),
        color: tokens.text,
        "text-background-color": tokens.background,
        "text-background-opacity": 0.92,
        "text-background-padding": "3px",
        "text-margin-y": -10,
        "text-max-width": 120,
        "text-wrap": "ellipsis",
        "transition-property": "opacity, text-opacity",
        "transition-duration": 200,
        ...getFantasyEdgeStyle(template),
      },
    },

    ...(["friendly", "enemy", "neutral"] as const).map((type) => ({
      selector: 'edge[connectionType="' + type + '"]',
      style: {
        "line-color": CONNECTION_COLORS[type],
        "target-arrow-color": CONNECTION_COLORS[type],
      },
    })),

    {
      selector: "edge.neighborhood, edge:selected, edge.hovered",
      style: {
        label: "data(label)",
      },
    },
  ];
};
