import type { Entity } from "schema";
import type { GraphEdge } from "./graph-elements";

type Connection = Entity["connections"][number];

const collectEntityIds = (entities: Entity[]) => {
  const ids = new Set<string>();
  for (let i = 0; i < entities.length; i++) ids.add(entities[i].id);
  return ids;
};

const createGraphEdge = (
  source: string,
  connection: Connection,
  placedNodeIds: Set<string>,
): GraphEdge => {
  const pending =
    !placedNodeIds.has(source) || !placedNodeIds.has(connection.target);
  const data: GraphEdge["data"] & { isPendingLayout?: boolean } = {
    id: source + "-" + connection.target + "-" + connection.type,
    source,
    target: connection.target,
    label: connection.label || connection.type || "",
    connectionType: connection.type,
    strength: connection.strength,
  };
  if (pending) data.isPendingLayout = true;
  return {
    group: "edges",
    data,
    classes: pending ? "pending-layout" : undefined,
  };
};

const getEntityEdges = (
  entity: Entity,
  validIds: Set<string>,
  placedNodeIds: Set<string>,
  maxEdges: number,
  omitGmOnly: boolean,
): GraphEdge[] => {
  const edges: GraphEdge[] = [];
  if (!entity.id || !entity.connections) return edges;
  for (let i = 0; i < entity.connections.length; i++) {
    if (edges.length >= maxEdges) break;
    const connection = entity.connections[i];
    if (connection.hidden || !validIds.has(connection.target)) continue;
    if (omitGmOnly && connection.gmOnly) continue;
    edges.push(createGraphEdge(entity.id, connection, placedNodeIds));
  }
  return edges;
};

const incrementWeight = (weights: Map<string, number>, id: string) => {
  weights.set(id, (weights.get(id) ?? 0) + 1);
};

export const getGraphConnections = (
  entities: Entity[],
  placedNodeIds: Set<string>,
  validIds?: Set<string>,
  maxEdges = Number.POSITIVE_INFINITY,
  omitGmOnly = false,
) => {
  const ids = validIds || collectEntityIds(entities);
  const weights = new Map<string, number>();
  const edgesByEntity: GraphEdge[][] = [];
  let edgeCount = 0;
  for (let i = 0; i < entities.length; i++) {
    const edges = getEntityEdges(
      entities[i],
      ids,
      placedNodeIds,
      maxEdges - edgeCount,
      omitGmOnly,
    );
    edgesByEntity.push(edges);
    edgeCount += edges.length;
    // Degree comes from the same filtered, budgeted edges that are rendered.
    for (const edge of edges) {
      incrementWeight(weights, edge.data.source);
      incrementWeight(weights, edge.data.target);
    }
  }
  return { weights, edgesByEntity };
};
