import type { Entity } from "schema";
import { resolveFamilyAlias } from "./family-aliases";
import {
  inverseFamilyType,
  isFamilyType,
  type FamilyConnectionType,
} from "./family-types";

type EntityConnection = NonNullable<Entity["connections"]>[number];

function resolveFamilyType(
  conn: Pick<EntityConnection, "type" | "label">,
): FamilyConnectionType | undefined {
  if (isFamilyType(conn.type)) return conn.type;
  return conn.label ? resolveFamilyAlias(conn.label)?.type : undefined;
}

function pairKey(
  sourceId: string,
  targetId: string,
  family: FamilyConnectionType,
): string {
  return `${sourceId}\0${targetId}\0${family}`;
}

/**
 * Collects inverse family-link keys that must stay hidden because the opposite
 * direction between two characters is marked `hidden: true`. Keeps player-safe
 * exports fail-closed even if an interrupted multi-owner write leaves one side
 * hidden and the other side visible.
 */
function collectInverseKeysForEntity(
  entity: Pick<Entity, "id" | "type" | "connections">,
  getTargetType: (targetId: string) => Entity["type"] | undefined,
): string[] {
  if (entity.type !== "character" || !entity.connections?.length) return [];
  const emitted: string[] = [];
  for (const conn of entity.connections) {
    if (conn.hidden !== true || !conn.target) continue;
    if (getTargetType(conn.target) !== "character") continue;
    const family = resolveFamilyType(conn);
    if (!family) continue;
    emitted.push(pairKey(conn.target, entity.id, inverseFamilyType(family)));
  }
  return emitted;
}

export function collectHiddenInverseFamilyLinks(
  entities: Iterable<Pick<Entity, "id" | "type" | "connections">>,
): Set<string> {
  const index = new HiddenInverseFamilyLinkIndex();
  index.rebuild(entities);
  return new Set(index.hiddenKeys);
}

/**
 * Incremental index of inverse family-link keys that must stay hidden during
 * live projections without scanning target connections per projected edge.
 */
export class HiddenInverseFamilyLinkIndex {
  private keysBySource = new Map<string, string[]>();
  private keyCounts = new Map<string, number>();
  private keys = new Set<string>();
  private characterIds = new Set<string>();

  get hiddenKeys(): ReadonlySet<string> {
    return this.keys;
  }

  clear(): void {
    this.keysBySource.clear();
    this.keyCounts.clear();
    this.keys.clear();
    this.characterIds.clear();
  }

  rebuild(
    entities: Iterable<Pick<Entity, "id" | "type" | "connections">>,
  ): void {
    this.clear();
    const byId = new Map<string, Pick<Entity, "id" | "type" | "connections">>();
    for (const entity of entities) {
      byId.set(entity.id, entity);
      if (entity.type === "character") {
        this.characterIds.add(entity.id);
      }
    }
    for (const entity of byId.values()) {
      this.addSourceKeys(entity, (targetId) => byId.get(targetId)?.type);
    }
  }

  updateEntity(
    entity: Pick<Entity, "id" | "type" | "connections">,
    allEntities: Record<
      string,
      Pick<Entity, "id" | "type" | "connections"> | undefined
    >,
  ): void {
    const isCharacter = entity.type === "character";
    const wasCharacter = this.characterIds.has(entity.id);
    if (isCharacter !== wasCharacter) {
      const merged: Pick<Entity, "id" | "type" | "connections">[] = [entity];
      for (const id in allEntities) {
        if (id === entity.id) continue;
        const candidate = allEntities[id];
        if (candidate) merged.push(candidate);
      }
      this.rebuild(merged);
      return;
    }

    this.removeSourceKeys(entity.id);
    if (isCharacter) {
      this.addSourceKeys(entity, (targetId) => allEntities[targetId]?.type);
    }
  }

  removeEntity(entityId: string): void {
    this.removeSourceKeys(entityId);
    this.characterIds.delete(entityId);
  }

  private removeSourceKeys(sourceId: string): void {
    const prev = this.keysBySource.get(sourceId);
    if (!prev) return;
    this.keysBySource.delete(sourceId);
    for (const key of prev) {
      const nextCount = (this.keyCounts.get(key) ?? 0) - 1;
      if (nextCount <= 0) {
        this.keyCounts.delete(key);
        this.keys.delete(key);
      } else {
        this.keyCounts.set(key, nextCount);
      }
    }
  }

  private addSourceKeys(
    entity: Pick<Entity, "id" | "type" | "connections">,
    getTargetType: (targetId: string) => Entity["type"] | undefined,
  ): void {
    const emitted = collectInverseKeysForEntity(entity, getTargetType);
    if (emitted.length === 0) return;
    this.keysBySource.set(entity.id, emitted);
    for (const key of emitted) {
      this.keyCounts.set(key, (this.keyCounts.get(key) ?? 0) + 1);
      this.keys.add(key);
    }
  }
}

/**
 * Returns true when `entity -> conn.target` is the visible half of a character
 * family link whose inverse direction is hidden.
 */
export function isHiddenByInverseFamilyLink(
  entity: Pick<Entity, "id" | "type">,
  conn: Pick<EntityConnection, "target" | "type" | "label">,
  target: Pick<Entity, "type"> | undefined,
  hiddenInverseKeys: ReadonlySet<string>,
): boolean {
  if (hiddenInverseKeys.size === 0) return false;
  if (entity.type !== "character" || target?.type !== "character") return false;
  const family = resolveFamilyType(conn);
  if (!family) return false;
  return hiddenInverseKeys.has(pairKey(entity.id, conn.target, family));
}

/**
 * Single-entity check for live guest projection: inspects only `entity`'s
 * referenced targets in `allEntities` (O(degree)) rather than scanning the
 * whole vault.
 */
export function hasHiddenInverseFamilyLink(
  entity: Pick<Entity, "id" | "type">,
  conn: Pick<EntityConnection, "target" | "type" | "label">,
  allEntities: Record<string, Pick<Entity, "type" | "connections"> | undefined>,
): boolean {
  if (entity.type !== "character" || !conn.target) return false;
  const target = allEntities[conn.target];
  if (target?.type !== "character" || !target.connections?.length) return false;
  const family = resolveFamilyType(conn);
  if (!family) return false;
  const inverse = inverseFamilyType(family);
  return target.connections.some(
    (other) =>
      other.hidden === true &&
      other.target === entity.id &&
      resolveFamilyType(other) === inverse,
  );
}
