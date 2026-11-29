import type { AnimationOptions, Core, NodeCollection } from "cytoscape";

type UnderlayStyle = {
  "underlay-padding": number;
  "underlay-opacity": number;
};

function readUnderlay(
  node: NodeCollection,
  name: keyof UnderlayStyle,
  fallback: number,
) {
  const value = node.style(name);
  return value === undefined ? fallback : value;
}

function animateUnderlay(
  node: NodeCollection,
  style: UnderlayStyle,
  easing: AnimationOptions["easing"],
  complete: () => void,
) {
  node.animate({ style }, { duration: 250, easing, complete });
}

/**
 * Tracks the node carrying the selection pulse, so clearing it touches only
 * that node (plus anything still animating).
 *
 * The pulse is the only style bypass the graph view applies. Clearing it with
 * `cy.nodes().stop().removeStyle()` instead forced a style recompute of every
 * rendered node — over 300 ms at 500 nodes even with no bypass present, and
 * several seconds once styles were dirty — on every selection change.
 */
export class NodeHighlight {
  private nodeId: string | null = null;

  /** Records the node about to receive the pulse. */
  mark(nodeId: string): void {
    this.nodeId = nodeId;
  }

  /** Restores the stylesheet after both halves of the selection pulse. */
  pulse(cy: Core, node: NodeCollection, nodeId: string): void {
    this.clear(cy);
    this.mark(nodeId);
    const originalStyle = {
      "underlay-padding": readUnderlay(node, "underlay-padding", 8),
      "underlay-opacity": readUnderlay(node, "underlay-opacity", 0.3),
    };
    animateUnderlay(
      node,
      { "underlay-padding": 24, "underlay-opacity": 0.5 },
      "ease-out",
      () =>
        animateUnderlay(node, originalStyle, "ease-in", () =>
          node.removeStyle(),
        ),
    );
  }

  /** Stops running animations and clears the previous pulse's bypass styles. */
  clear(cy: Core): void {
    cy.nodes(":animated").stop();
    if (this.nodeId === null) return;
    const previous = cy.$id(this.nodeId);
    if (previous.length > 0) previous.stop().removeStyle();
    this.nodeId = null;
  }
}
