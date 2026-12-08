import {
  deriveEntityTypePalette,
  type Category,
  type StylingTemplate,
} from "schema";
import { sanitizeFontForCytoscape } from "./graph-style-font";

const getThemeTextureStyle = (texture?: string) => {
  if (!texture) return {};

  return {
    "background-image": `url('/themes/${texture}')`,
    "background-fit": "cover",
    "background-clip": "node",
    "background-image-crossorigin": "null",
    "background-repeat": "no-repeat",
  };
};

const getThemeTextureVariantStyles = (texture?: string) => {
  if (texture !== "blood.svg") return [];

  return [
    {
      selector: "node[textureVariant = 1]",
      style: {
        "background-image": "url('/themes/blood-90.svg')",
      },
    },
    {
      selector: "node[textureVariant = 2]",
      style: {
        "background-image": "url('/themes/blood-180.svg')",
      },
    },
    {
      selector: "node[textureVariant = 3]",
      style: {
        "background-image": "url('/themes/blood-270.svg')",
      },
    },
  ];
};

const getFantasyNodeStyle = (
  template: StylingTemplate,
): Record<string, string | number | number[]> => {
  if (template.id !== "fantasy") return {};

  const borderWidth = template.graph.nodeBorderWidth ?? 1;

  return {
    shape: "polygon",
    "shape-polygon-points": [
      -0.82, -0.68, 0, -0.96, 0.82, -0.68, 0.72, 0.26, 0, 0.98, -0.72, 0.26,
    ],
    "background-fit": "cover",
    "background-clip": "node",
    "background-opacity": 0.5,
    "border-width": borderWidth,
    "border-color": template.tokens.primary,
    "border-opacity": 0.68,
  };
};

export const getBaseNodeStyles = (template: StylingTemplate): any[] => {
  const { tokens, graph } = template;
  const baseStyle: any[] = [
    {
      selector: "node",
      style: {
        // Force parchment-like background color for all nodes, matching theme surface/bg
        "background-color": tokens.surface || tokens.background,
        ...getThemeTextureStyle(tokens.texture),
        "border-width": graph.nodeBorderWidth + 2,
        "border-color": tokens.primary,
        width: 32,
        height: 32,
        shape: graph.nodeShape,
        label: (node: any) => {
          const l = node.data("label");
          if (l === null || l === undefined) return "";
          return node.data("isPast") ? `${l}*` : String(l);
        },
        color: tokens.text,
        "font-family": sanitizeFontForCytoscape(tokens.fontHeader),
        "font-size": 10,
        "min-zoomed-font-size": 8,
        "text-valign": "bottom",
        "text-margin-y": 8,
        "text-max-width": 80,
        "text-wrap": "wrap",
        opacity: 1,
        "text-opacity": 1,
        "transition-property": "opacity, text-opacity, width, height",
        "transition-duration": 200,
        ...getFantasyNodeStyle(template),
      },
    },
    ...getThemeTextureVariantStyles(tokens.texture),
    {
      selector: "node[weight <= 2]",
      style: {
        width: 40,
        height: 40,
      },
    },
    {
      selector: "node[weight >= 3][weight <= 11]",
      style: {
        width: 60,
        height: 60,
      },
    },
    {
      selector: "node[weight >= 12]",
      style: {
        width: 96,
        height: 96,
      },
    },
  ];

  return baseStyle;
};

export const getCategoryStyles = (
  template: StylingTemplate,
  categories: Category[],
): any[] => {
  const { graph } = template;
  const isFantasy = template.id === "fantasy";
  // Entity types are painted from theme-derived tones rather than the raw
  // category colour (issue #2680): the seed hue survives, but saturation and
  // lightness come from the active theme, so a mixed graph reads as one
  // palette instead of neon blue/orange/green blocks. The tone is already
  // blended against the theme surface, so it is applied at full opacity —
  // that is what makes the icon-vs-fill contrast the palette guarantees hold
  // on canvas.
  const palette = deriveEntityTypePalette(template, categories);
  const categoryStyles = categories.map((cat) => {
    const tone = palette[cat.id];
    return {
      selector: `node[type="${cat.id}"]`,
      style: {
        "border-color": tone?.border ?? cat.color,
        "border-width": isFantasy
          ? graph.nodeBorderWidth + 1
          : graph.nodeBorderWidth + 4,
        "background-color": tone?.fill ?? cat.color,
        "background-opacity": 1,
      },
    };
  });

  return categoryStyles;
};
