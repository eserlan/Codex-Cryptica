/**
 * Vertex-disjoint route independence checks for AdventureScenarioGraph.
 */

import type { AdventureEdgeType } from "./adventure-graph-types";
import type {
  AdventureScenarioEdge,
  AdventureScenarioGraph,
} from "./adventure-scenario-graph";

type FlowEdge = { to: string; rev: number; cap: number };

function buildProgAdjacency(
  edges: readonly AdventureScenarioEdge[],
  progressionEdges: ReadonlySet<AdventureEdgeType>,
): Map<string, string[]> {
  const progAdj = new Map<string, string[]>();
  for (const e of edges) {
    if (!progressionEdges.has(e.type)) continue;
    const list = progAdj.get(e.from) ?? [];
    list.push(e.to);
    progAdj.set(e.from, list);
  }
  return progAdj;
}

function collectLocationsFromRoot(
  root: string,
  progAdj: Map<string, string[]>,
  locIds: ReadonlySet<string>,
  nonLocIds: ReadonlySet<string>,
): Set<string> {
  const targets = new Set<string>();
  const seenNonLoc = new Set<string>();
  const queue = [root];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of progAdj.get(cur) ?? []) {
      if (locIds.has(next)) {
        if (next !== root) targets.add(next);
      } else if (nonLocIds.has(next) && !seenNonLoc.has(next)) {
        seenNonLoc.add(next);
        queue.push(next);
      }
    }
  }
  return targets;
}

/**
 * Collapse non-location intermediaries (`clue`, `npc`) into direct
 * location-to-location progression edges so multiple clues at one site
 * cannot fake independent routes.
 */
export function buildLocationRouteAdjacency(
  graph: AdventureScenarioGraph,
  situationId: string | undefined,
  progressionEdges: ReadonlySet<AdventureEdgeType>,
): Map<string, Set<string>> {
  const progAdj = buildProgAdjacency(graph.edges, progressionEdges);
  const locIds = new Set(
    graph.nodes.filter((n) => n.kind === "location").map((n) => n.id),
  );
  const nonLocIds = new Set(
    graph.nodes
      .filter((n) => n.kind !== "location" && n.kind !== "situation")
      .map((n) => n.id),
  );
  const roots = situationId ? [situationId, ...locIds] : [...locIds];
  const locAdj = new Map<string, Set<string>>();
  for (const root of roots) {
    locAdj.set(
      root,
      collectLocationsFromRoot(root, progAdj, locIds, nonLocIds),
    );
  }
  return locAdj;
}

function addFlowEdge(
  net: Map<string, FlowEdge[]>,
  from: string,
  to: string,
  cap: number,
): void {
  const fwd = net.get(from) ?? [];
  const rev = net.get(to) ?? [];
  fwd.push({ to, rev: rev.length, cap });
  rev.push({ to: from, rev: fwd.length - 1, cap: 0 });
  net.set(from, fwd);
  net.set(to, rev);
}

function buildSplitFlowNetwork(
  locAdj: Map<string, Set<string>>,
  sourceId: string,
  targetId: string,
): Map<string, FlowEdge[]> {
  const net = new Map<string, FlowEdge[]>();
  for (const id of locAdj.keys()) {
    if (id !== sourceId && id !== targetId) {
      addFlowEdge(net, `${id}:in`, `${id}:out`, 1);
    }
  }
  for (const [u, nexts] of locAdj.entries()) {
    if (u === targetId) continue;
    for (const v of nexts) {
      if (v !== sourceId) addFlowEdge(net, `${u}:out`, `${v}:in`, 1);
    }
  }
  return net;
}

function findAugmentingPath(
  net: Map<string, FlowEdge[]>,
  source: string,
  sink: string,
): Map<string, { node: string; idx: number }> | null {
  const parent = new Map<string, { node: string; idx: number }>();
  const visited = new Set<string>([source]);
  const queue = [source];
  while (queue.length > 0 && !visited.has(sink)) {
    const cur = queue.shift()!;
    const edges = net.get(cur) ?? [];
    for (let i = 0; i < edges.length; i++) {
      const edge = edges[i]!;
      if (edge.cap > 0 && !visited.has(edge.to)) {
        visited.add(edge.to);
        parent.set(edge.to, { node: cur, idx: i });
        queue.push(edge.to);
      }
    }
  }
  return visited.has(sink) ? parent : null;
}

/**
 * Count internally node-disjoint progression routes from `sourceId` to
 * `targetId` (capped at `maxRequired`, defaulting to 2).
 */
export function countIndependentCrucibleRoutes(
  locAdj: Map<string, Set<string>>,
  sourceId: string | undefined,
  targetId: string,
  maxRequired = 2,
): number {
  if (!sourceId || sourceId === targetId) return 0;
  const net = buildSplitFlowNetwork(locAdj, sourceId, targetId);
  const source = `${sourceId}:out`;
  const sink = `${targetId}:in`;
  let flow = 0;
  while (flow < maxRequired) {
    const parent = findAugmentingPath(net, source, sink);
    if (!parent) break;
    for (let v = sink; v !== source;) {
      const p = parent.get(v)!;
      const e = net.get(p.node)![p.idx]!;
      e.cap -= 1;
      net.get(v)![e.rev]!.cap += 1;
      v = p.node;
    }
    flow++;
  }
  return flow;
}
