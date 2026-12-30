import type { LabGraph } from "./lab-graph";

/** From least to most prominent, which is also the order they are drawn in. */
export const EMPHASIS = {
  faded: 0,
  normal: 1,
  /** Two links away from the selection. */
  second: 2,
  /** Linked to the selection. */
  near: 3,
  selected: 4,
} as const;

export interface Focus {
  nodes: Uint8Array;
  edges: Uint8Array;
  /** Index of the node under the pointer, or -1. */
  hovered: number;
}

/**
 * How strongly to draw each node and edge, as the main graph does: a
 * selection keeps its neighbours, and their neighbours less so, and
 * everything else fades. Hovering changes nothing but the names.
 */
export function focusOn(
  graph: LabGraph,
  selected: ReadonlySet<number>,
  hovered = -1,
): Focus {
  const { faded, normal, second, near } = EMPHASIS;
  const rest = selected.size > 0 ? faded : normal;
  const nodes = new Uint8Array(graph.nodes.length).fill(rest);
  const edges = new Uint8Array(graph.links.length).fill(rest);
  if (selected.size === 0) return { nodes, edges, hovered };

  for (const i of selected) nodes[i] = near;
  const eachEdge = (visit: (e: number, a: number, b: number) => void) => {
    for (let e = 0; e < edges.length; e++)
      visit(e, graph.edges[e * 2], graph.edges[e * 2 + 1]);
  };
  eachEdge((e, a, b) => {
    if (!selected.has(a) && !selected.has(b)) return;
    edges[e] = near;
    nodes[a] = nodes[b] = near;
  });
  eachEdge((e, a, b) => {
    if ((nodes[a] === near) === (nodes[b] === near)) return;
    edges[e] = second;
    nodes[nodes[a] === near ? b : a] = second;
  });
  for (const i of selected) nodes[i] = EMPHASIS.selected;
  return { nodes, edges, hovered };
}
