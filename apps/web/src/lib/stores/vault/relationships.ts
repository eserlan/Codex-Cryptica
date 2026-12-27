import type { Connection } from "schema";
import type { LocalEntity } from "./types";

export type InboundMap = Record<
  string,
  { sourceId: string; connection: Connection }[]
>;

/**
 * Rebuilds the entire inbound connection map from a flat record of entities.
 * Highly efficient in Svelte 5 as a $derived.by calculation.
 */
export function rebuildInboundMap(
  entities: Record<string, LocalEntity>,
): InboundMap {
  const newInboundMap: InboundMap = {};

  // We use a simple loop over entities and their connections.
  // For large vaults (1000+ nodes), this is still extremely fast (< 5ms).
  for (const id in entities) {
    const entity = entities[id];
    for (const conn of entity.connections ?? []) {
      const targetId = conn.target;
      if (!targetId) continue;

      if (!newInboundMap[targetId]) {
        newInboundMap[targetId] = [];
      }

      newInboundMap[targetId].push({
        sourceId: entity.id,
        connection: conn,
      });
    }
  }

  return newInboundMap;
}

/** Content identity: the map keeps connection objects, so any field counts. */
function connectionSignature(connections: Connection[]): string {
  return connections
    .map((connection) =>
      JSON.stringify(
        Object.entries(connection).sort(([a], [b]) => (a < b ? -1 : 1)),
      ),
    )
    .sort()
    .join("\n");
}

function byTarget(entity: LocalEntity | undefined): Map<string, Connection[]> {
  const targets = new Map<string, Connection[]>();
  for (const connection of entity?.connections ?? []) {
    if (!connection.target) continue;
    const list = targets.get(connection.target);
    if (list) list.push(connection);
    else targets.set(connection.target, [connection]);
  }
  return targets;
}

/**
 * Brings the inbound map up to date after any entity change. Lists whose links
 * did not change keep their identity: replacing one re-derives the focus graph.
 */
export function syncInboundMap(
  inbound: InboundMap,
  oldEntities: Record<string, LocalEntity>,
  newEntities: Record<string, LocalEntity>,
): void {
  // Target ID -> source ID -> that source's links now. Grouped so that a large
  // batch replaces each target's list once.
  const changes = new Map<string, Map<string, Connection[]>>();

  const compare = (id: string) => {
    const before = oldEntities[id];
    const after = newEntities[id];
    if (before?.connections === after?.connections) return;
    const oldTargets = byTarget(before);
    const newTargets = byTarget(after);
    for (const target of new Set([
      ...oldTargets.keys(),
      ...newTargets.keys(),
    ])) {
      const links = newTargets.get(target) ?? [];
      if (
        connectionSignature(oldTargets.get(target) ?? []) ===
        connectionSignature(links)
      )
        continue;
      let sources = changes.get(target);
      if (!sources) changes.set(target, (sources = new Map()));
      sources.set(id, links);
    }
  };
  for (const id in newEntities) compare(id);
  for (const id in oldEntities) if (!newEntities[id]) compare(id);

  for (const [target, sources] of changes) {
    const kept = (inbound[target] ?? []).filter(
      (item) => !sources.has(item.sourceId),
    );
    const added = [...sources].flatMap(([sourceId, links]) =>
      links.map((connection) => ({ sourceId, connection })),
    );
    inbound[target] = [...kept, ...added];
  }
}
