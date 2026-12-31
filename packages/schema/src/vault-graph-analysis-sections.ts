import type { VaultGraphEdge } from "./vault-audit-types";
import { compareCodeUnits } from "./vault-graph-analysis-algo";
import {
  buildCompactNode,
  compareByTitleAndId,
  sortByDegreeDesc,
  type ProjectedNodeMeta,
} from "./vault-graph-analysis-meta";
import type {
  DegreeBucket,
  DegreeDistributionSummary,
  GraphAnalysisSection,
  RelationshipDistributionItem,
  RelationshipDistributionSection,
  VaultGraphAnalysisResult,
  VaultGraphHubsSection,
  VaultGraphOrphansSection,
  VaultGraphUnderconnectedSection,
} from "./vault-graph-analysis-types";

function createEmptyBuckets(): DegreeBucket[] {
  return [
    { label: "0", min: 0, max: 0, count: 0 },
    { label: "1", min: 1, max: 1, count: 0 },
    { label: "2-3", min: 2, max: 3, count: 0 },
    { label: "4-6", min: 4, max: 6, count: 0 },
    { label: "7-12", min: 7, max: 12, count: 0 },
    { label: "13+", min: 13, max: null, count: 0 },
  ];
}

function bucketIndexForDegree(degree: number): number {
  if (degree <= 0) return 0;
  if (degree === 1) return 1;
  if (degree <= 3) return 2;
  if (degree <= 6) return 3;
  if (degree <= 12) return 4;
  return 5;
}

function buildDegreeDistributionSection(
  nodeMeta: readonly ProjectedNodeMeta[],
): DegreeDistributionSummary {
  const buckets = createEmptyBuckets();
  const n = nodeMeta.length;
  if (n === 0) {
    return {
      min: 0,
      max: 0,
      mean: 0,
      median: 0,
      p90: 0,
      zeroCount: 0,
      totalDegreeSum: 0,
      buckets,
    };
  }

  const degrees = new Array<number>(n);
  let totalDegreeSum = 0;
  for (let i = 0; i < n; i++) {
    const degree = nodeMeta[i].summary.total;
    degrees[i] = degree;
    totalDegreeSum += degree;
    buckets[bucketIndexForDegree(degree)].count++;
  }
  degrees.sort((a, b) => a - b);

  const mid = Math.floor(n / 2);
  const median =
    n % 2 === 1 ? degrees[mid] : (degrees[mid - 1] + degrees[mid]) / 2;
  const p90Idx = Math.min(n - 1, Math.ceil(0.9 * n) - 1);

  return {
    min: degrees[0],
    max: degrees[n - 1],
    mean: Math.round((totalDegreeSum / n) * 100) / 100,
    median,
    p90: degrees[p90Idx],
    zeroCount: buckets[0].count,
    totalDegreeSum,
    buckets,
  };
}

function buildRelationshipDistributionSection(
  edges: readonly VaultGraphEdge[],
): RelationshipDistributionSection {
  const byType = new Map<
    string,
    { count: number; hiddenCount: number; containmentCount: number }
  >();
  let hiddenEdgeCount = 0;
  let containmentEdgeCount = 0;

  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    const type = edge.type.trim().toLowerCase() || "neutral";
    const entry = byType.get(type) ?? {
      count: 0,
      hiddenCount: 0,
      containmentCount: 0,
    };
    entry.count++;
    if (edge.hidden) {
      entry.hiddenCount++;
      hiddenEdgeCount++;
    }
    if (edge.kind === "containment") {
      entry.containmentCount++;
      containmentEdgeCount++;
    }
    byType.set(type, entry);
  }

  const items: RelationshipDistributionItem[] = [];
  for (const [type, stats] of byType.entries()) {
    items.push({
      type,
      count: stats.count,
      ...(stats.hiddenCount > 0 ? { hiddenCount: stats.hiddenCount } : {}),
      ...(stats.containmentCount > 0
        ? { containmentCount: stats.containmentCount }
        : {}),
    });
  }
  items.sort((a, b) => b.count - a.count || compareCodeUnits(a.type, b.type));

  return {
    totalTypes: items.length,
    totalEdges: edges.length,
    hiddenEdgeCount,
    containmentEdgeCount,
    items,
  };
}

function buildOrphansSection(
  nodeMeta: readonly ProjectedNodeMeta[],
): VaultGraphOrphansSection {
  const items = nodeMeta
    .filter((m) => m.summary.total === 0)
    .map((m) => buildCompactNode(m, false))
    .sort(compareByTitleAndId);
  return { total: items.length, items };
}

function buildHubsSection(
  nodeMeta: readonly ProjectedNodeMeta[],
): VaultGraphHubsSection {
  const items = sortByDegreeDesc(
    nodeMeta
      .filter((m) => m.summary.total >= 1)
      .map((m) => buildCompactNode(m, true)),
  );
  return { total: items.length, items };
}

function buildUnderconnectedSection(
  nodeMeta: readonly ProjectedNodeMeta[],
  maxDegree: number,
): VaultGraphUnderconnectedSection {
  const items = nodeMeta
    .filter((m) => m.summary.total >= 1 && m.summary.total <= maxDegree)
    .map((m) => buildCompactNode(m, true))
    .sort(
      (a, b) => (a.degree ?? 0) - (b.degree ?? 0) || compareByTitleAndId(a, b),
    );
  return { maxDegree, total: items.length, items };
}

export function populateDistributionSections(
  result: VaultGraphAnalysisResult,
  sectionSet: ReadonlySet<GraphAnalysisSection>,
  nodeMeta: readonly ProjectedNodeMeta[],
  edges: readonly VaultGraphEdge[],
  underconnectedMaxDegree: number,
): void {
  if (sectionSet.has("orphans")) {
    result.orphans = buildOrphansSection(nodeMeta);
  }
  if (sectionSet.has("hubs")) {
    result.hubs = buildHubsSection(nodeMeta);
  }
  if (sectionSet.has("degreeDistribution")) {
    result.degreeDistribution = buildDegreeDistributionSection(nodeMeta);
  }
  if (sectionSet.has("relationshipDistribution")) {
    result.relationshipDistribution =
      buildRelationshipDistributionSection(edges);
  }
  if (sectionSet.has("underconnected")) {
    result.underconnected = buildUnderconnectedSection(
      nodeMeta,
      underconnectedMaxDegree,
    );
  }
}
