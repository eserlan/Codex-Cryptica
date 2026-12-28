import type { LabGraph } from "./lab-graph";

export const EMPHASIS = { normal: 0, strong: 1, faded: 2 } as const;

export interface Focus {
  nodes: Uint8Array;
  edges: Uint8Array;
}

/**
 * How strongly to draw each node and edge. With a selection, its links stand
 * out and everything it is not linked to fades. Hovering only marks the node.
 */
export function focusOn(
  graph: LabGraph,
  selected: ReadonlySet<number>,
  hovered = -1,
): Focus {
  const rest = selected.size > 0 ? EMPHASIS.faded : EMPHASIS.normal;
  const nodes = new Uint8Array(graph.nodes.length).fill(rest);
  const edges = new Uint8Array(graph.links.length).fill(rest);
  for (let e = 0; e < edges.length && selected.size > 0; e++) {
    const a = graph.edges[e * 2];
    const b = graph.edges[e * 2 + 1];
    if (!selected.has(a) && !selected.has(b)) continue;
    edges[e] = EMPHASIS.strong;
    nodes[a] = EMPHASIS.normal;
    nodes[b] = EMPHASIS.normal;
  }
  for (const i of selected) nodes[i] = EMPHASIS.strong;
  if (hovered >= 0) nodes[hovered] = EMPHASIS.strong;
  return { nodes, edges };
}
