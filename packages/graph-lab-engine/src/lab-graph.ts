export interface LabNode {
  id: string;
  label: string;
  type: string;
  image?: string;
  position?: { x: number; y: number };
}

export interface LabLink {
  source: string;
  target: string;
  type: string;
}

/** A graph as flat arrays, indexed by the node's place in `nodes`. */
export interface LabGraph {
  nodes: LabNode[];
  /** The links behind `edges`, in the same order. */
  links: LabLink[];
  indexById: Map<string, number>;
  /** Two node indexes per edge. */
  edges: Uint32Array;
  degree: Float32Array;
  radius: Float32Array;
  /** Starting x, y pairs. */
  start: Float32Array;
  /** Node indexes, most connected first. */
  byDegree: Uint32Array;
}

/** Half the widths the main graph uses for the same number of connections. */
function radiusFor(degree: number): number {
  if (degree >= 12) return 48;
  return degree >= 3 ? 30 : 20;
}

/** An even spiral, so that no two unplaced nodes start on the same spot. */
function spiral(i: number) {
  const distance = 45 * Math.sqrt(i + 0.5);
  const angle = i * Math.PI * (3 - Math.sqrt(5));
  return { x: distance * Math.cos(angle), y: distance * Math.sin(angle) };
}

/** Links to unknown nodes and links from a node to itself are left out. */
export function buildLabGraph(nodes: LabNode[], links: LabLink[]): LabGraph {
  const indexById = new Map(nodes.map((node, i) => [node.id, i]));
  const kept = links.filter(
    ({ source, target }) =>
      source !== target && indexById.has(source) && indexById.has(target),
  );
  const edges = new Uint32Array(kept.length * 2);
  const degree = new Float32Array(nodes.length);
  kept.forEach((link, e) => {
    const a = indexById.get(link.source)!;
    const b = indexById.get(link.target)!;
    edges[e * 2] = a;
    edges[e * 2 + 1] = b;
    degree[a]++;
    degree[b]++;
  });

  const start = new Float32Array(nodes.length * 2);
  const taken = new Set<string>();
  nodes.forEach((node, i) => {
    let at = node.position ?? spiral(i);
    const key = `${at.x},${at.y}`;
    // Nodes on exactly the same spot could never push each other apart.
    if (taken.has(key)) {
      const nudge = spiral(i);
      at = { x: at.x + nudge.x / 100, y: at.y + nudge.y / 100 };
    }
    taken.add(key);
    start[i * 2] = at.x;
    start[i * 2 + 1] = at.y;
  });

  return {
    nodes,
    links: kept,
    indexById,
    edges,
    degree,
    radius: degree.map(radiusFor),
    start,
    byDegree: Uint32Array.from(nodes.keys()).sort(
      (a, b) => degree[b] - degree[a] || a - b,
    ),
  };
}
