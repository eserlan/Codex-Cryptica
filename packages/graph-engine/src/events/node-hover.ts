import type { Core, EventObject, NodeSingular } from "cytoscape";

/** The browser's own event; absent when Cytoscape events are made in code. */
type PointerDetails = Partial<MouseEvent> & {
  sourceCapabilities?: { firesTouchEvents?: boolean } | null;
};

const detailsOf = (evt: EventObject): PointerDetails =>
  (evt.originalEvent as PointerDetails | undefined) ?? {};

/**
 * Reports when the mouse starts and stops pointing at a node.
 *
 * Cytoscape only reports the end when the mouse moves on to another part of
 * the graph. A touch, or a mouse that leaves the graph straight from a node,
 * would keep the hover going for good, so both end it here. Mouse events that
 * a browser makes up after a touch don't start one.
 */
export function onNodeHover(
  cy: Core,
  {
    enter,
    leave,
  }: {
    enter: (node: NodeSingular) => void;
    leave: (node: NodeSingular) => void;
  },
): () => void {
  let hovered: NodeSingular | null = null;

  const end = () => {
    if (!hovered) return;
    const node = hovered;
    hovered = null;
    leave(node);
  };
  const start = (evt: EventObject) => {
    if (detailsOf(evt).sourceCapabilities?.firesTouchEvents) return;
    const node = evt.target as NodeSingular;
    if (hovered?.id() === node.id()) return;
    end();
    hovered = node;
    enter(node);
  };
  // Coming back to the node the mouse left from gives no new "mouseover".
  const onMove = (evt: EventObject) => {
    if (!hovered && !detailsOf(evt).buttons) start(evt);
  };
  const onLeaveGraph = (evt: EventObject) => {
    if (evt.target !== cy) return;
    const next = detailsOf(evt).relatedTarget as Node | null | undefined;
    if (!next || !cy.container()?.contains(next)) end();
  };

  cy.on("mouseover", "node", start);
  cy.on("mousemove", "node", onMove);
  cy.on("mouseout", "node", end);
  cy.on("mouseout", onLeaveGraph);
  cy.on("touchstart", end);

  return () => {
    cy.off("mouseover", "node", start);
    cy.off("mousemove", "node", onMove);
    cy.off("mouseout", "node", end);
    cy.off("mouseout", onLeaveGraph);
    cy.off("touchstart", end);
  };
}
