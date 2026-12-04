import type { Core } from "cytoscape";

const BOTTOM_STRIP = "fitBottomInset";
/** Up to this many nodes, their names are cheap enough to measure. */
const NAMED_FIT_NODE_LIMIT = 300;

/** Screen pixels at the bottom of the canvas that controls lie over. */
export function setFitBottomInset(cy: Core, pixels: number) {
  cy.scratch(BOTTOM_STRIP, pixels);
}

/**
 * The camera for a fit that keeps clear of the controls: Cytoscape's own `fit`
 * when nothing is reserved, otherwise a zoom and pan that leave the bottom strip
 * empty, which `fit` cannot express. Without `eles`, fits the nodes (with their
 * names on a small graph).
 */
export function fitCamera(cy: Core, padding: number, eles?: any): any {
  const target = eles ?? nodeFitBounds(cy);
  const plain = { fit: { eles: target, padding } };
  const strip: unknown = cy.scratch?.(BOTTOM_STRIP);
  if (typeof strip !== "number" || strip <= 0) return plain;

  // A collection is measured as it stands; plain bounds are the bare nodes.
  const bb =
    typeof target.boundingBox === "function"
      ? target.boundingBox()
      : namedNodeBounds(cy, target);
  const width = cy.width() - 2 * padding;
  const room = cy.height() - strip;
  const height = room - 2 * padding;
  if (!(bb.w > 0 && bb.h > 0 && width > 0 && height > 0)) return plain;

  const zoom = Math.min(
    cy.maxZoom(),
    Math.max(cy.minZoom(), Math.min(width / bb.w, height / bb.h)),
  );
  return {
    zoom,
    pan: {
      x: (cy.width() - zoom * (bb.x1 + bb.x2)) / 2,
      y: (room - zoom * (bb.y1 + bb.y2)) / 2,
    },
  };
}

/**
 * The nodes with room for their names. Only a small graph has its names
 * measured, and Cytoscape may not have measured them yet when a layout fits, so
 * one line below the lowest node is always allowed. The limit applies to the
 * visible fit target, since filters can hide most nodes in a large graph.
 */
function namedNodeBounds(cy: Core, bare: any) {
  const nodes: any = cy.nodes(":visible");
  const named =
    nodes.length <= NAMED_FIT_NODE_LIMIT ? nodes.boundingBox() : bare;
  const first = nodes[0];
  const line = first
    ? first.numericStyle("font-size") * 1.5 +
      Math.max(0, first.numericStyle("text-margin-y"))
    : 0;
  const y2 = Math.max(named.y2, bare.y2 + line);
  return { ...named, y2, h: y2 - named.y1 };
}

/** Fits at once, clear of any reserved bottom strip. */
export function applyFit(cy: Core, padding: number, eles?: any) {
  const camera = fitCamera(cy, padding, eles);
  if (camera.fit) cy.fit(camera.fit.eles, padding);
  else cy.viewport(camera);
}

/**
 * Extent to fit the view to: the nodes' own boxes, without label text, edge
 * curves, overlays or underlays. Cytoscape's default fit measures every
 * element's full bounds, which on first load means measuring every label and
 * edge: 3.1 s for a 1,625-node vault, repeated by each later fit. Labels are
 * not drawn when zoomed out that far and edges stay between their nodes, so
 * the padding passed with the fit covers the difference.
 */
export function nodeFitBounds(cy: Core): any {
  const nodes = cy.nodes();
  if (typeof nodes.boundingBox !== "function") return cy.elements();
  const bb = nodes.boundingBox({
    includeLabels: false,
    includeOverlays: false,
    includeUnderlays: false,
    includeOutlines: false,
  } as any);
  // Nothing displayed (all filtered out): fall back to Cytoscape's own fit.
  return bb && bb.w > 0 && bb.h > 0 ? bb : cy.elements();
}
