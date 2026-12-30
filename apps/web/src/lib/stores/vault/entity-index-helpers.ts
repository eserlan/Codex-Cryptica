import { stringArrayEqual } from "./entity-equality";
import type { LocalEntity } from "./types";

export interface TitleAndAliasIndexEntry {
  lowercaseText: string;
  entityId: string;
  actualTitle: string;
  isAlias: boolean;
  visibility?: string;
  labels?: string[];
  status: string;
}

/** The fields the secondary indexes (title, labels, hierarchy, status) read. */
export function indexFieldsChanged(
  oldEnt: LocalEntity,
  newEnt: LocalEntity,
): boolean {
  return (
    oldEnt.title !== newEnt.title ||
    !stringArrayEqual(oldEnt.aliases, newEnt.aliases) ||
    !stringArrayEqual(oldEnt.labels, newEnt.labels) ||
    oldEnt.parent !== newEnt.parent ||
    oldEnt.status !== newEnt.status ||
    oldEnt.visibility !== newEnt.visibility
  );
}

/**
 * Returns a fresh array with `item` replacing the entry matching `item.id`,
 * or appended at the end if `item.id` is not present.
 */
export function replaceOrAppendById<T extends { id: string }>(
  list: T[],
  item: T,
): T[] {
  const idx = list.findIndex((entry) => entry.id === item.id);
  if (idx === -1) {
    return [...list, item];
  }
  const next = list.slice();
  next[idx] = item;
  return next;
}

/**
 * Appends title and alias index entries for `entity` into `target`.
 * Returns `true` if at least one entry was appended.
 */
export function appendTitleAndAliasEntries(
  target: TitleAndAliasIndexEntry[],
  entity: LocalEntity,
): boolean {
  let added = false;
  const status = entity.status || "active";

  if (entity.title) {
    target.push({
      lowercaseText: entity.title.toLowerCase(),
      entityId: entity.id,
      actualTitle: entity.title,
      isAlias: false,
      visibility: entity.visibility,
      labels: entity.labels,
      status,
    });
    added = true;
  }

  if (entity.aliases && Array.isArray(entity.aliases)) {
    for (let j = 0; j < entity.aliases.length; j++) {
      const alias = entity.aliases[j];
      if (alias) {
        target.push({
          lowercaseText: alias.toLowerCase(),
          entityId: entity.id,
          actualTitle: entity.title,
          isAlias: true,
          visibility: entity.visibility,
          labels: entity.labels,
          status,
        });
        added = true;
      }
    }
  }

  return added;
}

/** Sorts a freshly built title/alias array by descending text length. */
export function sortTitleAndAliasIndex(
  entries: TitleAndAliasIndexEntry[],
): TitleAndAliasIndexEntry[] {
  return entries.sort(
    (a, b) => b.lowercaseText.length - a.lowercaseText.length,
  );
}

/** Returns a fresh sorted title/alias index with `entity` added (or `index` if none). */
export function insertTitleAndAliasEntries(
  index: TitleAndAliasIndexEntry[],
  entity: LocalEntity,
): TitleAndAliasIndexEntry[] {
  const next = index.slice();
  const added = appendTitleAndAliasEntries(next, entity);
  return added ? sortTitleAndAliasIndex(next) : index;
}

/** Returns a fresh sorted title/alias index with `entityId` entries replaced. */
export function replaceTitleAndAliasEntries(
  index: TitleAndAliasIndexEntry[],
  entityId: string,
  entity: LocalEntity,
): TitleAndAliasIndexEntry[] {
  const next = index.filter((item) => item.entityId !== entityId);
  const added = appendTitleAndAliasEntries(next, entity);
  return added ? sortTitleAndAliasIndex(next) : next;
}

/** Collects and sorts all unique labels present across `entities`. */
export function collectUniqueLabels(entities: LocalEntity[]): string[] {
  const labelsSet = new Set<string>();
  for (let i = 0; i < entities.length; i++) {
    const labels = entities[i].labels;
    if (labels) {
      for (let j = 0; j < labels.length; j++) {
        labelsSet.add(labels[j]);
      }
    }
  }
  return Array.from(labelsSet).sort();
}
