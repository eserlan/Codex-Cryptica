import type { StylingTemplate } from "schema";
import { getPortraitStyle } from "./graph-image-styles";

export const getSourceSelectionStyle = (template: StylingTemplate) => {
  const { tokens, graph } = template;
  return {
    selector: ".selected-source",
    style: {
      "border-width": graph.nodeBorderWidth + 4,
      "border-color": "#facc15", // Keep yellow for functional clarity
      "background-color": tokens.surface,
    },
  };
};

export const getFocusStyles = (): any[] => [
  {
    selector: ".dimmed",
    style: {
      opacity: 0.08,
      events: "no",
    },
  },
  {
    // When an entity is selected, retain labels for its immediate
    // neighbourhood and remove the dimmed background labels. This avoids
    // labels competing with the entity-detail panel without trying to route
    // canvas text around a DOM overlay.
    selector: "node.dimmed",
    style: {
      label: "",
    },
  },
  {
    selector: "edge.dimmed",
    style: {
      label: "",
    },
  },
  {
    selector: ".neighborhood",
    style: {
      opacity: 0.75,
      "text-opacity": 0.75,
      "z-index": 100,
    },
  },
  {
    selector: ".secondary-neighborhood",
    style: {
      opacity: 0.5,
      "text-opacity": 0.5,
      "z-index": 50,
    },
  },
];

export const getImportantStyles = (template: StylingTemplate): any[] => {
  const { graph } = template;
  const isFantasy = template.id === "fantasy";
  const importantStyles: any[] = [
    {
      selector: "node[isImportant]",
      style: {
        "border-color": "#8b5cf6",
        "border-width": isFantasy
          ? graph.nodeBorderWidth + 5
          : graph.nodeBorderWidth + 14,
        "border-style": "double",
        "underlay-color": "#8b5cf6",
        "underlay-opacity": 0.35,
        "underlay-padding": isFantasy ? 24 : 30,
        "underlay-shape": isFantasy ? "polygon" : graph.nodeShape,
        "font-weight": "bold",
        "font-size": 12,
        "text-border-color": "#8b5cf6",
        "text-border-width": 1.5,
        "text-border-opacity": 0.5,
      },
    },
  ];

  return importantStyles;
};

export const getRevealedStyles = (
  template: StylingTemplate,
  showImages: boolean,
): any[] => {
  const { graph } = template;
  const isFantasy = template.id === "fantasy";
  // Revealed styles come after category borders
  const revealedStyles: any[] = [
    // Reset opacity for image nodes — categoryStyles sets 0.4 which would bleed through portraits
    ...(showImages
      ? [
          {
            selector: "node[resolvedImage][resolvedImage != 'none']",
            style: { "background-opacity": 1 },
          },
        ]
      : []),
    {
      selector: "node[isRevealed]",
      style: {
        "border-width": isFantasy
          ? graph.nodeBorderWidth + 2
          : graph.nodeBorderWidth + 10,
        "background-clip": isFantasy ? "node" : "none",
        "overlay-opacity": 0,
      },
    },
  ];

  if (showImages) {
    revealedStyles.push({
      selector: "node[isRevealed][resolvedImage][resolvedImage != 'none']",
      style: {
        ...getPortraitStyle(),
        "border-width": isFantasy
          ? graph.nodeBorderWidth + 2
          : graph.nodeBorderWidth + 10,
      },
    });
  }

  return revealedStyles;
};

export const getSelectionStyles = (template: StylingTemplate): any[] => {
  const { tokens, graph } = template;
  const isFantasy = template.id === "fantasy";
  // Selection styles MUST come last to ensure they override EVERYTHING
  // (category colors, revealed borders, and focus-mode opacities)
  const selectionStyles: any[] = [
    {
      selector: "node[isPendingLayout], edge[isPendingLayout]",
      style: {
        opacity: 0,
        events: "no",
      },
    },
    {
      selector: ".pending-layout",
      style: {
        opacity: 0,
        events: "no",
      },
    },
    {
      selector: "node[status = 'draft']",
      style: {
        "border-style": isFantasy ? "dashed" : "solid",
        "border-dash-pattern": [4, 2],
        "underlay-color": "#2dd4bf", // Teal glow for AI discovery
        "underlay-padding": 12,
        "underlay-opacity": 0.25,
        "underlay-shape": isFantasy ? "polygon" : graph.nodeShape,
      },
    },
    {
      selector: "node:selected",
      style: {
        "background-color": tokens.surface,
        "background-opacity": 1,
        "border-color": tokens.primary,
        "border-width": graph.nodeBorderWidth + 4,
        color: tokens.text,
        opacity: 1,
        "text-opacity": 1,
        "text-outline-color": tokens.background,
        "text-outline-width": 2,
        "underlay-color": tokens.primary,
        "underlay-padding": 8,
        "underlay-opacity": isFantasy ? 0 : 0.3,
        "underlay-shape": isFantasy ? "polygon" : graph.nodeShape,
        "z-index": 1000,
      },
    },
    {
      selector: "edge:selected",
      style: {
        "line-color": tokens.primary,
        "target-arrow-color": tokens.primary,
        width: 2,
        opacity: 1,
        "text-opacity": 1,
      },
    },
  ];

  return selectionStyles;
};
