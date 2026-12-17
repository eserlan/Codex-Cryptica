/**
 * Playability Invariant Analyzer for AdventureScenarioGraph (Phase 1).
 */

import { normName } from "../adventure-name";
import type { AdventureEdgeType } from "./adventure-graph-types";
import type { AdventureScaleProfile } from "./adventure-scale";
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

function countCruciblePredecessors(
  edges: readonly AdventureScenarioEdge[],
  crucibleId: string,
): number {
  const preds = new Set<string>();
  for (const e of edges) {
    if (e.type === "leads_to" && e.to === crucibleId) preds.add(e.from);
    if (e.type === "requires" && e.from === crucibleId) preds.add(e.to);
  }
  return preds.size;
}

function findChokepointLocations(
  edges: readonly AdventureScenarioEdge[],
  situationId: string | undefined,
  locationNodes: readonly AdventureScenarioNode[],
  crucibleLocationIds: readonly string[],
  entryCount: number,
): string[] {
  const chokepoints: string[] = [];
  for (const candidate of locationNodes) {
    if (crucibleLocationIds.includes(candidate.id)) continue;
    if (candidate.isEntry && entryCount === 1) continue;
    const reached = bfsSkippingNode(edges, situationId, candidate.id);
    if (crucibleLocationIds.some((cId) => !reached.has(cId))) {
      chokepoints.push(candidate.id);
    }
  }
  return chokepoints;
}

function checkCrucibleRedundancy(
  graph: AdventureScenarioGraph,
  situationId: string | undefined,
  locationNodes: readonly AdventureScenarioNode[],
  entryCount: number,
  nodeMap: Map<string, AdventureScenarioNode>,
  soft: string[],
): { crucibleLocationIds: string[]; chokepointLocationIds: string[] } {
  const crucibleLocationIds = locationNodes
    .filter((l) => l.tier === "crucible" || l.isCrucible)
    .map((l) => l.id);
  if (locationNodes.length < 3 || crucibleLocationIds.length === 0) {
    return { crucibleLocationIds, chokepointLocationIds: [] };
  }
  for (const cId of crucibleLocationIds) {
    const title = nodeMap.get(cId)?.title ?? cId;
    if (countCruciblePredecessors(graph.edges, cId) < 2) {
      soft.push(
        `Crucible location "${title}" relies on a single route; add an alternate route or second discovery opening "${title}".`,
      );
    }
  }
  const chokepointLocationIds = findChokepointLocations(
    graph.edges,
    situationId,
    locationNodes,
    crucibleLocationIds,
    entryCount,
  );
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

function analyzeOppositionWeb(
  edges: readonly AdventureScenarioEdge[],
  npcNodes: readonly AdventureScenarioNode[],
  scaleProfile: AdventureScaleProfile | undefined,
  soft: string[],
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
    soft.push(
      `Only ${distinctAgendas.length} distinct NPC/faction agendas found; establish at least ${minAgendas} competing agendas.`,
    );
  }
  const { opposesEdgesCount, hasTriangleOrChain } =
    buildOpposesAdjacency(edges);
  const needsThreeWeb = Boolean(
    scaleProfile && scaleProfile.id !== "one-shot" && npcNodes.length >= 3,
  );
  if (needsThreeWeb && !hasTriangleOrChain) {
    soft.push(
      `Scale "${scaleProfile!.label}" needs a 3-actor faction opposition web ("opposes" links connecting at least 3 actors).`,
    );
  } else if (npcNodes.length >= 2 && opposesEdgesCount === 0) {
    soft.push(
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
      entryLocationIds.length,
      nodeMap,
      soft,
    );
  const { distinctAgendas, opposesEdgesCount, hasTriangleOrChain } =
    analyzeOppositionWeb(graph.edges, npcNodes, scaleProfile, soft);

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
