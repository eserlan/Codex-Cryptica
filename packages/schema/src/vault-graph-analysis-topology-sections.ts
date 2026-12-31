import type { VaultGraphEdge } from "./vault-audit-types";
import {
  compareCodeUnits,
  computeReachabilitySummary,
  computeTarjanBridgesAndAps,
  computeWeakComponents,
  type IndexedGraphTopology,
} from "./vault-graph-analysis-algo";
import {
  buildCompactNode,
  compareByTitleAndId,
  sortByDegreeDesc,
  type ProjectedNodeMeta,
} from "./vault-graph-analysis-meta";
import {
  MAX_COMPONENT_SAMPLE_MEMBERS,
  type CompactGraphNode,
  type ComponentSortOrder,
  type DirectedStatsSection,
  type GraphAnalysisSection,
  type GraphBridgeItem,
  type GraphComponentSummary,
  type VaultGraphAnalysisResult,
  type VaultGraphArticulationPointsSection,
  type VaultGraphBridgesSection,
  type VaultGraphComponentsSection,
} from "./vault-graph-analysis-types";

function buildComponentsSection(
  topology: IndexedGraphTopology,
  edges: readonly VaultGraphEdge[],
  nodeMeta: readonly ProjectedNodeMeta[],
  componentSort: ComponentSortOrder,
  includeIsolatedComponents: boolean,
): VaultGraphComponentsSection {
  const { componentMembers, componentEdgeCounts } = computeWeakComponents(
    topology.n,
    topology.adj,
    edges,
    topology.idToIdx,
  );

  let isolatedNodeCount = 0;
  let clusterCount = 0;
  let largestComponentSize = 0;
  const listed: Omit<GraphComponentSummary, "componentId">[] = [];

  for (let i = 0; i < componentMembers.length; i++) {
    const members = componentMembers[i];
    const size = members.length;
    if (size > largestComponentSize) largestComponentSize = size;
    if (size === 1) isolatedNodeCount++;
    else clusterCount++;
    if (!includeIsolatedComponents && size < 2) continue;

    const sortedMembers = members
      .map((idx) => buildCompactNode(nodeMeta[idx], false))
      .sort(compareByTitleAndId);
    listed.push({
      size,
      edgeCount: componentEdgeCounts[i],
      sampleMembers: sortedMembers.slice(0, MAX_COMPONENT_SAMPLE_MEMBERS),
      truncatedMembers: sortedMembers.length > MAX_COMPONENT_SAMPLE_MEMBERS,
    });
  }

  listed.sort((a, b) => {
    const sizeDiff =
      componentSort === "smallest" ? a.size - b.size : b.size - a.size;
    if (sizeDiff !== 0) return sizeDiff;
    return compareByTitleAndId(a.sampleMembers[0], b.sampleMembers[0]);
  });

  const items: GraphComponentSummary[] = listed.map((comp, idx) => ({
    componentId: `c${idx + 1}`,
    ...comp,
  }));

  return {
    componentCount: componentMembers.length,
    isolatedNodeCount,
    clusterCount,
    largestComponentSize,
    isConnected: componentMembers.length === 1,
    componentSort,
    includeIsolatedComponents,
    totalListed: items.length,
    items,
  };
}

function buildBridgeItems(
  bridgeEdges: readonly VaultGraphEdge[],
  topology: IndexedGraphTopology,
  nodeMeta: readonly ProjectedNodeMeta[],
): VaultGraphBridgesSection {
  const items: GraphBridgeItem[] = [];
  for (let i = 0; i < bridgeEdges.length; i++) {
    const edge = bridgeEdges[i];
    const srcIdx = topology.idToIdx.get(edge.sourceId);
    const tgtIdx = topology.idToIdx.get(edge.targetId);
    if (srcIdx === undefined || tgtIdx === undefined) continue;
    const srcMeta = nodeMeta[srcIdx];
    const tgtMeta = nodeMeta[tgtIdx];
    const hiddenFromPlayers = edge.hidden || srcMeta.hidden || tgtMeta.hidden;
    items.push({
      sourceId: edge.sourceId,
      sourceTitle: srcMeta.title,
      targetId: edge.targetId,
      targetTitle: tgtMeta.title,
      type: edge.type.trim() || "neutral",
      kind: edge.kind,
      ...(hiddenFromPlayers ? { hiddenFromPlayers: true as const } : {}),
    });
  }
  items.sort(
    (a, b) =>
      compareCodeUnits(a.sourceId, b.sourceId) ||
      compareCodeUnits(a.targetId, b.targetId) ||
      compareCodeUnits(a.type, b.type),
  );
  return { total: items.length, items };
}

function buildArticulationPointsSection(
  articulationIndices: readonly number[],
  nodeMeta: readonly ProjectedNodeMeta[],
): VaultGraphArticulationPointsSection {
  const items = sortByDegreeDesc(
    articulationIndices.map((idx) => buildCompactNode(nodeMeta[idx], true)),
  );
  return { total: items.length, items };
}

function buildDirectedStatsSection(
  topology: IndexedGraphTopology,
  edgeCount: number,
  nodeMeta: readonly ProjectedNodeMeta[],
  reachabilityFrom: string | undefined,
): DirectedStatsSection {
  const sources: CompactGraphNode[] = [];
  const sinks: CompactGraphNode[] = [];
  for (let i = 0; i < nodeMeta.length; i++) {
    const meta = nodeMeta[i];
    if (meta.summary.inbound === 0 && meta.summary.outbound > 0) {
      sources.push(buildCompactNode(meta, false));
    }
    if (meta.summary.outbound === 0 && meta.summary.inbound > 0) {
      sinks.push(buildCompactNode(meta, false));
    }
  }
  sources.sort(compareByTitleAndId);
  sinks.sort(compareByTitleAndId);

  return {
    directedEdgeCount: edgeCount,
    sourceCount: sources.length,
    sinkCount: sinks.length,
    reciprocalPairCount: topology.reciprocalPairCount,
    selfLoopEdgeCount: topology.selfLoopEdgeCount,
    selfLoopNodeCount: topology.selfLoopNodeCount,
    selfLoopOnlyNodeCount: topology.selfLoopOnlyNodeCount,
    sources,
    sinks,
    ...(reachabilityFrom !== undefined
      ? { reachability: computeReachabilitySummary(reachabilityFrom, topology) }
      : {}),
  };
}

export interface TopologySectionOptions {
  topology: IndexedGraphTopology;
  edges: readonly VaultGraphEdge[];
  nodeMeta: readonly ProjectedNodeMeta[];
  componentSort: ComponentSortOrder;
  includeIsolatedComponents: boolean;
  reachabilityFrom?: string;
}

export function populateTopologySections(
  result: VaultGraphAnalysisResult,
  sectionSet: ReadonlySet<GraphAnalysisSection>,
  opts: TopologySectionOptions,
): void {
  if (sectionSet.has("disconnectedComponents")) {
    result.disconnectedComponents = buildComponentsSection(
      opts.topology,
      opts.edges,
      opts.nodeMeta,
      opts.componentSort,
      opts.includeIsolatedComponents,
    );
  }
  if (sectionSet.has("bridges") || sectionSet.has("articulationPoints")) {
    const tarjan = computeTarjanBridgesAndAps(
      opts.topology.n,
      opts.topology.adj,
      opts.topology.edgeMult,
      opts.topology.singleEdgeByPair,
    );
    if (sectionSet.has("bridges")) {
      result.bridges = buildBridgeItems(
        tarjan.bridgeEdges,
        opts.topology,
        opts.nodeMeta,
      );
    }
    if (sectionSet.has("articulationPoints")) {
      result.articulationPoints = buildArticulationPointsSection(
        tarjan.articulationIndices,
        opts.nodeMeta,
      );
    }
  }
  if (sectionSet.has("directedStats")) {
    result.directedStats = buildDirectedStatsSection(
      opts.topology,
      opts.edges.length,
      opts.nodeMeta,
      opts.reachabilityFrom,
    );
  }
}
