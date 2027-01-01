import type { VisibilitySettings } from "./visibility";

/**
 * Minimal structural projection of an entity needed by vault audit, filtering,
 * and connection-counting helpers. Satisfied by full `Entity` records,
 * `EntityWithPreview` UI records, and compact MCP/background snapshots.
 */
export interface AuditableEntity {
  id: string;
  type?: string;
  title?: string;
  status?: string;
  visibility?: string;
  labels?: readonly string[];
  tags?: readonly string[];
  content?: string;
  contentPreview?: string;
  summary?: string;
  lore?: string;
  image?: string;
  parent?: string;
  connections?: readonly {
    target: string;
    type?: string;
    hidden?: boolean;
    gmOnly?: boolean;
  }[];
}

/** Directional connection counts for a single entity. */
export interface ConnectionSummary {
  inbound: number;
  outbound: number;
  total: number;
}

/** Partial connection summary accepted by audit and missing-field helpers. */
export interface ConnectionSummaryLike {
  inbound?: number;
  outbound?: number;
  total?: number;
}

export interface EntityMissingFields {
  /** True when the entity has no description (`summary`, `contentPreview`, `content`, or `lore`). */
  summary: boolean;
  labels: boolean;
  connections: boolean;
  image: boolean;
  /** True when description (`summary`) or connections are missing. */
  isIncomplete: boolean;
}

export interface VaultAuditCounts {
  totalEntities: number;
  missingImages: number;
  missingDescriptions: number;
  zeroConnections: number;
  unlabelled: number;
  incomplete: number;
}

export type DraftPolicy = "exclude" | "include" | "only";
export type ConnectionCountMode = "edges" | "neighbors";
export type ConnectionDirection = "incoming" | "outgoing" | "both";

export interface VaultGraphEdge {
  sourceId: string;
  targetId: string;
  type: string;
  kind: "connection" | "containment";
  hidden: boolean;
}

export interface VaultProjectionOptions {
  /** Draft inclusion policy. Defaults to `"exclude"` in audits and `"include"` in raw graph indexes. */
  draftPolicy?: DraftPolicy;
  /** Optional Fog-of-War visibility filter applied before edges and counts are computed. */
  visibility?: VisibilitySettings;
  /** Treat `entity.parent` links as child -> parent edges. Defaults to `false` (native Table/Explorer behaviour). */
  includeContainment?: boolean;
  /** Include edges with `connection.hidden === true`. Defaults to `true` (native GM vault behaviour). */
  includeHiddenConnections?: boolean;
  /** Drop outbound edges whose target is not in the projected entity set. Defaults to `false` (native behaviour). */
  ignoreDanglingTargets?: boolean;
  /** Ignore self-loop edges (`target === source`). Defaults to `false` (native behaviour). */
  ignoreSelfLoops?: boolean;
  /** `"edges"` counts each edge separately (default, native behaviour); `"neighbors"` counts distinct neighbour IDs. */
  countMode?: ConnectionCountMode;
}

export interface VaultConnectionIndex {
  readonly countMode: ConnectionCountMode;
  readonly entityIds: ReadonlySet<string>;
  readonly edges: readonly VaultGraphEdge[];
  readonly outboundByEntity: Readonly<
    Record<string, readonly VaultGraphEdge[]>
  >;
  readonly inboundByEntity: Readonly<Record<string, readonly VaultGraphEdge[]>>;
  readonly counts: Readonly<Record<string, ConnectionSummary>>;
}

export interface VaultConnectionPredicate {
  minConnections?: number;
  maxConnections?: number;
  connectionDirection?: ConnectionDirection;
  connectionTypes?: readonly string[];
  connectedTo?: string;
}

export interface VaultAuditResult<T extends AuditableEntity = AuditableEntity> {
  counts: VaultAuditCounts;
  connectionIndex: VaultConnectionIndex;
  entities: T[];
}
