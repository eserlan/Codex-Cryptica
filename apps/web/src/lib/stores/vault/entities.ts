import { normalizeImagePathKey, type Entity, type Connection } from "schema";
import { sanitizeId } from "../../utils/markdown";
import type { LocalEntity, BatchCreateInput } from "./types";
import { deleteOpfsEntry } from "../../utils/opfs";
import { systemClock } from "#lib/utils/runtime-deps.js";

/**
 * ENTITY MUTATION GUARDRAIL:
 * Metadata updates and other modifications are tracked via updatedAt.
 */

function applyAutoLabels(entity: LocalEntity): LocalEntity {
  const hasEndDate =
    entity.end_date &&
    typeof entity.end_date.year === "number" &&
    Number.isFinite(entity.end_date.year);
  const labels = entity.labels ? [...entity.labels] : [];
  const hasPastLabel = labels.includes("past");

  if (hasEndDate && !hasPastLabel) {
    labels.push("past");
  } else if (!hasEndDate && hasPastLabel) {
    const index = labels.indexOf("past");
    if (index !== -1) {
      labels.splice(index, 1);
    }
  }

  entity.labels = labels;
  return entity;
}

export function createEntity(
  title: string,
  type: Entity["type"] = "note",
  initialData: Partial<Entity> = {},
  existingEntities: Record<string, LocalEntity>,
): LocalEntity {
  const baseId = initialData.id || sanitizeId(title) || "untitled";

  // Ensure unique ID if not explicitly requested via initialData or if requested ID is already taken
  let id = baseId;
  if (!initialData.id || existingEntities[id]) {
    let counter = 1;
    while (existingEntities[id]) {
      id = `${baseId}-${counter}`;
      counter++;
    }
  }

  const resolvedType = initialData.type || type || "note";

  const entity = {
    id,
    title,
    labels: [],
    connections: [],
    content: "",
    lore: "",
    metadata: {},
    updatedAt: systemClock.now(),
    createdAt: systemClock.now(),
    modifiedAt: systemClock.now(),
    contentLoaded: true,
    ...initialData,
    type: resolvedType,
  } as LocalEntity;

  if (!entity.connections) {
    entity.connections = [];
  }

  if (entity.parent) {
    entity.parent = sanitizeId(entity.parent);
  }

  return applyAutoLabels(entity);
}

export function updateEntity(
  entities: Record<string, LocalEntity>,
  id: string,
  updates: Partial<LocalEntity>,
): { entities: Record<string, LocalEntity>; updated: LocalEntity | null } {
  const entity = entities[id];
  if (!entity) return { entities, updated: null };

  let updated = {
    ...entity,
    ...updates,
    updatedAt: systemClock.now(),
    modifiedAt: systemClock.now(),
    // createdAt is preserved via the spread above; never overwritten on update.
  } as LocalEntity;

  for (const key of Object.keys(updates) as (keyof LocalEntity)[]) {
    if (updates[key] === undefined) {
      delete updated[key];
    }
  }

  if (updated.parent) {
    updated.parent = sanitizeId(updated.parent);
  }

  updated = applyAutoLabels(updated);

  return {
    entities: { ...entities, [id]: updated },
    updated,
  };
}

export async function deleteEntity(
  vaultDir: FileSystemDirectoryHandle,
  entities: Record<string, LocalEntity>,
  id: string,
  inboundConnections?: Record<string, { sourceId: string; connection: any }[]>,
  childrenIds?: string[],
): Promise<{
  entities: Record<string, LocalEntity>;
  deletedEntity: LocalEntity | null;
  modifiedIds: string[];
}> {
  const entity = entities[id];
  if (!entity) return { entities, deletedEntity: null, modifiedIds: [] };

  await deleteEntityFiles(vaultDir, entity, entities);

  // 3. Remove from memory
  const newEntities = { ...entities };
  delete newEntities[id];

  // 4. Cleanup connections FROM other nodes TO this node
  // Since inboundConnections is now derived or state-managed, we can surgically target only affected entities.
  const modifiedIds: string[] = [];
  let targetIdsToCleanup: Set<string>;

  if (inboundConnections) {
    const incomingSourceIds =
      inboundConnections[id]?.map((c) => c.sourceId) || [];

    let childIds = childrenIds;
    if (!childIds) {
      childIds = [];
      for (const entityId in newEntities) {
        if (newEntities[entityId].parent === id) {
          childIds.push(entityId);
        }
      }
    }

    targetIdsToCleanup = new Set([...incomingSourceIds, ...childIds]);
  } else {
    targetIdsToCleanup = new Set(Object.keys(newEntities));
  }

  for (const sourceId of targetIdsToCleanup) {
    const sourceEntity = newEntities[sourceId];
    if (!sourceEntity) continue;
    let isModified = false;
    const updatedEntity = { ...sourceEntity };

    const hasConnection = sourceEntity.connections.some((c) => c.target === id);
    if (hasConnection) {
      updatedEntity.connections = sourceEntity.connections.filter(
        (c) => c.target !== id,
      );
      isModified = true;
    }

    if (sourceEntity.parent === id) {
      updatedEntity.parent = undefined;
      isModified = true;
    }

    if (isModified) {
      newEntities[sourceId] = updatedEntity;
      modifiedIds.push(sourceId);
    }
  }

  return {
    entities: newEntities,
    deletedEntity: entity,
    modifiedIds,
  };
}

function collectEntityMediaPaths(
  entity: Pick<LocalEntity, "image" | "thumbnail" | "images">,
): string[] {
  const paths = new Set<string>();
  const add = (value: unknown) => {
    if (
      typeof value === "string" &&
      value.length > 0 &&
      !/^(?:https?:|data:|blob:)/i.test(value.trim())
    ) {
      const normalized = normalizeImagePathKey(value);
      if (normalized) paths.add(normalized);
    }
  };
  add(entity.image);
  add(entity.thumbnail);
  if (Array.isArray(entity.images)) {
    for (const attachment of entity.images) {
      add(attachment?.image);
      add(attachment?.thumbnail);
    }
  }
  return [...paths];
}

/**
 * Collects all vault-relative media paths referenced by entities NOT in `excludedIds`.
 * Build once before a single or bulk deletion so shared-file checks are O(E + D)
 * instead of O(D * E) and files shared only among deleted entities are cleaned up.
 */
export function collectSurvivingMediaPaths(
  entities: Record<string, LocalEntity> | readonly LocalEntity[],
  excludedIds: ReadonlySet<string> = new Set(),
): Set<string> {
  const shared = new Set<string>();
  const list = Array.isArray(entities) ? entities : Object.values(entities);
  for (const other of list) {
    if (!other || excludedIds.has(other.id)) continue;
    for (const mediaPath of collectEntityMediaPaths(other)) {
      shared.add(mediaPath);
    }
  }
  return shared;
}

function isReadonlySet(value: unknown): value is ReadonlySet<string> {
  return value instanceof Set;
}

export async function deleteEntityDocument(
  vaultDir: FileSystemDirectoryHandle,
  entity: LocalEntity,
): Promise<void> {
  const path = entity._path || [`${entity.id}.md`];
  await deleteOpfsEntry(vaultDir, path, vaultDir.name);
}

/**
 * Deletes deduplicated vault-relative media files referenced by `entities`
 * that are absent from `survivingMediaPaths`.
 */
export async function deleteUnreferencedEntityMedia(
  vaultDir: FileSystemDirectoryHandle,
  entities: readonly LocalEntity[],
  survivingMediaPaths: ReadonlySet<string>,
): Promise<void> {
  const candidatePaths = new Set<string>();
  for (const entity of entities) {
    for (const mediaPath of collectEntityMediaPaths(entity)) {
      if (!survivingMediaPaths.has(mediaPath)) {
        candidatePaths.add(mediaPath);
      }
    }
  }
  for (const mediaPath of candidatePaths) {
    try {
      await deleteOpfsEntry(vaultDir, mediaPath.split("/"), vaultDir.name);
    } catch (e) {
      console.warn("Failed to delete entity media file", e);
    }
  }
}

export async function deleteEntityFiles(
  vaultDir: FileSystemDirectoryHandle,
  entity: LocalEntity,
  sharedMediaPathsOrEntities?:
    | ReadonlySet<string>
    | Record<string, LocalEntity>
    | readonly LocalEntity[],
): Promise<void> {
  await deleteEntityDocument(vaultDir, entity);

  const sharedPaths = isReadonlySet(sharedMediaPathsOrEntities)
    ? sharedMediaPathsOrEntities
    : sharedMediaPathsOrEntities
      ? collectSurvivingMediaPaths(
          sharedMediaPathsOrEntities,
          new Set([entity.id]),
        )
      : new Set<string>();

  await deleteUnreferencedEntityMedia(vaultDir, [entity], sharedPaths);
}

export function applyBatchDelete(
  entities: Record<string, LocalEntity>,
  ids: string[],
  inboundConnections: Record<
    string,
    { sourceId: string; connection: any }[]
  > = {},
  parentToChildren: Record<string, string[]> = {},
): {
  entities: Record<string, LocalEntity>;
  deletedIds: string[];
  modified: Record<string, LocalEntity>;
} {
  const deleted = new Set(ids.filter((id) => entities[id]));
  if (deleted.size === 0) {
    return { entities, deletedIds: [], modified: {} };
  }

  const affected = new Set<string>();
  for (const id of deleted) {
    for (const inbound of inboundConnections[id] ?? []) {
      if (!deleted.has(inbound.sourceId)) affected.add(inbound.sourceId);
    }
    for (const childId of parentToChildren[id] ?? []) {
      if (!deleted.has(childId)) affected.add(childId);
    }
  }

  const nextEntities = { ...entities };
  for (const id of deleted) delete nextEntities[id];

  const modified: Record<string, LocalEntity> = {};
  for (const id of affected) {
    const entity = nextEntities[id];
    if (!entity) continue;
    const nextConnections = entity.connections.filter(
      (connection) => !deleted.has(connection.target),
    );
    const nextParent =
      entity.parent && deleted.has(entity.parent) ? undefined : entity.parent;

    if (
      nextConnections.length !== entity.connections.length ||
      nextParent !== entity.parent
    ) {
      const updated = {
        ...entity,
        connections: nextConnections,
        parent: nextParent,
        updatedAt: systemClock.now(),
        modifiedAt: systemClock.now(),
      } as LocalEntity;
      nextEntities[id] = updated;
      modified[id] = updated;
    }
  }

  return {
    entities: nextEntities,
    deletedIds: [...deleted],
    modified,
  };
}

export function addLabel(
  entities: Record<string, LocalEntity>,
  id: string,
  label: string,
): { entities: Record<string, LocalEntity>; updated: LocalEntity | null } {
  const entity = entities[id];
  if (!entity) return { entities, updated: null };

  const normalizedLabel = label.trim().toLowerCase();
  if (!normalizedLabel) return { entities, updated: null };

  const labels = entity.labels || [];
  if (labels.some((l) => l.toLowerCase() === normalizedLabel))
    return { entities, updated: null };

  const updated = {
    ...entity,
    labels: [...labels, normalizedLabel],
    updatedAt: systemClock.now(),
    modifiedAt: systemClock.now(),
  } as LocalEntity;
  return {
    entities: { ...entities, [id]: updated },
    updated,
  };
}

export function removeLabel(
  entities: Record<string, LocalEntity>,
  id: string,
  label: string,
): { entities: Record<string, LocalEntity>; updated: LocalEntity | null } {
  const entity = entities[id];
  if (!entity) return { entities, updated: null };

  const normalizedLabel = label.trim().toLowerCase();
  const labels = entity.labels || [];
  if (!labels.some((l) => l.toLowerCase() === normalizedLabel))
    return { entities, updated: null };

  const updated = {
    ...entity,
    labels: labels.filter((l) => l.toLowerCase() !== normalizedLabel),
    updatedAt: systemClock.now(),
    modifiedAt: systemClock.now(),
  } as LocalEntity;
  return {
    entities: { ...entities, [id]: updated },
    updated,
  };
}

export function addConnection(
  entities: Record<string, LocalEntity>,
  sourceId: string,
  targetId: string,
  type: string,
  label?: string,
  strength: number = 1.0,
  options: { hidden?: boolean } = {},
): {
  entities: Record<string, LocalEntity>;
  updatedSource: LocalEntity | null;
} {
  const source = entities[sourceId];
  if (!source) return { entities, updatedSource: null };

  // A hidden link is created hidden, so it is never saved in a visible state.
  const connection: Connection = {
    target: targetId,
    type,
    label,
    strength,
    ...(options.hidden ? { hidden: true } : {}),
  };

  const updatedSource = {
    ...source,
    connections: [...(source.connections ?? []), connection],
    updatedAt: systemClock.now(),
    modifiedAt: systemClock.now(),
  } as LocalEntity;

  return {
    entities: { ...entities, [sourceId]: updatedSource },
    updatedSource,
  };
}

/**
 * Whether a connection is the one a reader picked. Two links of one type can
 * join the same entries, told apart only by the label shown, which is the type
 * when there is none. Without `label`, every link of the type matches.
 */
function isSameLink(
  c: Connection,
  targetId: string,
  type: string,
  label: string | undefined,
): boolean {
  return (
    c.target === targetId &&
    c.type === type &&
    (label === undefined ||
      normalizeLabel(c.label || c.type) === normalizeLabel(label || type))
  );
}

export function updateConnection(
  entities: Record<string, LocalEntity>,
  sourceId: string,
  targetId: string,
  oldType: string,
  newType: string,
  newLabel?: string,
  oldLabel?: string,
): {
  entities: Record<string, LocalEntity>;
  updatedSource: LocalEntity | null;
} {
  const source = entities[sourceId];
  if (!source) return { entities, updatedSource: null };

  let found = oldLabel === undefined;
  const connections = (source.connections ?? []).map((c) => {
    if (isSameLink(c, targetId, oldType, oldLabel)) {
      found = true;
      return { ...c, type: newType, label: newLabel };
    }
    return c;
  });
  if (!found) return { entities, updatedSource: null };

  const updatedSource = {
    ...source,
    connections,
    updatedAt: systemClock.now(),
    modifiedAt: systemClock.now(),
  } as LocalEntity;

  return {
    entities: { ...entities, [sourceId]: updatedSource },
    updatedSource,
  };
}

function normalizeLabel(label: string | undefined): string {
  return (label ?? "").trim().toLowerCase();
}

export interface ConnectionVisibilityTarget {
  sourceId: string;
  targetId: string;
  type: string;
  hidden: boolean;
  /** When given, only connections with this normalized label change. */
  label?: string;
}

export interface ConnectionVisibilityChange {
  sourceId: string;
  targetId: string;
  type: string;
  label?: string;
  hidden: boolean;
}

interface NormalizedVisibilityRule {
  key: string;
  targetId: string;
  type: string;
  hidden: boolean;
  wantedLabel: string | null;
}

function applyVisibilityToSource(
  source: LocalEntity,
  rules: Map<string, NormalizedVisibilityRule>,
  now: number,
): {
  updatedSource: LocalEntity | null;
  lastConnection: Connection | null;
  changes: ConnectionVisibilityChange[];
} {
  const exactRules = new Map<string, NormalizedVisibilityRule>();
  const wildcardRules = new Map<string, NormalizedVisibilityRule>();
  for (const rule of rules.values()) {
    if (rule.wantedLabel === null) {
      wildcardRules.set(`${rule.targetId}\0${rule.type}`, rule);
    } else {
      exactRules.set(
        `${rule.targetId}\0${rule.type}\0${rule.wantedLabel}`,
        rule,
      );
    }
  }

  const matchedRuleKeys = new Set<string>();
  const recordedChangeKeys = new Set<string>();
  const changes: ConnectionVisibilityChange[] = [];
  let lastConnection: Connection | null = null;

  const connections = (source.connections ?? []).map((c) => {
    const target = c.target;
    const type = c.type;
    const exact = exactRules.get(
      `${target}\0${type}\0${normalizeLabel(c.label)}`,
    );
    const wildcard = wildcardRules.get(`${target}\0${type}`);
    const matched = exact ?? wildcard;
    if (!matched) return c;
    if (exact) matchedRuleKeys.add(exact.key);
    if (wildcard) matchedRuleKeys.add(wildcard.key);

    // An unhidden connection drops the flag rather than storing `false`, so
    // the note's frontmatter stays as it was before it was ever hidden.
    const { hidden: _previous, ...rest } = c;
    const next = matched.hidden ? { ...rest, hidden: true } : rest;
    lastConnection = next;

    const changeKey = `${target}\0${type}\0${normalizeLabel(c.label)}`;
    if (!recordedChangeKeys.has(changeKey)) {
      recordedChangeKeys.add(changeKey);
      changes.push({
        sourceId: source.id,
        targetId: target,
        type,
        label: next.label,
        hidden: matched.hidden,
      });
    }
    return next;
  });

  if (matchedRuleKeys.size !== rules.size || !lastConnection) {
    return { updatedSource: null, lastConnection: null, changes: [] };
  }

  const updatedSource = {
    ...source,
    connections,
    updatedAt: now,
    modifiedAt: now,
  } as LocalEntity;

  return { updatedSource, lastConnection, changes };
}

function toRuleMap(
  targets: ConnectionVisibilityTarget[],
): Map<string, Map<string, NormalizedVisibilityRule>> {
  const bySource = new Map<string, Map<string, NormalizedVisibilityRule>>();
  for (const target of targets) {
    const wantedLabel =
      target.label === undefined ? null : normalizeLabel(target.label);
    const key =
      wantedLabel === null
        ? `${target.targetId}\0${target.type}\0*`
        : `${target.targetId}\0${target.type}\0L:${wantedLabel}`;
    let rules = bySource.get(target.sourceId);
    if (!rules) {
      rules = new Map();
      bySource.set(target.sourceId, rules);
    }
    rules.set(key, {
      key,
      targetId: target.targetId,
      type: target.type,
      hidden: target.hidden,
      wantedLabel,
    });
  }
  return bySource;
}

export function setConnectionsHidden(
  entities: Record<string, LocalEntity>,
  targets: ConnectionVisibilityTarget[],
): {
  entities: Record<string, LocalEntity>;
  updatedSources: LocalEntity[];
  changes: ConnectionVisibilityChange[];
  ok: boolean;
} {
  if (targets.length === 0) {
    return { entities, updatedSources: [], changes: [], ok: false };
  }

  const bySource = toRuleMap(targets);
  const now = systemClock.now();
  const nextEntities = { ...entities };
  const updatedSources: LocalEntity[] = [];
  const changes: ConnectionVisibilityChange[] = [];

  for (const [sourceId, rules] of bySource) {
    const source = entities[sourceId];
    if (!source) {
      return { entities, updatedSources: [], changes: [], ok: false };
    }
    const applied = applyVisibilityToSource(source, rules, now);
    if (!applied.updatedSource) {
      return { entities, updatedSources: [], changes: [], ok: false };
    }
    nextEntities[sourceId] = applied.updatedSource;
    updatedSources.push(applied.updatedSource);
    changes.push(...applied.changes);
  }

  return { entities: nextEntities, updatedSources, changes, ok: true };
}

export function setConnectionHidden(
  entities: Record<string, LocalEntity>,
  sourceId: string,
  targetId: string,
  type: string,
  hidden: boolean,
  /** When given, only the connection with this label changes. */
  label?: string,
): {
  entities: Record<string, LocalEntity>;
  updatedSource: LocalEntity | null;
  updatedConnection: Connection | null;
} {
  const source = entities[sourceId];
  if (!source) {
    return { entities, updatedSource: null, updatedConnection: null };
  }

  const rules = toRuleMap([
    {
      sourceId,
      targetId,
      type,
      hidden,
      ...(label === undefined ? {} : { label }),
    },
  ]).get(sourceId)!;
  const applied = applyVisibilityToSource(source, rules, systemClock.now());
  if (!applied.updatedSource || !applied.lastConnection) {
    return { entities, updatedSource: null, updatedConnection: null };
  }

  return {
    entities: { ...entities, [sourceId]: applied.updatedSource },
    updatedSource: applied.updatedSource,
    updatedConnection: applied.lastConnection,
  };
}

export function removeConnection(
  entities: Record<string, LocalEntity>,
  sourceId: string,
  targetId: string,
  type: string,
  label?: string,
): {
  entities: Record<string, LocalEntity>;
  updatedSource: LocalEntity | null;
} {
  const source = entities[sourceId];
  if (!source) return { entities, updatedSource: null };

  const connections = (source.connections ?? []).filter(
    (c) => !isSameLink(c, targetId, type, label),
  );
  if (
    label !== undefined &&
    connections.length === (source.connections?.length ?? 0)
  )
    return { entities, updatedSource: null };

  const updatedSource = {
    ...source,
    connections,
    updatedAt: systemClock.now(),
    modifiedAt: systemClock.now(),
  } as LocalEntity;

  return {
    entities: { ...entities, [sourceId]: updatedSource },
    updatedSource,
  };
}

export function bulkAddLabel(
  entities: Record<string, LocalEntity>,
  ids: string[],
  label: string,
): { entities: Record<string, LocalEntity>; modifiedIds: string[] } {
  const newEntities = { ...entities };
  const modifiedIds: string[] = [];
  const normalizedLabel = label.trim().toLowerCase();

  for (const id of ids) {
    const entity = newEntities[id];
    if (!entity) continue;
    const labels = entity.labels || [];
    if (labels.some((l) => l.toLowerCase() === normalizedLabel)) continue;

    newEntities[id] = {
      ...entity,
      labels: [...labels, normalizedLabel],
      updatedAt: systemClock.now(),
      modifiedAt: systemClock.now(),
    } as LocalEntity;
    modifiedIds.push(id);
  }

  return { entities: newEntities, modifiedIds };
}

export function bulkRemoveLabel(
  entities: Record<string, LocalEntity>,
  ids: string[],
  label: string,
): { entities: Record<string, LocalEntity>; modifiedIds: string[] } {
  const newEntities = { ...entities };
  const modifiedIds: string[] = [];
  const normalizedLabel = label.trim().toLowerCase();

  for (const id of ids) {
    const entity = newEntities[id];
    if (!entity) continue;
    const labels = entity.labels || [];
    if (!labels.some((l) => l.toLowerCase() === normalizedLabel)) continue;

    newEntities[id] = {
      ...entity,
      labels: labels.filter((l) => l.toLowerCase() !== normalizedLabel),
      updatedAt: systemClock.now(),
      modifiedAt: systemClock.now(),
    } as LocalEntity;
    modifiedIds.push(id);
  }

  return { entities: newEntities, modifiedIds };
}

/**
 * Renames a label on every entity that has it. Labels are compared without
 * regard to case and stored trimmed and lower-cased, like every other label
 * operation. If an entity already has the new label, the old one is simply
 * dropped, so renaming into an existing label merges them without a duplicate.
 */
export function renameLabel(
  entities: Record<string, LocalEntity>,
  from: string,
  to: string,
): { entities: Record<string, LocalEntity>; modifiedIds: string[] } {
  const fromKey = from.trim().toLowerCase();
  const toKey = to.trim().toLowerCase();
  if (!fromKey || !toKey || fromKey === toKey) {
    return { entities, modifiedIds: [] };
  }

  const newEntities = { ...entities };
  const modifiedIds: string[] = [];

  for (const [id, entity] of Object.entries(entities)) {
    const labels = entity.labels || [];
    if (!labels.some((l) => l.toLowerCase() === fromKey)) continue;

    const seen = new Set<string>();
    const renamed = labels
      .map((l) => (l.toLowerCase() === fromKey ? toKey : l))
      .filter((l) => {
        const key = l.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

    newEntities[id] = {
      ...entity,
      labels: renamed,
      updatedAt: systemClock.now(),
      modifiedAt: systemClock.now(),
    } as LocalEntity;
    modifiedIds.push(id);
  }

  return {
    entities: modifiedIds.length > 0 ? newEntities : entities,
    modifiedIds,
  };
}

export function batchCreateEntities(
  entities: Record<string, LocalEntity>,
  newEntitiesList: BatchCreateInput[],
): { entities: Record<string, LocalEntity>; created: LocalEntity[] } {
  const newEntities = { ...entities };
  const created: LocalEntity[] = [];

  for (const item of newEntitiesList) {
    let entity: LocalEntity;

    if ("id" in item) {
      entity = {
        ...item,
        type: (item as Partial<Entity>).type || "note",
        updatedAt: systemClock.now(),
        createdAt: (item as Partial<Entity>).createdAt ?? systemClock.now(),
        modifiedAt: systemClock.now(),
      } as LocalEntity;
    } else {
      entity = createEntity(
        item.title,
        item.type as any,
        item.initialData,
        newEntities,
      );
    }

    newEntities[entity.id] = entity;
    created.push(entity);
  }

  return { entities: newEntities, created };
}

export function detectCycle(
  entityId: string,
  potentialParentId: string | undefined,
  entities: Record<string, LocalEntity>,
): boolean {
  if (!potentialParentId) return false;
  if (entityId === potentialParentId) return true;

  let currentId: string | undefined = potentialParentId;
  const visited = new Set<string>();

  while (currentId) {
    if (visited.has(currentId)) {
      return true;
    }
    visited.add(currentId);

    if (currentId === entityId) {
      return true;
    }

    const currentEntity: LocalEntity | undefined = entities[currentId];
    currentId = currentEntity?.parent;
  }

  return false;
}
