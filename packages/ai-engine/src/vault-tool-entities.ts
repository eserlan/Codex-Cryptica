import type { Entity, VaultMinimal } from "schema";

export function hasAnyKey(
  record: Record<string, unknown> | undefined,
): boolean {
  if (!record) return false;
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) return true;
  }
  return false;
}

export function getAllEntities(vault: VaultMinimal): Entity[] {
  if (
    vault.allEntities &&
    (vault.allEntities.length > 0 || !hasAnyKey(vault.entities))
  ) {
    return vault.allEntities;
  }
  return vault.entities ? Object.values(vault.entities) : [];
}

const allEntitiesIdMapCache = new WeakMap<
  readonly Entity[],
  { len: number; map: ReadonlyMap<string, Entity> }
>();

function getAllEntitiesIdMap(
  entities: readonly Entity[],
): ReadonlyMap<string, Entity> {
  const cached = allEntitiesIdMapCache.get(entities);
  if (cached && cached.len === entities.length) return cached.map;
  const map = new Map<string, Entity>();
  for (const entity of entities) {
    map.set(entity.id, entity);
  }
  allEntitiesIdMapCache.set(entities, { len: entities.length, map });
  return map;
}

export function findEntityById(
  vault: VaultMinimal,
  id: string,
): Entity | undefined {
  if (vault.entities) {
    const direct = Object.prototype.hasOwnProperty.call(vault.entities, id)
      ? vault.entities[id]
      : undefined;
    if (direct) return direct;
    if (hasAnyKey(vault.entities) && !vault.isGuest) return undefined;
  }
  if (!vault.allEntities?.length) return undefined;
  return getAllEntitiesIdMap(vault.allEntities).get(id);
}

export function resolveLiveEntity(entity: Entity, vault: VaultMinimal): Entity {
  if (
    vault.entities &&
    Object.prototype.hasOwnProperty.call(vault.entities, entity.id)
  ) {
    return vault.entities[entity.id] ?? entity;
  }
  return entity;
}
