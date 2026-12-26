/**
 * Shape fingerprints (#6119): a small record of what a skeleton's links look
 * like, ignoring ids, costs and prose. Each shape on the menu states what its
 * fingerprint must satisfy, so a skeleton that declares "loop" but is a line
 * is caught before any prose is written.
 *
 * A fingerprint depends only on the links and clues' keys, never on a seed.
 */

import {
  entryNode,
  independentRoutesIntoClimax,
  locationNodes,
  undirectedNeighbours,
} from "./adventure-skeleton-graph";
import type {
  Skeleton,
  SkeletonProblem,
  SkeletonShapeId,
} from "./adventure-skeleton";

export type LockPosition =
  | "none"
  /** A locked link leaves the entry. */
  | "front-door"
  /** A locked link goes straight into the climax. */
  | "last-door"
  /** A locked link ends at a place that links into the climax. */
  | "near-climax"
  | "far";

export interface ShapeFingerprint {
  /** Independent cycles among the two-way links (0 means no ring to travel round). */
  cycles: number;
  /** Every place has exactly two two-way neighbours in one ring. */
  twoWayRing: boolean;
  /** The most neighbours any place has. */
  maxDegree: number;
  /** The most two-way neighbours any place has. */
  maxTwoWayDegree: number;
  /** Independent ways into the climax, up to 4. */
  lanes: number;
  lock: LockPosition;
  /** How many links are locked. */
  locks: number;
  /** Share of links that are two-way, in whole percent. */
  twoWayShare: number;
  /** Hops in the longest chain of one-way links. */
  longestChain: number;
}

/** Minimum independent climax routes promised by the route-variety contract. */
export function requiredClimaxRoutes(
  shape: SkeletonShapeId,
  places: number,
): number {
  if (shape === "siege") return places >= 5 ? 4 : places >= 4 ? 3 : 2;
  if (shape === "clue-web" && places >= 5) return 3;
  return 2;
}

const LANE_CAP = 4;

const maxSize = (m: Map<string, Set<string>>) =>
  Math.max(0, ...[...m.values()].map((v) => v.size));

/** Edges − places + separate pieces: the number of independent cycles. */
function cyclomatic(adj: Map<string, Set<string>>): number {
  const seen = new Set<string>();
  let edges = 0;
  let pieces = 0;
  for (const [id, set] of adj) {
    edges += set.size;
    if (seen.has(id)) continue;
    pieces++;
    const queue = [id];
    seen.add(id);
    while (queue.length > 0) {
      for (const next of adj.get(queue.shift()!) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
  }
  return edges / 2 - adj.size + pieces;
}

function longestOneWayChain(s: Skeleton): number {
  const next = new Map<string, string[]>();
  for (const l of s.links) {
    if (!l.twoWay) next.set(l.from, [...(next.get(l.from) ?? []), l.to]);
  }
  const walk = (id: string, seen: Set<string>): number =>
    Math.max(
      0,
      ...(next.get(id) ?? [])
        .filter((to) => !seen.has(to))
        .map((to) => 1 + walk(to, new Set(seen).add(to))),
    );
  return Math.max(
    0,
    ...locationNodes(s).map((n) => walk(n.id, new Set([n.id]))),
  );
}

function lockPosition(s: Skeleton): LockPosition {
  const gated = s.links.filter((l) => l.gatedBy);
  const entry = entryNode(s)?.id;
  const climax = s.climax.at;
  if (gated.length === 0) return "none";
  if (gated.some((l) => l.from === entry)) return "front-door";
  if (gated.some((l) => l.to === climax)) return "last-door";
  const intoClimax = new Set(
    s.links.flatMap((l) => (l.to === climax ? [l.from] : [])),
  );
  return gated.some((l) => intoClimax.has(l.to)) ? "near-climax" : "far";
}

export function shapeFingerprint(s: Skeleton): ShapeFingerprint {
  const twoWay = s.links.filter((l) => l.twoWay);
  const twoWayAdj = undirectedNeighbours(s, (l) => l.twoWay === true);
  const cycles = cyclomatic(twoWayAdj);
  return {
    cycles,
    twoWayRing:
      cycles === 1 &&
      locationNodes(s).length >= 3 &&
      twoWayAdj.size === locationNodes(s).length &&
      [...twoWayAdj.values()].every((neighbours) => neighbours.size === 2),
    maxDegree: maxSize(undirectedNeighbours(s)),
    maxTwoWayDegree: maxSize(undirectedNeighbours(s, (l) => l.twoWay === true)),
    lanes: independentRoutesIntoClimax(s, LANE_CAP),
    lock: lockPosition(s),
    locks: s.links.filter((l) => l.gatedBy).length,
    twoWayShare:
      s.links.length === 0
        ? 0
        : Math.round((100 * twoWay.length) / s.links.length),
    longestChain: longestOneWayChain(s),
  };
}

interface ShapeRule {
  /** Plain words for the model and for problem messages. */
  needs: string;
  matches: (fp: ShapeFingerprint, places: number) => boolean;
}

/**
 * What each shape's fingerprint must satisfy. At every size of four or more
 * places the rules are disjoint, so a skeleton matches one shape at most. With
 * three places the links form a triangle and two pairs cannot be told apart
 * by links alone: race and siege (no locks, all one-way), and funnel and
 * layered descent (all one-way, the last link locked).
 */
export const SHAPE_RULES: Record<SkeletonShapeId, ShapeRule> = {
  loop: {
    needs:
      "a ring of two-way links that the party can travel all the way round",
    matches: (fp) => fp.twoWayRing && fp.twoWayShare >= 75,
  },
  "hub-and-spokes": {
    needs:
      "two-way links between the hub and its spokes, and a locked link from the hub to the objective",
    matches: (fp, n) =>
      fp.cycles === 0 &&
      fp.lock === "last-door" &&
      fp.twoWayShare >= 25 &&
      fp.maxTwoWayDegree >= (n >= 4 ? 2 : 1),
  },
  heist: {
    needs:
      "a locked front way that leaves the entry, and a longer back way that is not locked",
    matches: (fp) => fp.lock === "front-door" && fp.lanes >= 2,
  },
  "clue-web": {
    needs:
      "several two-way links between the middle places, two or more routes, and no locks",
    matches: (fp, n) =>
      fp.lock === "none" &&
      fp.lanes >= requiredClimaxRoutes("clue-web", n) &&
      fp.maxTwoWayDegree >= 1 &&
      fp.twoWayShare >= 15 &&
      // A web is never a single ring, so it cannot also be a loop. No upper
      // limit on two-way links: a web whose every link is two-way is still a web.
      !fp.twoWayRing,
  },
  race: {
    needs:
      "one-way links only, no locks, a short direct route beside a long chain of places",
    matches: (fp, n) =>
      fp.lock === "none" &&
      fp.twoWayShare === 0 &&
      fp.lanes >= 2 &&
      fp.longestChain >= n - 1,
  },
  siege: {
    needs:
      "one-way links only, no locks, and several separate approaches that each lead straight to the objective",
    matches: (fp, n) =>
      fp.lock === "none" &&
      fp.twoWayShare === 0 &&
      fp.lanes >= requiredClimaxRoutes("siege", n) &&
      fp.longestChain <= 2,
  },
  funnel: {
    needs:
      "one-way links only, wide at the start and narrowing, with the last approach into the objective locked",
    matches: (fp) =>
      fp.lock === "last-door" && fp.twoWayShare === 0 && fp.cycles === 0,
  },
  "layered-descent": {
    needs:
      "one-way links only, each level leading deeper with shafts that skip a level, and a lock near the bottom",
    matches: (fp, n) =>
      fp.twoWayShare === 0 &&
      (fp.lock === "near-climax" || (n === 3 && fp.lock === "last-door")),
  },
};

export const matchesShape = (
  shape: SkeletonShapeId,
  fp: ShapeFingerprint,
  places: number,
): boolean => SHAPE_RULES[shape].matches(fp, places);

/** Every shape whose rule the fingerprint satisfies. */
export function matchingShapes(
  fp: ShapeFingerprint,
  places: number,
): SkeletonShapeId[] {
  return (Object.keys(SHAPE_RULES) as SkeletonShapeId[]).filter((id) =>
    matchesShape(id, fp, places),
  );
}

/** A `shape-mismatch` problem when the links do not fit the declared shape. */
export function shapeMismatchProblems(s: Skeleton): SkeletonProblem[] {
  const places = locationNodes(s).length;
  // A shortcut closed later is judged as the shape drew it: open.
  const drawn = {
    ...s,
    links: s.links.map((l) =>
      l.closedShortcut ? { ...l, gatedBy: undefined } : l,
    ),
  };
  return matchesShape(s.shape, shapeFingerprint(drawn), places)
    ? []
    : [
        {
          code: "shape-mismatch",
          message: `the links do not make a ${s.shape} shape, which needs ${SHAPE_RULES[s.shape].needs}`,
        },
      ];
}
