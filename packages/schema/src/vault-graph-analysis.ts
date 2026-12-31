import {
  buildVaultConnectionIndex,
  projectAuditableEntities,
} from "./vault-audit-graph";
import type { DraftPolicy } from "./vault-audit-types";
import { buildIndexedGraphTopology } from "./vault-graph-analysis-algo";
import {
  collectNodeMeta,
  compareByTitleAndId,
} from "./vault-graph-analysis-meta";
import { populateDistributionSections } from "./vault-graph-analysis-sections";
import { populateTopologySections } from "./vault-graph-analysis-topology-sections";
import {
  GRAPH_ANALYSIS_SECTIONS,
  MAX_GRAPH_ANALYSIS_EDGES,
  MAX_GRAPH_ANALYSIS_ENTITIES,
  VaultGraphAnalysisLimitError,
  type GraphAnalysisSection,
  type GraphAnalyzableEntity,
  type VaultGraphAnalysisOptions,
  type VaultGraphAnalysisResult,
} from "./vault-graph-analysis-types";

export * from "./vault-graph-analysis-types";
export { compareByTitleAndId };

function resolveUnderconnectedMaxDegree(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 1;
  return Math.max(1, Math.floor(value));
}

function assertGraphLimits(entityCount: number, edgeCount: number): void {
  if (entityCount > MAX_GRAPH_ANALYSIS_ENTITIES) {
    throw new VaultGraphAnalysisLimitError(
      "entities",
      entityCount,
      MAX_GRAPH_ANALYSIS_ENTITIES,
    );
  }
  if (edgeCount > MAX_GRAPH_ANALYSIS_EDGES) {
    throw new VaultGraphAnalysisLimitError(
      "edges",
      edgeCount,
      MAX_GRAPH_ANALYSIS_EDGES,
    );
  }
}

/**
 * Pure, UI-independent structural graph diagnostics over an entity snapshot.
 * Enforces `ignoreDanglingTargets: true`, resource limits, and prototype safety.
 */
export function analyzeVaultGraph(
  entities: readonly GraphAnalyzableEntity[],
  options: VaultGraphAnalysisOptions = {},
): VaultGraphAnalysisResult {
  const draftPolicy: DraftPolicy = options.draftPolicy ?? "exclude";
  const includeContainment = options.includeContainment ?? false;
  const countMode = options.countMode ?? "edges";
  const sectionSet: ReadonlySet<GraphAnalysisSection> = new Set(
    options.sections ?? GRAPH_ANALYSIS_SECTIONS,
  );

  const projected = projectAuditableEntities(entities, {
    draftPolicy,
    visibility: options.visibility,
  });
  assertGraphLimits(projected.length, 0);

  const index = buildVaultConnectionIndex(projected, {
    draftPolicy: "include",
    visibility: undefined,
    includeContainment,
    includeHiddenConnections: options.includeHiddenConnections ?? true,
    ignoreDanglingTargets: true,
    ignoreSelfLoops: false,
    countMode,
  });
  assertGraphLimits(index.entityIds.size, index.edges.length);

  const wantDirectedReachability =
    sectionSet.has("directedStats") && options.reachabilityFrom !== undefined;
  const topology = buildIndexedGraphTopology(
    index.entityIds,
    index.edges,
    wantDirectedReachability,
  );
  const nodeMeta = collectNodeMeta(
    projected,
    topology,
    index.counts,
    options.visibility?.defaultVisibility ?? "visible",
  );

  const result: VaultGraphAnalysisResult = {
    draftPolicy,
    includeContainment,
    countMode,
    snapshotEntityCount: topology.n,
    edgeCount: index.edges.length,
  };

  populateDistributionSections(
    result,
    sectionSet,
    nodeMeta,
    index.edges,
    resolveUnderconnectedMaxDegree(options.underconnectedMaxDegree),
  );
  populateTopologySections(result, sectionSet, {
    topology,
    edges: index.edges,
    nodeMeta,
    componentSort: options.componentSort ?? "largest",
    includeIsolatedComponents: options.includeIsolatedComponents ?? false,
    reachabilityFrom: options.reachabilityFrom,
  });

  return result;
}
