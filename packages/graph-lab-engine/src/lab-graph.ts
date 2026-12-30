/** What sets an entry apart in the main graph, under the names used there. */
export interface NodeMarks {
  status?: string;
  isImportant?: boolean;
  isRevealed?: boolean;
  isChatEnabled?: boolean;
  isPast?: boolean;
  textureVariant?: number;
}

export interface LabNode extends NodeMarks {
  id: string;
  label: string;
  type: string;
  /** Number of connections, when it differs from the links given. */
  weight?: number;
  image?: string;
  /** The part of the picture to keep in view. */
  imageFocus?: string;
  position?: { x: number; y: number };
}

export interface LabLink {
  source: string;
  target: string;
  type: string;
  label?: string;
}

/** A graph as flat arrays, indexed by the node's place in `nodes`. */
export interface LabGraph {
  nodes: LabNode[];
  /** The links behind `edges`, in the same order. */
  links: LabLink[];
  indexById: Map<string, number>;
  /** Two node indexes per edge. */
  edges: Uint32Array;
  /**
   * How far each link's control point sits to the side of the straight line,
   * so that several links between the same two nodes stay apart.
   */
  bends: Float32Array;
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

const BEND_STEP = 40;

/** The same spread the main graph gives links that join the same two nodes. */
function bendLinks(edges: Uint32Array): Float32Array {
  const bends = new Float32Array(edges.length / 2);
  const pairs = new Map<string, number[]>();
  for (let e = 0; e < bends.length; e++) {
    const a = edges[e * 2];
    const b = edges[e * 2 + 1];
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    const pair = pairs.get(key);
    if (pair) pair.push(e);
    else pairs.set(key, [e]);
  }
  for (const pair of pairs.values()) {
    pair.forEach((e, i) => {
      // Measured from the link's own direction, so reversed links swap sides.
      const side = edges[e * 2] < edges[e * 2 + 1] ? 1 : -1;
      bends[e] = (0.5 - pair.length / 2 + i) * BEND_STEP * side;
    });
  }
  return bends;
}

/**
 * Links to unknown nodes and links from a node to itself are left out, and
 * repeated links of the same type count once.
 */
export function buildLabGraph(nodes: LabNode[], links: LabLink[]): LabGraph {
  const indexById = new Map(nodes.map((node, i) => [node.id, i]));
  const seen = new Set<string>();
  const kept = links.filter(({ source, target, type }) => {
    if (source === target || !indexById.has(source) || !indexById.has(target))
      return false;
    const key = JSON.stringify([source, target, type]);
    return !seen.has(key) && seen.add(key);
  });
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
    bends: bendLinks(edges),
    degree,
    radius: degree.map((links, i) => radiusFor(nodes[i].weight ?? links)),
    start,
    byDegree: Uint32Array.from(nodes.keys()).sort(
      (a, b) => degree[b] - degree[a] || a - b,
    ),
  };
}
