import { isPrivateConnection } from "./connection";
import type { Entity } from "./entity";
import { isEntityVisible } from "./visibility";
import type {
  AuditableEntity,
  ConnectionCountMode,
  ConnectionDirection,
  ConnectionSummary,
  DraftPolicy,
  VaultConnectionIndex,
  VaultConnectionPredicate,
  VaultGraphEdge,
  VaultProjectionOptions,
} from "./vault-audit-types";

export function matchesDraftPolicy(
  entity: Pick<AuditableEntity, "status">,
  draftPolicy: DraftPolicy = "exclude",
): boolean {
  if (draftPolicy === "include") return true;
  const isDraft = entity.status === "draft";
  return draftPolicy === "only" ? isDraft : !isDraft;
}

export interface VaultGraphBounds {
  maxEntities?: number;
  maxExaminedEntities?: number;
  maxEdges?: number;
  maxExaminedEdges?: number;
  onLimitExceeded?: (
    resource: "entities" | "edges",
    actual: number,
    limit: number,
  ) => never;
}

function throwDefaultLimitError(
  resource: "entities" | "edges",
  actual: number,
  limit: number,
): never {
  throw new RangeError(
    `Vault graph ${resource} limit exceeded: ${actual} > ${limit}`,
  );
}

function shouldIncludeEntity(
  entity: AuditableEntity,
  draftPolicy: DraftPolicy,
  visibility: VaultProjectionOptions["visibility"],
): boolean {
  if (!matchesDraftPolicy(entity, draftPolicy)) return false;
  return (
    !visibility || isEntityVisible(entity as unknown as Entity, visibility)
  );
}

function projectAuditableEntitiesBounded<T extends AuditableEntity>(
  entities: readonly T[],
  options: Pick<VaultProjectionOptions, "draftPolicy" | "visibility"> = {},
  bounds?: Pick<
    VaultGraphBounds,
    "maxEntities" | "maxExaminedEntities" | "onLimitExceeded"
  >,
): T[] {
  const draftPolicy = options.draftPolicy ?? "include";
  const visibility = options.visibility;
  const maxEntities = bounds?.maxEntities ?? Number.POSITIVE_INFINITY;
  const maxExaminedEntities =
    bounds?.maxExaminedEntities ?? Number.POSITIVE_INFINITY;
  const onLimitExceeded = bounds?.onLimitExceeded ?? throwDefaultLimitError;
  const projected: T[] = [];
  let examinedEntities = 0;

  for (let i = 0; i < entities.length; i++) {
    examinedEntities++;
    if (examinedEntities > maxExaminedEntities) {
      onLimitExceeded("entities", examinedEntities, maxExaminedEntities);
    }
    const entity = entities[i];
    if (!shouldIncludeEntity(entity, draftPolicy, visibility)) continue;
    if (projected.length >= maxEntities) {
      onLimitExceeded("entities", projected.length + 1, maxEntities);
    }
    projected.push(entity);
  }

  return projected;
}

/**
 * Projects entities according to draft and visibility policies before graph
 * edges or audit counts are computed so inaccessible entries never leak.
 */
export function projectAuditableEntities<T extends AuditableEntity>(
  entities: readonly T[],
  options: Pick<VaultProjectionOptions, "draftPolicy" | "visibility"> = {},
): T[] {
  return projectAuditableEntitiesBounded(entities, options);
}

interface EdgeCollectionConfig {
  includeContainment: boolean;
  includeHiddenConnections: boolean;
  ignoreDanglingTargets: boolean;
  ignoreSelfLoops: boolean;
  maxEdges?: number;
  maxExaminedEdges?: number;
  onLimitExceeded?: (
    resource: "entities" | "edges",
    actual: number,
    limit: number,
  ) => never;
}

function appendEntityEdges(
  entity: AuditableEntity,
  config: EdgeCollectionConfig,
  recordExamined: () => void,
  pushEdge: (edge: VaultGraphEdge) => void,
): void {
  const connections = Array.isArray(entity.connections)
    ? entity.connections
    : [];
  for (const conn of connections) {
    recordExamined();
    if (
      !conn ||
      typeof conn !== "object" ||
      typeof conn.target !== "string" ||
      !conn.target
    ) {
      continue;
    }
    const hidden = isPrivateConnection(conn);
    if (!config.includeHiddenConnections && hidden) continue;
    pushEdge({
      sourceId: entity.id,
      targetId: conn.target,
      type: typeof conn.type === "string" ? conn.type : "neutral",
      kind: "connection",
      hidden,
    });
  }

  if (!config.includeContainment || typeof entity.parent !== "string") return;
  const parentId = entity.parent.trim();
  if (parentId.length === 0) return;
  recordExamined();
  pushEdge({
    sourceId: entity.id,
    targetId: parentId,
    type: "parent",
    kind: "containment",
    hidden: false,
  });
}

function collectVaultEdges(
  projected: readonly AuditableEntity[],
  entityIds: ReadonlySet<string>,
  config: EdgeCollectionConfig,
): {
  edges: VaultGraphEdge[];
  outboundByEntity: Record<string, VaultGraphEdge[]>;
  inboundByEntity: Record<string, VaultGraphEdge[]>;
} {
  const outboundByEntity: Record<string, VaultGraphEdge[]> =
    Object.create(null);
  const inboundByEntity: Record<string, VaultGraphEdge[]> = Object.create(null);
  for (const entity of projected) {
    outboundByEntity[entity.id] = [];
    inboundByEntity[entity.id] = [];
  }

  const edges: VaultGraphEdge[] = [];
  const maxEdges = config.maxEdges;
  const maxExaminedEdges = config.maxExaminedEdges;
  const onLimitExceeded = config.onLimitExceeded ?? throwDefaultLimitError;
  let examinedEdges = 0;
  const recordExamined = () => {
    examinedEdges++;
    if (maxExaminedEdges !== undefined && examinedEdges > maxExaminedEdges) {
      onLimitExceeded("edges", examinedEdges, maxExaminedEdges);
    }
  };
  const pushEdge = (edge: VaultGraphEdge) => {
    if (config.ignoreSelfLoops && edge.targetId === edge.sourceId) return;
    if (config.ignoreDanglingTargets && !entityIds.has(edge.targetId)) return;
    if (maxEdges !== undefined && edges.length >= maxEdges) {
      onLimitExceeded("edges", edges.length + 1, maxEdges);
    }
    edges.push(edge);
    outboundByEntity[edge.sourceId].push(edge);
    if (entityIds.has(edge.targetId)) {
      inboundByEntity[edge.targetId].push(edge);
    }
  };

  for (const entity of projected) {
    appendEntityEdges(entity, config, recordExamined, pushEdge);
  }

  return { edges, outboundByEntity, inboundByEntity };
}

function summarizeEntityConnections(
  outboundEdges: readonly VaultGraphEdge[],
  inboundEdges: readonly VaultGraphEdge[],
  countMode: ConnectionCountMode,
): ConnectionSummary {
  if (countMode !== "neighbors") {
    const inbound = inboundEdges.length;
    const outbound = outboundEdges.length;
    return { inbound, outbound, total: inbound + outbound };
  }

  const outboundNeighbors = new Set<string>();
  const inboundNeighbors = new Set<string>();
  const allNeighbors = new Set<string>();
  for (const edge of outboundEdges) {
    outboundNeighbors.add(edge.targetId);
    allNeighbors.add(edge.targetId);
  }
  for (const edge of inboundEdges) {
    inboundNeighbors.add(edge.sourceId);
    allNeighbors.add(edge.sourceId);
  }
  return {
    inbound: inboundNeighbors.size,
    outbound: outboundNeighbors.size,
    total: allNeighbors.size,
  };
}

/**
 * Internal bounded variant that enforces entity and edge limits incrementally
 * during projection and edge collection before materializing oversized graphs.
 */
export function buildBoundedVaultConnectionIndex<T extends AuditableEntity>(
  entities: readonly T[],
  options: VaultProjectionOptions = {},
  bounds?: VaultGraphBounds,
): { projected: T[]; index: VaultConnectionIndex } {
  const projected = projectAuditableEntitiesBounded(
    entities,
    {
      draftPolicy: options.draftPolicy ?? "include",
      visibility: options.visibility,
    },
    bounds,
  );
  const countMode: ConnectionCountMode = options.countMode ?? "edges";
  const entityIds = new Set<string>();
  for (let i = 0; i < projected.length; i++) {
    entityIds.add(projected[i].id);
  }
  const { edges, outboundByEntity, inboundByEntity } = collectVaultEdges(
    projected,
    entityIds,
    {
      includeContainment: options.includeContainment ?? false,
      includeHiddenConnections: options.includeHiddenConnections ?? true,
      ignoreDanglingTargets: options.ignoreDanglingTargets ?? false,
      ignoreSelfLoops: options.ignoreSelfLoops ?? false,
      maxEdges: bounds?.maxEdges,
      maxExaminedEdges: bounds?.maxExaminedEdges,
      onLimitExceeded: bounds?.onLimitExceeded,
    },
  );

  const counts: Record<string, ConnectionSummary> = Object.create(null);
  for (const entity of projected) {
    counts[entity.id] = summarizeEntityConnections(
      outboundByEntity[entity.id],
      inboundByEntity[entity.id],
      countMode,
    );
  }

  return {
    projected,
    index: {
      countMode,
      entityIds,
      edges,
      outboundByEntity,
      inboundByEntity,
      counts,
    },
  };
}

/**
 * Builds a self-contained, UI-independent graph and connection-count index over
 * an entity snapshot.
 */
export function buildVaultConnectionIndex(
  entities: readonly AuditableEntity[],
  options: VaultProjectionOptions = {},
): VaultConnectionIndex {
  return buildBoundedVaultConnectionIndex(entities, options).index;
}

/**
 * Convenience wrapper returning per-entity connection counts from an entity
 * snapshot using `buildVaultConnectionIndex`.
 */
export function computeVaultConnectionCounts(
  entities: readonly AuditableEntity[],
  options: VaultProjectionOptions = {},
): Record<string, ConnectionSummary> {
  return buildVaultConnectionIndex(entities, options).counts;
}

/**
 * Fast-path connection counter for callers that already maintain a reactive
 * inbound adjacency map (such as the Table view reusing `vault.inboundConnections`).
 */
export function computeConnectionCountsFromInbound(
  entities: readonly AuditableEntity[],
  inboundConnections: Readonly<Record<string, readonly unknown[]>> = {},
): Record<string, ConnectionSummary> {
  const result: Record<string, ConnectionSummary> = Object.create(null);
  for (let i = 0; i < entities.length; i++) {
    const entity = entities[i];
    const inbound = Object.hasOwn(inboundConnections, entity.id)
      ? (inboundConnections[entity.id]?.length ?? 0)
      : 0;
    let outbound = 0;
    const connections = entity.connections;
    if (Array.isArray(connections)) {
      for (let j = 0; j < connections.length; j++) {
        const conn = connections[j];
        if (
          !conn ||
          typeof conn !== "object" ||
          typeof conn.target !== "string" ||
          !conn.target
        ) {
          continue;
        }
        outbound++;
      }
    }
    result[entity.id] = { inbound, outbound, total: inbound + outbound };
  }
  return result;
}

function getDirectionalCount(
  summary: ConnectionSummary | undefined,
  direction: ConnectionDirection,
): number {
  if (!summary) return 0;
  if (direction === "incoming") return summary.inbound;
  if (direction === "outgoing") return summary.outbound;
  return summary.total;
}

function matchesGraphEdge(
  edge: VaultGraphEdge,
  neighborId: string,
  normalizedTypes: ReadonlySet<string> | null,
  connectedTo: string | undefined,
): boolean {
  if (connectedTo !== undefined && neighborId !== connectedTo) return false;
  if (normalizedTypes && !normalizedTypes.has(edge.type.trim().toLowerCase())) {
    return false;
  }
  return true;
}

function countMatchingFilteredConnections(
  entityId: string,
  index: VaultConnectionIndex,
  direction: ConnectionDirection,
  normalizedTypes: ReadonlySet<string> | null,
  connectedTo: string | undefined,
): number {
  const matchedNeighbors =
    index.countMode === "neighbors" ? new Set<string>() : null;
  let edgeMatches = 0;

  const record = (edge: VaultGraphEdge, neighborId: string) => {
    if (!matchesGraphEdge(edge, neighborId, normalizedTypes, connectedTo)) {
      return;
    }
    if (matchedNeighbors) matchedNeighbors.add(neighborId);
    else edgeMatches++;
  };

  if (direction !== "incoming") {
    for (const edge of index.outboundByEntity[entityId] ?? []) {
      record(edge, edge.targetId);
    }
  }
  if (direction !== "outgoing") {
    for (const edge of index.inboundByEntity[entityId] ?? []) {
      record(edge, edge.sourceId);
    }
  }

  return matchedNeighbors ? matchedNeighbors.size : edgeMatches;
}

function hasInvalidConnectionBounds(
  minConnections: number | undefined,
  maxConnections: number | undefined,
): boolean {
  if (minConnections !== undefined && Number.isNaN(minConnections)) return true;
  if (maxConnections !== undefined && Number.isNaN(maxConnections)) return true;
  return (
    minConnections !== undefined &&
    maxConnections !== undefined &&
    minConnections > maxConnections
  );
}

/**
 * Evaluates composable graph predicates (`minConnections`, `maxConnections`,
 * `connectionDirection`, `connectionTypes`, `connectedTo`) against a built
 * `VaultConnectionIndex`.
 */
export function matchesConnectionPredicate(
  entityId: string,
  index: VaultConnectionIndex,
  predicate: VaultConnectionPredicate,
): boolean {
  if (!index.entityIds.has(entityId)) return false;

  const { minConnections, maxConnections, connectedTo } = predicate;
  if (hasInvalidConnectionBounds(minConnections, maxConnections)) return false;

  const direction: ConnectionDirection =
    predicate.connectionDirection ?? "both";
  const normalizedTypes = predicate.connectionTypes?.length
    ? new Set(
        predicate.connectionTypes
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
      )
    : null;
  const hasEdgeFilter = Boolean(normalizedTypes || connectedTo !== undefined);

  const count = hasEdgeFilter
    ? countMatchingFilteredConnections(
        entityId,
        index,
        direction,
        normalizedTypes,
        connectedTo,
      )
    : getDirectionalCount(index.counts[entityId], direction);

  if (
    hasEdgeFilter &&
    minConnections === undefined &&
    maxConnections === undefined &&
    count === 0
  ) {
    return false;
  }
  if (minConnections !== undefined && count < minConnections) return false;
  if (maxConnections !== undefined && count > maxConnections) return false;
  return true;
}
