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
function recordHiddenInverse(
  entity: Pick<Entity, "id" | "type" | "connections">,
  byId: ReadonlyMap<string, Pick<Entity, "id" | "type" | "connections">>,
  hiddenInverseKeys: Set<string>,
): void {
  if (entity.type !== "character" || !entity.connections?.length) return;
  for (const conn of entity.connections) {
    if (conn.hidden !== true || !conn.target) continue;
    if (byId.get(conn.target)?.type !== "character") continue;
    const family = resolveFamilyType(conn);
    if (!family) continue;
    hiddenInverseKeys.add(
      pairKey(conn.target, entity.id, inverseFamilyType(family)),
    );
  }
}

export function collectHiddenInverseFamilyLinks(
  entities: Iterable<Pick<Entity, "id" | "type" | "connections">>,
): Set<string> {
  const byId = new Map<string, Pick<Entity, "id" | "type" | "connections">>();
  for (const entity of entities) {
    byId.set(entity.id, entity);
  }

  const hiddenInverseKeys = new Set<string>();
  for (const entity of byId.values()) {
    recordHiddenInverse(entity, byId, hiddenInverseKeys);
  }
  return hiddenInverseKeys;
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
