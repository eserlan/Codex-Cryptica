/**
 * Idempotent Vault Connection Planner for Hydrated Adventure Canvas Nodes (#6026).
 */

import type {
  AdventureEdge,
  AdventureEdgeType,
  AdventureNode,
} from "./adventure-graph-types";

export interface ExistingVaultConnectionShape {
  target: string;
  type: string;
  label?: string;
  hidden?: boolean;
}

export interface ExistingVaultEntityConnections {
  id: string;
  connections?: readonly ExistingVaultConnectionShape[];
}

export interface PlannedVaultConnection {
  edgeId: string;
  edgeType: AdventureEdgeType;
  sourceNodeId: string;
  targetNodeId: string;
  sourceEntityId: string;
  targetEntityId: string;
  type: string;
  label: string;
  hidden: boolean;
}

const EDGE_RELATION_SPEC: Record<
  AdventureEdgeType,
  { type: string; defaultLabel: string; prefix?: string; hidden: boolean }
> = {
  leads_to: { type: "related_to", defaultLabel: "leads to", hidden: false },
  requires: {
    type: "related_to",
    defaultLabel: "requires",
    prefix: "requires:",
    hidden: true,
  },
  holds_clue: {
    type: "owns",
    defaultLabel: "holds clue",
    prefix: "holds clue:",
    hidden: true,
  },
  opposes: { type: "enemy", defaultLabel: "opposes", hidden: false },
  threatens: { type: "enemy", defaultLabel: "threatens", hidden: false },
  fears: { type: "related_to", defaultLabel: "fears", hidden: false },
  resolves_to: {
    type: "related_to",
    defaultLabel: "resolves to",
    hidden: false,
  },
};

/**
 * Maps an AdventureEdge type and optional label onto Vault connection fields
 * and secrecy visibility (`hidden: true` for `holds_clue` and `requires`).
 */
export function mapAdventureEdgeToVaultConnection(
  edgeType: AdventureEdgeType = "leads_to",
  rawLabel?: string,
): { type: string; label: string; hidden: boolean } {
  const spec = EDGE_RELATION_SPEC[edgeType] ?? EDGE_RELATION_SPEC.leads_to;
  const trimmed = rawLabel?.trim() ?? "";
  if (!trimmed) {
    return { type: spec.type, label: spec.defaultLabel, hidden: spec.hidden };
  }
  if (!spec.prefix) {
    return { type: spec.type, label: trimmed, hidden: spec.hidden };
  }
  const alreadyPrefixed = trimmed
    .toLowerCase()
    .startsWith(spec.prefix.toLowerCase());
  return {
    type: spec.type,
    label: alreadyPrefixed ? trimmed : `${spec.prefix} ${trimmed}`,
    hidden: spec.hidden,
  };
}

/**
 * Normalizes `(target, type, label)` into a stable deduplication key matching
 * `VaultEntities.addConnection`.
 */
export function buildVaultConnectionDedupeKey(
  targetEntityId: string,
  type: string,
  label = "",
): string {
  return `${targetEntityId}::${type.trim().toLowerCase()}::${label.trim().toLowerCase()}`;
}

function readEntityFromLookup(
  existingEntities:
    | ReadonlyMap<string, ExistingVaultEntityConnections>
    | Readonly<Record<string, ExistingVaultEntityConnections>>,
  entityId: string,
): ExistingVaultEntityConnections | undefined {
  if (existingEntities instanceof Map) {
    return existingEntities.get(entityId);
  }
  const record = existingEntities as Readonly<
    Record<string, ExistingVaultEntityConnections | undefined>
  >;
  return Object.hasOwn(record, entityId) ? record[entityId] : undefined;
}

function planSingleEdgeConnection(
  edge: AdventureEdge,
  nodeById: ReadonlyMap<string, AdventureNode>,
  existingEntities:
    | ReadonlyMap<string, ExistingVaultEntityConnections>
    | Readonly<Record<string, ExistingVaultEntityConnections>>,
  seenKeysBySource: Map<string, Set<string>>,
): PlannedVaultConnection | null {
  const sourceNode = nodeById.get(edge.source);
  const targetNode = nodeById.get(edge.target);
  const sourceEntityId = sourceNode?.data.entityId?.trim();
  const targetEntityId = targetNode?.data.entityId?.trim();
  if (!sourceNode || !targetNode || !sourceEntityId || !targetEntityId) {
    return null;
  }
  if (sourceEntityId === targetEntityId) return null;

  const sourceEntity = readEntityFromLookup(existingEntities, sourceEntityId);
  const targetEntity = readEntityFromLookup(existingEntities, targetEntityId);
  if (!sourceEntity || !targetEntity) return null;

  const edgeType: AdventureEdgeType = edge.type ?? "leads_to";
  const mapped = mapAdventureEdgeToVaultConnection(edgeType, edge.label);
  const dedupeKey = buildVaultConnectionDedupeKey(
    targetEntityId,
    mapped.type,
    mapped.label,
  );

  let seenKeys = seenKeysBySource.get(sourceEntity.id);
  if (!seenKeys) {
    seenKeys = new Set(
      (sourceEntity.connections ?? []).map((conn) =>
        buildVaultConnectionDedupeKey(conn.target, conn.type, conn.label),
      ),
    );
    seenKeysBySource.set(sourceEntity.id, seenKeys);
  }
  if (seenKeys.has(dedupeKey)) return null;
  seenKeys.add(dedupeKey);

  return {
    edgeId: edge.id,
    edgeType,
    sourceNodeId: sourceNode.id,
    targetNodeId: targetNode.id,
    sourceEntityId,
    targetEntityId,
    type: mapped.type,
    label: mapped.label,
    hidden: mapped.hidden,
  };
}

/**
 * Computes deduplicated Vault connection operations across incident
 * AdventureEdges whose endpoints both resolve to existing Vault entities.
 */
export function planAdventureVaultConnections(
  nodes: readonly AdventureNode[],
  edges: readonly AdventureEdge[],
  existingEntities:
    | ReadonlyMap<string, ExistingVaultEntityConnections>
    | Readonly<Record<string, ExistingVaultEntityConnections>>,
  options?: { focusNodeId?: string },
): PlannedVaultConnection[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const seenKeysBySource = new Map<string, Set<string>>();
  const focusId = options?.focusNodeId;

  return edges
    .filter(
      (edge) => !focusId || edge.source === focusId || edge.target === focusId,
    )
    .map((edge) =>
      planSingleEdgeConnection(
        edge,
        nodeById,
        existingEntities,
        seenKeysBySource,
      ),
    )
    .filter((planned): planned is PlannedVaultConnection => planned !== null);
}
