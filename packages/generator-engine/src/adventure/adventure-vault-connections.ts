import { isPrivateConnection } from "schema";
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

export type PlannedVaultConnectionAction = "create" | "hide";

export interface PlannedVaultConnection {
  action: PlannedVaultConnectionAction;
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

function getSourceConnectionState(
  sourceEntity: ExistingVaultEntityConnections,
  connectionStateBySource: Map<string, Map<string, boolean>>,
): Map<string, boolean> {
  const cached = connectionStateBySource.get(sourceEntity.id);
  if (cached) return cached;

  const stateByKey = new Map<string, boolean>();
  for (const conn of sourceEntity.connections ?? []) {
    const key = buildVaultConnectionDedupeKey(
      conn.target,
      conn.type,
      conn.label,
    );
    const isHidden = isPrivateConnection(conn);
    const prev = stateByKey.get(key);
    // Preserve `false` (needs hiding) if any matching existing connection is still visible.
    stateByKey.set(key, prev === undefined ? isHidden : prev && isHidden);
  }
  connectionStateBySource.set(sourceEntity.id, stateByKey);
  return stateByKey;
}

function resolveConnectionAction(
  existingHidden: boolean | undefined,
  shouldHide: boolean,
): PlannedVaultConnectionAction | null {
  if (existingHidden === undefined) return "create";
  if (shouldHide && !existingHidden) return "hide";
  return null;
}

function readBoundNodeEntity(
  nodeById: ReadonlyMap<string, AdventureNode>,
  nodeId: string,
  existingEntities:
    | ReadonlyMap<string, ExistingVaultEntityConnections>
    | Readonly<Record<string, ExistingVaultEntityConnections>>,
) {
  const node = nodeById.get(nodeId);
  const entityId = node?.data.entityId?.trim();
  if (!node || !entityId) return null;
  const entity = readEntityFromLookup(existingEntities, entityId);
  if (!entity) return null;
  return { node, entityId, entity };
}

function planSingleEdgeConnection(
  edge: AdventureEdge,
  nodeById: ReadonlyMap<string, AdventureNode>,
  existingEntities:
    | ReadonlyMap<string, ExistingVaultEntityConnections>
    | Readonly<Record<string, ExistingVaultEntityConnections>>,
  connectionStateBySource: Map<string, Map<string, boolean>>,
): PlannedVaultConnection | null {
  const source = readBoundNodeEntity(nodeById, edge.source, existingEntities);
  const target = readBoundNodeEntity(nodeById, edge.target, existingEntities);
  if (!source || !target) return null;
  if (source.entityId === target.entityId) return null;

  const edgeType: AdventureEdgeType = edge.type ?? "leads_to";
  const mapped = mapAdventureEdgeToVaultConnection(edgeType, edge.label);
  const dedupeKey = buildVaultConnectionDedupeKey(
    target.entityId,
    mapped.type,
    mapped.label,
  );
  const stateByKey = getSourceConnectionState(
    source.entity,
    connectionStateBySource,
  );
  const existingHidden = stateByKey.get(dedupeKey);
  const action = resolveConnectionAction(existingHidden, mapped.hidden);
  if (!action) return null;

  stateByKey.set(dedupeKey, mapped.hidden || existingHidden === true);

  return {
    action,
    edgeId: edge.id,
    edgeType,
    sourceNodeId: source.node.id,
    targetNodeId: target.node.id,
    sourceEntityId: source.entityId,
    targetEntityId: target.entityId,
    type: mapped.type,
    label: mapped.label,
    hidden: mapped.hidden,
  };
}

/**
 * Computes deduplicated Vault connection operations across incident
 * AdventureEdges whose endpoints both resolve to existing Vault entities.
 * Emits `action: "hide"` when a spoiler edge (`holds_clue`, `requires`) matches
 * an existing connection whose `hidden` flag is not `true`.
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
  const connectionStateBySource = new Map<string, Map<string, boolean>>();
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
        connectionStateBySource,
      ),
    )
    .filter((planned): planned is PlannedVaultConnection => planned !== null);
}
