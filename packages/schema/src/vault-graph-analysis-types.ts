import type {
  AuditableEntity,
  ConnectionCountMode,
  DraftPolicy,
  VaultGraphEdge,
} from "./vault-audit-types";
import type { VisibilitySettings } from "./visibility";

export const MAX_GRAPH_ANALYSIS_ENTITIES = 20_000;
export const MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES = 50_000;
export const MAX_GRAPH_ANALYSIS_EDGES = 200_000;
export const MAX_GRAPH_ANALYSIS_EXAMINED_EDGES = 500_000;
export const MAX_GRAPH_NODE_TITLE_CHARS = 120;
export const MAX_COMPONENT_SAMPLE_MEMBERS = 5;

export const GRAPH_ANALYSIS_SECTIONS = [
  "orphans",
  "disconnectedComponents",
  "hubs",
  "degreeDistribution",
  "relationshipDistribution",
  "underconnected",
  "bridges",
  "articulationPoints",
  "directedStats",
] as const;

export type GraphAnalysisSection = (typeof GRAPH_ANALYSIS_SECTIONS)[number];
export type ComponentSortOrder = "largest" | "smallest";
export type VaultGraphLimitResource = "entities" | "edges";

export const DEGREE_BUCKET_LABELS = [
  "0",
  "1",
  "2-3",
  "4-6",
  "7-12",
  "13+",
] as const;

export type DegreeBucketLabel = (typeof DEGREE_BUCKET_LABELS)[number];

/** Typed resource-limit error thrown when a vault exceeds graph analysis caps. */
export class VaultGraphAnalysisLimitError extends Error {
  readonly errorCode = "vault_too_large" as const;
  readonly resource: VaultGraphLimitResource;
  readonly actual: number;
  readonly limit: number;

  constructor(
    resource: VaultGraphLimitResource,
    actual: number,
    limit: number,
  ) {
    super(
      `Vault graph analysis limit exceeded for ${resource}: ${actual} > ${limit}`,
    );
    this.name = "VaultGraphAnalysisLimitError";
    this.resource = resource;
    this.actual = actual;
    this.limit = limit;
  }
}

export interface GraphAnalyzableEntity extends AuditableEntity {
  /** Precomputed GM secrecy flag when supplied by a note source summary. */
  hidden?: boolean;
}

export interface VaultGraphAnalysisOptions {
  /** Draft inclusion policy. Defaults to `"exclude"` (matching Vault Audit). */
  draftPolicy?: DraftPolicy;
  /** Optional Fog-of-War visibility filter applied before any analysis runs. */
  visibility?: VisibilitySettings;
  /** Include `entity.parent` containment edges (`type: "parent"`). Defaults to `false`. */
  includeContainment?: boolean;
  /** Include hidden connections. Defaults to `true` (GM vault view). */
  includeHiddenConnections?: boolean;
  /** Degree counting mode (`"edges"` | `"neighbors"`). Defaults to `"edges"`. */
  countMode?: ConnectionCountMode;
  /** Restrict returned sections; defaults to all 9 sections. */
  sections?: readonly GraphAnalysisSection[];
  /** Upper inclusive degree threshold for `underconnected` (`1..degree`). Defaults to `1`. */
  underconnectedMaxDegree?: number;
  /** Sort order for `disconnectedComponents`. Defaults to `"largest"`. */
  componentSort?: ComponentSortOrder;
  /** Include size-1 components in `disconnectedComponents.items`. Defaults to `false`. */
  includeIsolatedComponents?: boolean;
  /** Optional origin entity ID for directed vs undirected BFS reachability. */
  reachabilityFrom?: string;
}

export interface CompactGraphNode {
  id: string;
  title: string;
  type: string;
  hiddenFromPlayers?: true;
  degree?: number;
  inbound?: number;
  outbound?: number;
}

export interface GraphComponentSummary {
  componentId: string;
  size: number;
  edgeCount: number;
  sampleMembers: CompactGraphNode[];
  truncatedMembers: boolean;
}

export interface DegreeBucket {
  label: DegreeBucketLabel;
  min: number;
  max: number | null;
  count: number;
}

export interface DegreeDistributionSummary {
  min: number;
  max: number;
  mean: number;
  median: number;
  p90: number;
  zeroCount: number;
  totalDegreeSum: number;
  buckets: DegreeBucket[];
}

export interface RelationshipDistributionItem {
  type: string;
  count: number;
  hiddenCount?: number;
  containmentCount?: number;
}

export interface RelationshipDistributionSection {
  totalTypes: number;
  totalEdges: number;
  hiddenEdgeCount: number;
  containmentEdgeCount: number;
  items: RelationshipDistributionItem[];
}

export interface GraphBridgeItem {
  sourceId: string;
  sourceTitle: string;
  targetId: string;
  targetTitle: string;
  type: string;
  kind: VaultGraphEdge["kind"];
  hiddenFromPlayers?: true;
}

export interface GraphReachabilitySummary {
  originId: string;
  existsInSnapshot: boolean;
  directedReachableCount: number;
  undirectedReachableCount: number;
  directedUnreachableCount: number;
  maxDirectedDistance: number;
  maxUndirectedDistance: number;
}

export interface DirectedStatsSection {
  directedEdgeCount: number;
  sourceCount: number;
  sinkCount: number;
  reciprocalPairCount: number;
  selfLoopEdgeCount: number;
  selfLoopNodeCount: number;
  selfLoopOnlyNodeCount: number;
  sources: CompactGraphNode[];
  sinks: CompactGraphNode[];
  reachability?: GraphReachabilitySummary;
}

export interface VaultGraphOrphansSection {
  total: number;
  items: CompactGraphNode[];
}

export interface VaultGraphComponentsSection {
  componentCount: number;
  isolatedNodeCount: number;
  clusterCount: number;
  largestComponentSize: number;
  isConnected: boolean;
  componentSort: ComponentSortOrder;
  includeIsolatedComponents: boolean;
  totalListed: number;
  items: GraphComponentSummary[];
}

export interface VaultGraphHubsSection {
  total: number;
  items: CompactGraphNode[];
}

export interface VaultGraphUnderconnectedSection {
  maxDegree: number;
  total: number;
  items: CompactGraphNode[];
}

export interface VaultGraphBridgesSection {
  total: number;
  items: GraphBridgeItem[];
}

export interface VaultGraphArticulationPointsSection {
  total: number;
  items: CompactGraphNode[];
}

export interface VaultGraphAnalysisResult {
  draftPolicy: DraftPolicy;
  includeContainment: boolean;
  countMode: ConnectionCountMode;
  snapshotEntityCount: number;
  edgeCount: number;
  orphans?: VaultGraphOrphansSection;
  disconnectedComponents?: VaultGraphComponentsSection;
  hubs?: VaultGraphHubsSection;
  degreeDistribution?: DegreeDistributionSummary;
  relationshipDistribution?: RelationshipDistributionSection;
  underconnected?: VaultGraphUnderconnectedSection;
  bridges?: VaultGraphBridgesSection;
  articulationPoints?: VaultGraphArticulationPointsSection;
  directedStats?: DirectedStatsSection;
}
