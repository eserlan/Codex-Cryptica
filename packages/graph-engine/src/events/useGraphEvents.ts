import { onNodeHover } from "./node-hover";
import type { Core, NodeSingular } from "cytoscape";
import {
  LABEL_CULLED_CLASS,
  setupLabelCollisionCulling,
} from "./label-culling";
import {
  applyDetailLevel,
  detailLevelForZoom,
  type DetailLevel,
} from "./zoom-detail";

export interface GraphEventHandlers {
  onNodeMouseOver?: (id: string, renderedPos: { x: number; y: number }) => void;
  onNodeMouseOut?: () => void;
  onNodeTap?: (id: string, node: NodeSingular) => void;
  onNodeDoubleTap?: (id: string, node: NodeSingular) => void;
  onEdgeTap?: (data: any) => void;
  onBackgroundTap?: () => void;
  onPositionChange?: (
    id: string,
    renderedPos: { x: number; y: number },
  ) => void;
  onViewportChange?: (id: string | null) => { x: number; y: number } | null;
}

export function setupGraphEvents(cy: Core, handlers: GraphEventHandlers) {
  const HOVER_DELAY = 800;
  let hoverTimeout: number | undefined;

  const stopNodeHover = onNodeHover(cy, {
    enter: (node) => {
      node.addClass?.("hovered");
      node.removeClass?.(LABEL_CULLED_CLASS);
      clearTimeout(hoverTimeout);
      hoverTimeout = window.setTimeout(() => {
        const renderedPos = node.renderedPosition();
        handlers.onNodeMouseOver?.(node.id(), renderedPos);
      }, HOVER_DELAY);
    },
    leave: (node) => {
      node.removeClass?.("hovered");
      clearTimeout(hoverTimeout);
      handlers.onNodeMouseOut?.();
    },
  });

  cy.on("mouseover", "edge", (evt: any) => {
    evt.target.addClass("hovered");
  });

  cy.on("mouseout", "edge", (evt: any) => {
    evt.target.removeClass("hovered");
  });

  cy.on("position", "node", (evt: any) => {
    const renderedPos = evt.target.renderedPosition();
    handlers.onPositionChange?.(evt.target.id(), renderedPos);
  });

  let lastLod: DetailLevel | null = null;

  const applyViewportPerformance = (notifyViewportChange: boolean) => {
    if (notifyViewportChange && handlers.onViewportChange) {
      handlers.onViewportChange(null);
    }

    if (
      typeof cy.zoom !== "function" ||
      typeof cy.batch !== "function" ||
      typeof cy.elements !== "function"
    ) {
      return;
    }

    // ⚡ LOD (Level of Detail) & Wheel Sensitivity Optimization
    const zoom = cy.zoom();

    // Dynamic wheel sensitivity scaling:
    // Zoomed out (e.g. 0.2) -> Higher sensitivity (up to 3.0) to stay responsive.
    // Zoomed in (e.g. 5.0) -> Lower sensitivity (down to 0.15) for precision.
    const dynamicSensitivity = Math.max(0.15, Math.min(3.0, 1.0 / zoom));
    if (typeof (cy as any).options === "function") {
      (cy as any).options({ wheelSensitivity: dynamicSensitivity });
    }

    const currentLod = detailLevelForZoom(zoom, lastLod);
    if (currentLod !== lastLod) {
      cy.batch(() => applyDetailLevel(cy.elements(), currentLod));
      lastLod = currentLod;
    }
  };

  cy.on("pan zoom", () => applyViewportPerformance(true));
  applyViewportPerformance(false);

  // The vault's elements usually arrive after this runs, and a later sync adds
  // more; tag them with the current level as they come, or they would render
  // at full detail until the next threshold crossing.
  const tagAdded = (evt: any) => {
    if (lastLod && lastLod !== "high") applyDetailLevel(evt.target, lastLod);
  };
  cy.on("add", tagAdded);

  cy.on("tap", "node", (evt: any) => {
    handlers.onNodeTap?.(evt.target.id(), evt.target);
  });

  cy.on("dblclick dbltap", "node", (evt: any) => {
    handlers.onNodeDoubleTap?.(evt.target.id(), evt.target);
  });

  cy.on("tap", "edge", (evt: any) => {
    handlers.onEdgeTap?.(evt.target.data());
  });

  cy.on("tap", (evt: any) => {
    if (evt.target === cy) {
      handlers.onBackgroundTap?.();
    }
  });

  const cleanupLabelCulling = setupLabelCollisionCulling(cy);

  return () => {
    clearTimeout(hoverTimeout);
    cleanupLabelCulling();
    stopNodeHover();
    cy.off("mouseover mouseout position pan zoom tap dblclick dbltap");
    // Only our own handler: the minimap listens to "add" as well.
    cy.off("add", tagAdded);
  };
}
