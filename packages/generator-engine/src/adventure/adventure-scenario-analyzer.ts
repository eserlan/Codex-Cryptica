/**
 * Playability Invariant Analyzer for AdventureScenarioGraph (Phase 1).
 */

import { normName } from "../adventure-name";
import {
  hasSeparateRivalryPairs,
  hasThreeActorWeb,
} from "./adventure-opposition-web";
import type { AdventureEdgeType } from "./adventure-graph-types";
import type { AdventureScaleProfile } from "./adventure-scale";
import { buildLocationRouteAdjacency } from "./adventure-route-independence";
import {
  type DirectedLink,
  isGateBlocked,
  projectToSkeleton,
  reachSkippingNode,
} from "./adventure-graph-projection";
import {
  blockedGatedLinks,
  independentRoutesIntoClimax,
  reachWithKeys,
} from "./adventure-skeleton-graph";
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

function toProgressionLinks(
  edges: readonly AdventureScenarioEdge[],
): DirectedLink[] {
  return edges
    .filter((e) => PROGRESSION_EDGES.has(e.type))
    .map((e) => ({ from: e.from, to: e.to }));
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

function computeFixedPointReachability(
  graph: AdventureScenarioGraph,
  nodeIds: readonly string[],
  links: readonly DirectedLink[],
  situationId: string | undefined,
  nodeMap: Map<string, AdventureScenarioNode>,
  requiresByNode: Map<string, string[]>,
): { visited: Set<string>; keys: Set<string>; blockedTargets: Set<string> } {
  if (!situationId) {
    return { visited: new Set(), keys: new Set(), blockedTargets: new Set() };
  }
  const gatedNodeIds = new Set(
    graph.nodes.filter((n) => Boolean(n.gatedBy?.trim())).map((n) => n.id),
  );
  // Include `threatens` edges targeting threats in the same fixed point so
  // progression leaving a threatened threat node (e.g. `resolves_to` outcome)
  // is discovered alongside progression edges.
  const reachabilityLinks: DirectedLink[] = [
    ...links,
    ...graph.edges
      .filter(
        (e) => e.type === "threatens" && nodeMap.get(e.to)?.kind === "threat",
      )
      .map((e) => ({ from: e.from, to: e.to })),
  ];
  const projected = projectToSkeleton({
    nodeIds,
    entryId: situationId,
    links: reachabilityLinks,
    requiresByNode,
    gatedNodeIds,
  });
  const { reach: visited, keys } = reachWithKeys(projected);
  const blockedTargets = new Set(blockedGatedLinks(projected).map((l) => l.to));
  return { visited, keys, blockedTargets };
}

function collectSoftlockCycles(
  nodeIds: readonly string[],
  links: readonly DirectedLink[],
  situationId: string | undefined,
  nodeMap: Map<string, AdventureScenarioNode>,
  requiresByNode: Map<string, string[]>,
  visited: Set<string>,
  keys: Set<string>,
  blockedTargets: Set<string>,
  hard: string[],
): ScenarioGraphAnalysis["softlockCycles"] {
  const cycles: ScenarioGraphAnalysis["softlockCycles"] = [];
  for (const [locId, reqs] of requiresByNode.entries()) {
    const loc = nodeMap.get(locId);
    if (!loc || !isGateBlocked(locId, situationId, keys, blockedTargets)) {
      continue;
    }
    const withoutLoc = reachSkippingNode(nodeIds, links, situationId, locId);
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
  nodeIds: readonly string[],
  links: readonly DirectedLink[],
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
    const reached = reachSkippingNode(
      nodeIds,
      links,
      situationId,
      candidate.id,
    );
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
  const locIds = [...locAdj.keys()];
  const locLinks: DirectedLink[] = [];
  for (const [from, targets] of locAdj.entries()) {
    for (const to of targets) locLinks.push({ from, to });
  }
  for (const cId of crucibleLocationIds) {
    if (!baselineReached.has(cId)) continue;
    const projected = projectToSkeleton({
      nodeIds: locIds,
      entryId: sourceId,
      climaxId: cId,
      links: locLinks,
    });
    if (!sourceId || independentRoutesIntoClimax(projected) < 2) {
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
  nodeIds: readonly string[],
  links: readonly DirectedLink[],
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
  const baselineReached = reachSkippingNode(nodeIds, links, situationId);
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
    nodeIds,
    links,
    situationId,
    locationNodes,
    crucibleLocationIds,
    entryLocationIds.length,
    baselineReached,
  );
  pushChokepointFindings(chokepointLocationIds, nodeMap, hard);
  return { crucibleLocationIds, chokepointLocationIds };
}

function buildOpposesAdjacency(
  edges: readonly AdventureScenarioEdge[],
  npcIds: ReadonlySet<string>,
) {
  const adj = new Map<string, Set<string>>();
  let opposesEdgesCount = 0;
  for (const e of edges) {
    if (
      e.type !== "opposes" ||
      e.from === e.to ||
      !npcIds.has(e.from) ||
      !npcIds.has(e.to)
    ) {
      continue;
    }
    opposesEdgesCount++;
    if (!adj.has(e.from)) adj.set(e.from, new Set());
    if (!adj.has(e.to)) adj.set(e.to, new Set());
    adj.get(e.from)!.add(e.to);
    adj.get(e.to)!.add(e.from);
  }
  return {
    opposesEdgesCount,
    hasTriangleOrChain: hasThreeActorWeb(adj),
    separateRivalryPairs: hasSeparateRivalryPairs(adj),
  };
}

export interface ScenarioGraphAnalysisOptions {
  /** Whether insufficient NPC agendas or missing opposition-web edges fail as hard errors (default true). */
  requireOppositionWeb?: boolean;
  /** Allow >=2 separate rivalry pairs to pass as soft instead of hard (#6425). */
  allowSeparateRivalryPairs?: boolean;
}

function pushOppositionEdgeFindings(
  edges: readonly AdventureScenarioEdge[],
  npcNodes: readonly AdventureScenarioNode[],
  scaleProfile: AdventureScaleProfile | undefined,
  hardBucket: string[],
  softBucket: string[],
  allowSeparateRivalryPairs: boolean,
) {
  const npcIds = new Set(npcNodes.map((n) => n.id));
  const { opposesEdgesCount, hasTriangleOrChain, separateRivalryPairs } =
    buildOpposesAdjacency(edges, npcIds);
  const needsThreeWeb = Boolean(
    scaleProfile && scaleProfile.id !== "one-shot" && npcNodes.length >= 3,
  );
  if (needsThreeWeb && !hasTriangleOrChain) {
    const bucket =
      allowSeparateRivalryPairs && separateRivalryPairs
        ? softBucket
        : hardBucket;
    bucket.push(
      `Scale "${scaleProfile!.label}" needs a 3-actor faction opposition web ("opposes" links connecting at least 3 actors).`,
    );
  } else if (npcNodes.length >= 2 && opposesEdgesCount === 0) {
    hardBucket.push(
      `Add at least one "opposes" relationship between competing NPCs or factions.`,
    );
  }
  return { opposesEdgesCount, hasTriangleOrChain };
}

function analyzeOppositionWeb(
  edges: readonly AdventureScenarioEdge[],
  npcNodes: readonly AdventureScenarioNode[],
  scaleProfile: AdventureScaleProfile | undefined,
  hardBucket: string[],
  softBucket: string[],
  allowSeparateRivalryPairs = false,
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
    hardBucket.push(
      `Only ${distinctAgendas.length} distinct NPC/faction agendas found; establish at least ${minAgendas} competing agendas.`,
    );
  }
  const { opposesEdgesCount, hasTriangleOrChain } = pushOppositionEdgeFindings(
    edges,
    npcNodes,
    scaleProfile,
    hardBucket,
    softBucket,
    allowSeparateRivalryPairs,
  );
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
  const nodeIds = graph.nodes.map((n) => n.id);
  const links = toProgressionLinks(graph.edges);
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

  const { visited, keys, blockedTargets } = computeFixedPointReachability(
    graph,
    nodeIds,
    links,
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
    nodeIds,
    links,
    situation?.id,
    nodeMap,
    requiresByNode,
    visited,
    keys,
    blockedTargets,
    hard,
  );
  const { crucibleLocationIds, chokepointLocationIds } =
    checkCrucibleRedundancy(
      graph,
      nodeIds,
      links,
      situation?.id,
      locationNodes,
      entryLocationIds,
      nodeMap,
      hard,
    );
  const oppositionBucket = options.requireOppositionWeb === false ? soft : hard;
  const { distinctAgendas, opposesEdgesCount, hasTriangleOrChain } =
    analyzeOppositionWeb(
      graph.edges,
      npcNodes,
      scaleProfile,
      oppositionBucket,
      soft,
      options.allowSeparateRivalryPairs,
    );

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
