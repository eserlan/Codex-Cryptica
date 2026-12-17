/**
 * Playability Invariant Analyzer for AdventureScenarioGraph (Phase 1).
 */

import { normName } from "../adventure-name";
import type { AdventureEdgeType } from "./adventure-graph-types";
import type { AdventureScaleProfile } from "./adventure-scale";
import {
  buildLocationRouteAdjacency,
  countIndependentCrucibleRoutes,
} from "./adventure-route-independence";
import type {
  AdventureScenarioEdge,
  AdventureScenarioGraph,
  AdventureScenarioNode,
  ScenarioGraphAnalysis,
} from "./adventure-scenario-graph";

const PROGRESSION_EDGES = new Set<AdventureEdgeType>([
  "leads_to",
  "holds_clue",
  "resolves_to",
]);

function bfsSkippingNode(
  edges: readonly AdventureScenarioEdge[],
  startId: string | undefined,
  skipNodeId: string,
): Set<string> {
  const reached = new Set<string>(startId ? [startId] : []);
  const queue = startId ? [startId] : [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const e of edges) {
      if (
        e.from === cur &&
        e.to !== skipNodeId &&
        PROGRESSION_EDGES.has(e.type) &&
        !reached.has(e.to)
      ) {
        reached.add(e.to);
        queue.push(e.to);
      }
    }
  }
  return reached;
}

function buildRequiresMap(
  nodes: readonly AdventureScenarioNode[],
  edges: readonly AdventureScenarioEdge[],
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const addReq = (fromId: string, toId: string) => {
    const list = map.get(fromId) ?? [];
    if (!list.includes(toId)) {
      list.push(toId);
      map.set(fromId, list);
    }
  };
  for (const e of edges) {
    if (e.type !== "requires") continue;
    addReq(e.from, e.to);
  }
  const npcNodes = nodes.filter((n) => n.kind === "npc");
  for (const loc of nodes) {
    if (loc.kind !== "location" || !loc.gatedBy?.trim()) continue;
    const gateNorm = normName(loc.gatedBy);
    for (const npc of npcNodes) {
      if (gateNorm && gateNorm === normName(npc.title)) {
        addReq(loc.id, npc.id);
      }
    }
  }
  return map;
}

function canAdvanceEdge(
  e: AdventureScenarioEdge,
  visited: Set<string>,
  nodeMap: Map<string, AdventureScenarioNode>,
  requiresByNode: Map<string, string[]>,
): boolean {
  if (!visited.has(e.from) || visited.has(e.to)) return false;
  if (e.type === "threatens") return nodeMap.get(e.to)?.kind === "threat";
  if (!PROGRESSION_EDGES.has(e.type)) return false;
  const target = nodeMap.get(e.to);
  if (!target) return false;
  const reqs = requiresByNode.get(e.to) ?? [];
  const gated = Boolean(target.gatedBy?.trim()) || reqs.length > 0;
  return !gated || reqs.some((reqId) => visited.has(reqId));
}

function computeFixedPointReachability(
  graph: AdventureScenarioGraph,
  situationId: string | undefined,
  nodeMap: Map<string, AdventureScenarioNode>,
  requiresByNode: Map<string, string[]>,
): Set<string> {
  const visited = new Set<string>(situationId ? [situationId] : []);
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of graph.edges) {
      if (canAdvanceEdge(e, visited, nodeMap, requiresByNode)) {
        visited.add(e.to);
        changed = true;
      }
    }
  }
  return visited;
}

function collectSoftlockCycles(
  graph: AdventureScenarioGraph,
  situationId: string | undefined,
  nodeMap: Map<string, AdventureScenarioNode>,
  requiresByNode: Map<string, string[]>,
  visited: Set<string>,
  hard: string[],
): ScenarioGraphAnalysis["softlockCycles"] {
  const cycles: ScenarioGraphAnalysis["softlockCycles"] = [];
  for (const [locId, reqs] of requiresByNode.entries()) {
    const loc = nodeMap.get(locId);
    if (!loc) continue;
    const withoutLoc = bfsSkippingNode(graph.edges, situationId, locId);
    if (reqs.some((reqId) => withoutLoc.has(reqId) && visited.has(reqId))) {
      continue;
    }
    for (const reqId of reqs) {
      if (withoutLoc.has(reqId) && visited.has(reqId)) continue;
      const blockerTitle = nodeMap.get(reqId)?.title ?? reqId;
      cycles.push({
        locationId: locId,
        locationTitle: loc.title,
        blockerTitle,
      });
      hard.push(
        `Key-behind-lock softlock: "${loc.title}" requires "${blockerTitle}", which cannot be reached without entering "${loc.title}".`,
      );
    }
  }
  return cycles;
}

function findChokepointLocations(
  edges: readonly AdventureScenarioEdge[],
  situationId: string | undefined,
  locationNodes: readonly AdventureScenarioNode[],
  crucibleLocationIds: readonly string[],
  entryCount: number,
  baselineReached: Set<string>,
): string[] {
  const chokepoints: string[] = [];
  for (const candidate of locationNodes) {
    if (crucibleLocationIds.includes(candidate.id)) continue;
    if (candidate.isEntry && entryCount === 1) continue;
    const reached = bfsSkippingNode(edges, situationId, candidate.id);
    if (
      crucibleLocationIds.some(
        (cId) => baselineReached.has(cId) && !reached.has(cId),
      )
    ) {
      chokepoints.push(candidate.id);
    }
  }
  return chokepoints;
}

function resolveRouteSourceId(
  locAdj: Map<string, Set<string>>,
  situationId: string | undefined,
  entryLocationIds: readonly string[],
): string | undefined {
  if (entryLocationIds.length !== 1 || !situationId) return situationId;
  const targets = locAdj.get(situationId);
  return targets?.size === 1 && targets.has(entryLocationIds[0]!)
    ? entryLocationIds[0]!
    : situationId;
}

function pushCrucibleRouteFindings(
  crucibleLocationIds: readonly string[],
  baselineReached: Set<string>,
  locAdj: Map<string, Set<string>>,
  sourceId: string | undefined,
  nodeMap: Map<string, AdventureScenarioNode>,
  hard: string[],
): void {
  for (const cId of crucibleLocationIds) {
    if (!baselineReached.has(cId)) continue;
    if (countIndependentCrucibleRoutes(locAdj, sourceId, cId) < 2) {
      const title = nodeMap.get(cId)?.title ?? cId;
      hard.push(
        `Crucible location "${title}" relies on a single independent route; add an alternate route or second location opening "${title}".`,
      );
    }
  }
}

function pushChokepointFindings(
  chokepointLocationIds: readonly string[],
  nodeMap: Map<string, AdventureScenarioNode>,
  hard: string[],
): void {
  for (const chokeId of chokepointLocationIds) {
    const chokeTitle = nodeMap.get(chokeId)?.title ?? chokeId;
    hard.push(
      `Location "${chokeTitle}" is a single-point-of-failure chokepoint to a Crucible location; add an alternate route bypassing "${chokeTitle}".`,
    );
  }
}

function checkCrucibleRedundancy(
  graph: AdventureScenarioGraph,
  situationId: string | undefined,
  locationNodes: readonly AdventureScenarioNode[],
  entryLocationIds: readonly string[],
  nodeMap: Map<string, AdventureScenarioNode>,
  hard: string[],
): { crucibleLocationIds: string[]; chokepointLocationIds: string[] } {
  const crucibleLocationIds = locationNodes
    .filter((l) => l.tier === "crucible" || l.isCrucible)
    .map((l) => l.id);
  if (locationNodes.length < 3 || crucibleLocationIds.length === 0) {
    return { crucibleLocationIds, chokepointLocationIds: [] };
  }
  const baselineReached = bfsSkippingNode(graph.edges, situationId, "");
  const locAdj = buildLocationRouteAdjacency(
    graph,
    situationId,
    PROGRESSION_EDGES,
  );
  const sourceId = resolveRouteSourceId(locAdj, situationId, entryLocationIds);
  pushCrucibleRouteFindings(
    crucibleLocationIds,
    baselineReached,
    locAdj,
    sourceId,
    nodeMap,
    hard,
  );
  const chokepointLocationIds = findChokepointLocations(
    graph.edges,
    situationId,
    locationNodes,
    crucibleLocationIds,
    entryLocationIds.length,
    baselineReached,
  );
  pushChokepointFindings(chokepointLocationIds, nodeMap, hard);
  return { crucibleLocationIds, chokepointLocationIds };
}

function exploreComponent(
  start: string,
  adj: Map<string, Set<string>>,
  seen: Set<string>,
): number {
  let size = 0;
  const stack = [start];
  seen.add(start);
  while (stack.length > 0) {
    const cur = stack.pop()!;
    size++;
    for (const next of adj.get(cur) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return size;
}

function buildOpposesAdjacency(edges: readonly AdventureScenarioEdge[]) {
  const adj = new Map<string, Set<string>>();
  let opposesEdgesCount = 0;
  for (const e of edges) {
    if (e.type !== "opposes") continue;
    opposesEdgesCount++;
    if (!adj.has(e.from)) adj.set(e.from, new Set());
    if (!adj.has(e.to)) adj.set(e.to, new Set());
    adj.get(e.from)!.add(e.to);
    adj.get(e.to)!.add(e.from);
  }
  const seen = new Set<string>();
  let hasTriangleOrChain = false;
  for (const id of adj.keys()) {
    if (!seen.has(id) && exploreComponent(id, adj, seen) >= 3) {
      hasTriangleOrChain = true;
      break;
    }
  }
  return { opposesEdgesCount, hasTriangleOrChain };
}

export interface ScenarioGraphAnalysisOptions {
  /** Whether insufficient NPC agendas or missing opposition-web edges fail as hard errors (default true). */
  requireOppositionWeb?: boolean;
}

function analyzeOppositionWeb(
  edges: readonly AdventureScenarioEdge[],
  npcNodes: readonly AdventureScenarioNode[],
  scaleProfile: AdventureScaleProfile | undefined,
  bucket: string[],
) {
  const distinctAgendas = [
    ...new Set(
      npcNodes
        .map((n) => n.agenda?.trim().toLowerCase())
        .filter((a): a is string => Boolean(a)),
    ),
  ];
  const minAgendas = scaleProfile?.minDistinctAgendas ?? 2;
  if (npcNodes.length >= minAgendas && distinctAgendas.length < minAgendas) {
    bucket.push(
      `Only ${distinctAgendas.length} distinct NPC/faction agendas found; establish at least ${minAgendas} competing agendas.`,
    );
  }
  const { opposesEdgesCount, hasTriangleOrChain } =
    buildOpposesAdjacency(edges);
  const needsThreeWeb = Boolean(
    scaleProfile && scaleProfile.id !== "one-shot" && npcNodes.length >= 3,
  );
  if (needsThreeWeb && !hasTriangleOrChain) {
    bucket.push(
      `Scale "${scaleProfile!.label}" needs a 3-actor faction opposition web ("opposes" links connecting at least 3 actors).`,
    );
  } else if (npcNodes.length >= 2 && opposesEdgesCount === 0) {
    bucket.push(
      `Add at least one "opposes" relationship between competing NPCs or factions.`,
    );
  }
  return { distinctAgendas, opposesEdgesCount, hasTriangleOrChain };
}

/**
 * Analyze scenario graph playability invariants.
 */
export function analyzeScenarioGraph(
  graph: AdventureScenarioGraph,
  scaleProfile?: AdventureScaleProfile,
  options: ScenarioGraphAnalysisOptions = {},
): ScenarioGraphAnalysis {
  const hard: string[] = [];
  const soft: string[] = [];
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const situation = graph.nodes.find((n) => n.kind === "situation");
  if (!situation) hard.push("Scenario graph is missing a root situation node.");

  const locationNodes = graph.nodes.filter((n) => n.kind === "location");
  const npcNodes = graph.nodes.filter((n) => n.kind === "npc");
  const requiresByNode = buildRequiresMap(graph.nodes, graph.edges);
  const entryLocationIds = locationNodes
    .filter(
      (l) =>
        l.isEntry ||
        l.tier === "entry" ||
        graph.edges.some(
          (e) =>
            e.from === situation?.id && e.to === l.id && e.type === "leads_to",
        ),
    )
    .map((l) => l.id);

  const hasUnlockedEntry = entryLocationIds.some((id) => {
    const node = nodeMap.get(id);
    return (
      node && !node.gatedBy?.trim() && !(requiresByNode.get(id)?.length ?? 0)
    );
  });
  if (locationNodes.length > 0 && !hasUnlockedEntry) {
    hard.push(
      "No unlocked entry location is reachable from the initial situation.",
    );
  }

  const visited = computeFixedPointReachability(
    graph,
    situation?.id,
    nodeMap,
    requiresByNode,
  );
  const unreachableNodeIds = graph.nodes
    .filter((n) => !visited.has(n.id))
    .map((n) => n.id);
  for (const id of unreachableNodeIds) {
    const n = nodeMap.get(id);
    if (
      n &&
      (n.kind === "location" || n.kind === "outcome" || n.tier === "crucible")
    ) {
      hard.push(
        `"${n.title}" (${n.kind}) is unreachable from the initial situation.`,
      );
    }
  }

  const softlockCycles = collectSoftlockCycles(
    graph,
    situation?.id,
    nodeMap,
    requiresByNode,
    visited,
    hard,
  );
  const { crucibleLocationIds, chokepointLocationIds } =
    checkCrucibleRedundancy(
      graph,
      situation?.id,
      locationNodes,
      entryLocationIds,
      nodeMap,
      hard,
    );
  const oppositionBucket = options.requireOppositionWeb === false ? soft : hard;
  const { distinctAgendas, opposesEdgesCount, hasTriangleOrChain } =
    analyzeOppositionWeb(graph.edges, npcNodes, scaleProfile, oppositionBucket);

  return {
    hard,
    soft,
    unreachableNodeIds,
    softlockCycles,
    chokepointLocationIds,
    crucibleLocationIds,
    entryLocationIds,
    distinctAgendas,
    opposesEdgesCount,
    hasOppositionTriangleOrChain: hasTriangleOrChain,
  };
}
