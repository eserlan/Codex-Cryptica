import {
  computeConnectionCountsFromInbound,
  countIncompleteEntities as countIncomplete,
  type ConnectionSummary,
  type Entity,
} from "schema";

export function computeConnectionCounts(
  entities: Entity[],
  inboundConnections: Record<string, readonly unknown[]> = {},
): Record<string, ConnectionSummary> {
  return computeConnectionCountsFromInbound(entities, inboundConnections);
}

export function countIncompleteEntities(
  entities: Entity[],
  connectionCounts: Record<string, ConnectionSummary>,
): number {
  return countIncomplete(entities, connectionCounts);
}
