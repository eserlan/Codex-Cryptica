import { z } from "zod";
import { debugStore } from "../debug.svelte";
import { systemClock } from "#lib/utils/runtime-deps.js";
import type {
  ConnectionVisibilityChange,
  ConnectionVisibilityTarget,
} from "./entities";
import {
  loadVisibilityJournalFromDisk,
  saveVisibilityJournalToDisk,
} from "./io";
import type { LocalEntity } from "./types";

export const MAX_VISIBILITY_JOURNAL_ENTRIES = 256;
export const MAX_VISIBILITY_JOURNAL_TARGETS = 1024;
export const MAX_VISIBILITY_JOURNAL_BYTES = 64 * 1024;

export class VisibilityJournalCapacityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VisibilityJournalCapacityError";
  }
}

const VisibilityJournalTargetSchema = z.object({
  sourceId: z.string(),
  targetId: z.string(),
  type: z.string(),
  hidden: z.boolean(),
  label: z.string().optional(),
});

const VisibilityJournalEntrySchema = z.object({
  id: z.string(),
  failClosedTargets: z.array(VisibilityJournalTargetSchema),
});

const VisibilityJournalV2Schema = z.object({
  version: z.literal(2),
  entries: z.array(VisibilityJournalEntrySchema),
});

const VisibilityJournalLegacySchema = z.array(VisibilityJournalEntrySchema);

const VisibilityJournalSchema = z.union([
  VisibilityJournalV2Schema,
  VisibilityJournalLegacySchema,
]);

export interface VisibilityJournalEntry {
  id: string;
  /** Connections forced to `hidden: true` if a multi-owner batch is interrupted or rollback fails. */
  failClosedTargets: ConnectionVisibilityTarget[];
}

export interface ConnectionVisibilityJournalAdapter {
  read: (vaultId: string) => Promise<VisibilityJournalEntry[]>;
  write: (vaultId: string, entries: VisibilityJournalEntry[]) => Promise<void>;
}

const vaultQueues = new Map<string, Promise<unknown>>();

function serializeForVault<T>(
  vaultId: string,
  task: () => Promise<T>,
): Promise<T> {
  const prev = vaultQueues.get(vaultId) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  vaultQueues.set(vaultId, next);
  return next.finally(() => {
    if (vaultQueues.get(vaultId) === next) {
      vaultQueues.delete(vaultId);
    }
  });
}

export function createOpfsVisibilityJournalAdapter(
  getVaultHandle: (
    vaultId: string,
  ) => Promise<FileSystemDirectoryHandle | undefined>,
): ConnectionVisibilityJournalAdapter {
  return {
    async read(vaultId) {
      const handle = await getVaultHandle(vaultId);
      if (!handle) return [];
      const raw = await loadVisibilityJournalFromDisk(handle);
      const parsed = VisibilityJournalSchema.safeParse(raw);
      if (!parsed.success) {
        debugStore.warn(
          "[VisibilityJournal] Invalid journal payload; leaving file untouched.",
          parsed.error,
        );
        throw new Error("Invalid connection visibility journal");
      }
      return Array.isArray(parsed.data) ? parsed.data : parsed.data.entries;
    },
    async write(vaultId, entries) {
      const handle = await getVaultHandle(vaultId);
      if (!handle) {
        throw new Error("Vault handle unavailable for visibility journal");
      }
      await saveVisibilityJournalToDisk(handle, vaultId, entries);
    },
  };
}

function canonicalTargetKey(target: ConnectionVisibilityTarget): string {
  if (target.label === undefined) {
    return `w\0${target.sourceId}\0${target.targetId}\0${target.type}`;
  }
  return `e\0${target.sourceId}\0${target.targetId}\0${target.type}\0${normalizeLabel(target.label)}`;
}

function deduplicateTargets(targets: readonly ConnectionVisibilityTarget[]): {
  targets: ConnectionVisibilityTarget[];
  keys: Set<string>;
} {
  const byKey = new Map<string, ConnectionVisibilityTarget>();
  for (const target of targets) {
    byKey.set(canonicalTargetKey(target), target);
  }
  return {
    targets: [...byKey.values()],
    keys: new Set(byKey.keys()),
  };
}

function coalesceVisibilityJournalEntries(
  existing: readonly VisibilityJournalEntry[],
  incoming: VisibilityJournalEntry,
): VisibilityJournalEntry[] {
  const { targets: dedupedTargets, keys: incomingKeys } = deduplicateTargets(
    incoming.failClosedTargets,
  );
  const next: VisibilityJournalEntry[] = [];

  for (const entry of existing) {
    if (entry.id === incoming.id) continue;
    if (entry.failClosedTargets.length === 0 || incomingKeys.size === 0) {
      next.push(entry);
      continue;
    }
    const remainingTargets = entry.failClosedTargets.filter(
      (target) => !incomingKeys.has(canonicalTargetKey(target)),
    );
    if (remainingTargets.length === 0) continue;
    next.push(
      remainingTargets.length === entry.failClosedTargets.length
        ? entry
        : { ...entry, failClosedTargets: remainingTargets },
    );
  }

  next.push({ id: incoming.id, failClosedTargets: dedupedTargets });
  return next;
}

function assertVisibilityJournalWithinCapacity(
  entries: readonly VisibilityJournalEntry[],
): void {
  if (entries.length > MAX_VISIBILITY_JOURNAL_ENTRIES) {
    throw new VisibilityJournalCapacityError(
      `Connection visibility journal entry limit (${MAX_VISIBILITY_JOURNAL_ENTRIES}) exceeded`,
    );
  }
  let targetCount = 0;
  for (const entry of entries) {
    targetCount += entry.failClosedTargets.length;
  }
  if (targetCount > MAX_VISIBILITY_JOURNAL_TARGETS) {
    throw new VisibilityJournalCapacityError(
      `Connection visibility journal target limit (${MAX_VISIBILITY_JOURNAL_TARGETS}) exceeded`,
    );
  }
  const encodedBytes = new TextEncoder().encode(
    JSON.stringify({ version: 2, entries }),
  ).byteLength;
  if (encodedBytes > MAX_VISIBILITY_JOURNAL_BYTES) {
    throw new VisibilityJournalCapacityError(
      `Connection visibility journal size limit (${MAX_VISIBILITY_JOURNAL_BYTES} bytes) exceeded`,
    );
  }
}

export function appendVisibilityJournalEntry(
  adapter: ConnectionVisibilityJournalAdapter,
  vaultId: string,
  entry: VisibilityJournalEntry,
): Promise<void> {
  return serializeForVault(vaultId, async () => {
    const entries = await adapter.read(vaultId);
    const next = coalesceVisibilityJournalEntries(entries, entry);
    assertVisibilityJournalWithinCapacity(next);
    await adapter.write(vaultId, next);
  });
}

export function removeVisibilityJournalEntry(
  adapter: ConnectionVisibilityJournalAdapter,
  vaultId: string,
  entryId: string,
): Promise<void> {
  return retireVisibilityJournalEntries(adapter, vaultId, {
    removeEntryId: entryId,
  });
}

function buildSupersededMatchers(
  changes: readonly ConnectionVisibilityChange[],
): { exact: Set<string>; wildcard: Set<string> } {
  const exact = new Set<string>();
  const wildcard = new Set<string>();
  for (const change of changes) {
    exact.add(
      `${change.sourceId}\0${change.targetId}\0${change.type}\0${normalizeLabel(change.label)}`,
    );
    wildcard.add(`${change.sourceId}\0${change.targetId}\0${change.type}`);
  }
  return { exact, wildcard };
}

function isTargetSuperseded(
  target: ConnectionVisibilityTarget,
  matchers: { exact: Set<string>; wildcard: Set<string> },
): boolean {
  if (target.label === undefined) {
    return matchers.wildcard.has(
      `${target.sourceId}\0${target.targetId}\0${target.type}`,
    );
  }
  return matchers.exact.has(
    `${target.sourceId}\0${target.targetId}\0${target.type}\0${normalizeLabel(target.label)}`,
  );
}

function pruneEntryTargets(
  entry: VisibilityJournalEntry,
  matchers: { exact: Set<string>; wildcard: Set<string> },
): { entry: VisibilityJournalEntry | null; changed: boolean } {
  const remainingTargets = entry.failClosedTargets.filter(
    (target) => !isTargetSuperseded(target, matchers),
  );
  if (remainingTargets.length === entry.failClosedTargets.length) {
    return { entry, changed: false };
  }
  if (remainingTargets.length === 0) {
    return { entry: null, changed: true };
  }
  return {
    entry: { ...entry, failClosedTargets: remainingTargets },
    changed: true,
  };
}

/**
 * Atomically removes the current batch's journal entry (if any) and prunes any
 * targets superseded by a committed visibility mutation from older entries so
 * a subsequent reload cannot silently revert a committed reveal.
 */
export function retireVisibilityJournalEntries(
  adapter: ConnectionVisibilityJournalAdapter,
  vaultId: string,
  options: {
    removeEntryId?: string;
    supersededTargets?: readonly ConnectionVisibilityChange[];
  },
): Promise<void> {
  const { removeEntryId, supersededTargets = [] } = options;
  return serializeForVault(vaultId, async () => {
    const entries = await adapter.read(vaultId);
    if (entries.length === 0) return;

    const matchers =
      supersededTargets.length > 0
        ? buildSupersededMatchers(supersededTargets)
        : null;
    let changed = false;
    const next: VisibilityJournalEntry[] = [];

    for (const entry of entries) {
      if (removeEntryId && entry.id === removeEntryId) {
        changed = true;
        continue;
      }
      if (!matchers) {
        next.push(entry);
        continue;
      }
      const pruned = pruneEntryTargets(entry, matchers);
      changed = changed || pruned.changed;
      if (pruned.entry) next.push(pruned.entry);
    }

    if (changed) await adapter.write(vaultId, next);
  });
}

interface SourceFailClosedRules {
  exact: Set<string>;
  wildcard: Set<string>;
}

function groupFailClosedTargetsBySource(
  entities: Record<string, LocalEntity>,
  targets: ConnectionVisibilityTarget[],
): Map<string, SourceFailClosedRules> {
  const bySource = new Map<string, SourceFailClosedRules>();
  for (const target of targets) {
    const source = entities[target.sourceId];
    if (!source?.connections?.length) continue;
    let rules = bySource.get(target.sourceId);
    if (!rules) {
      rules = { exact: new Set(), wildcard: new Set() };
      bySource.set(target.sourceId, rules);
    }
    if (target.label === undefined) {
      rules.wildcard.add(`${target.targetId}\0${target.type}`);
    } else {
      rules.exact.add(
        `${target.targetId}\0${target.type}\0${normalizeLabel(target.label)}`,
      );
    }
  }
  return bySource;
}

function applyFailClosedRulesToSource(
  source: LocalEntity,
  rules: SourceFailClosedRules,
  now: number,
): LocalEntity | null {
  let matched = false;
  const nextConnections = (source.connections ?? []).map((conn) => {
    const exactKey = `${conn.target}\0${conn.type}\0${normalizeLabel(conn.label)}`;
    const wildcardKey = `${conn.target}\0${conn.type}`;
    if (!rules.exact.has(exactKey) && !rules.wildcard.has(wildcardKey)) {
      return conn;
    }
    matched = true;
    return conn.hidden === true ? conn : { ...conn, hidden: true };
  });
  if (!matched) return null;
  return {
    ...source,
    connections: nextConnections,
    updatedAt: now,
    modifiedAt: now,
  } as LocalEntity;
}

function applyFailClosedTargetsToSources(
  entities: Record<string, LocalEntity>,
  targets: ConnectionVisibilityTarget[],
): {
  updatedSources: LocalEntity[];
  patches: Record<string, Partial<LocalEntity>>;
} {
  if (targets.length === 0) return { updatedSources: [], patches: {} };
  const bySource = groupFailClosedTargetsBySource(entities, targets);
  if (bySource.size === 0) return { updatedSources: [], patches: {} };

  const now = systemClock.now();
  const updatedSources: LocalEntity[] = [];
  const patches: Record<string, Partial<LocalEntity>> = {};

  for (const [sourceId, rules] of bySource) {
    const updated = applyFailClosedRulesToSource(
      entities[sourceId],
      rules,
      now,
    );
    if (!updated) continue;
    updatedSources.push(updated);
    patches[sourceId] = { connections: updated.connections };
  }

  return { updatedSources, patches };
}

/**
 * Applies `hidden: true` for each target that currently exists in `entities` in
 * a single batched pass (at most one entity-map clone). Skips missing entities
 * and connections so one deleted target cannot block hiding remaining links.
 */
export function applyFailClosedTargets(
  entities: Record<string, LocalEntity>,
  targets: ConnectionVisibilityTarget[],
): {
  entities: Record<string, LocalEntity>;
  updatedSources: LocalEntity[];
  patches: Record<string, Partial<LocalEntity>>;
} {
  const { updatedSources, patches } = applyFailClosedTargetsToSources(
    entities,
    targets,
  );
  if (updatedSources.length === 0) {
    return { entities, updatedSources: [], patches: {} };
  }
  const nextEntities = { ...entities };
  for (const source of updatedSources) {
    nextEntities[source.id] = source;
  }
  return { entities: nextEntities, updatedSources, patches };
}

export interface RecoverVisibilityJournalResult {
  recoveredCount: number;
  remainingCount: number;
  updatedEntities: Record<string, LocalEntity>;
  readFailed?: boolean;
}

async function readJournalEntriesSafely(
  adapter: ConnectionVisibilityJournalAdapter,
  vaultId: string,
): Promise<{ entries: VisibilityJournalEntry[]; readFailed: boolean }> {
  try {
    return { entries: await adapter.read(vaultId), readFailed: false };
  } catch (error) {
    debugStore.warn(
      "[VisibilityJournal] Failed to read journal during recovery.",
      error,
    );
    return { entries: [], readFailed: true };
  }
}

async function persistRecoveredSources(
  sources: LocalEntity[],
  persistEntity: (entity: LocalEntity) => Promise<void>,
): Promise<Set<string>> {
  const failedIds = new Set<string>();
  for (const source of sources) {
    try {
      await persistEntity(source);
    } catch (error) {
      failedIds.add(source.id);
      debugStore.warn(
        `[VisibilityJournal] Failed to recover ${source.id}.`,
        error,
      );
    }
  }
  return failedIds;
}

async function writeJournalRemainingSafely(
  adapter: ConnectionVisibilityJournalAdapter,
  vaultId: string,
  remaining: VisibilityJournalEntry[],
): Promise<boolean> {
  try {
    await adapter.write(vaultId, remaining);
    return true;
  } catch (error) {
    debugStore.warn(
      "[VisibilityJournal] Failed to update journal after recovery.",
      error,
    );
    return false;
  }
}

/**
 * Replays any unresolved multi-owner visibility journal entries fail-closed:
 * forces every affected connection to `hidden: true` in memory immediately and
 * only clears an entry from disk once all updated owners persist successfully.
 */
export function recoverVisibilityJournal(params: {
  vaultId: string;
  adapter: ConnectionVisibilityJournalAdapter;
  entities: Record<string, LocalEntity>;
  persistEntity: (entity: LocalEntity) => Promise<void>;
  readOnly?: boolean;
}): Promise<RecoverVisibilityJournalResult> {
  const {
    vaultId,
    adapter,
    entities,
    persistEntity,
    readOnly = false,
  } = params;

  return serializeForVault(vaultId, async () => {
    const { entries, readFailed } = await readJournalEntriesSafely(
      adapter,
      vaultId,
    );
    if (readFailed) {
      return {
        recoveredCount: 0,
        remainingCount: 0,
        updatedEntities: {},
        readFailed: true,
      };
    }
    if (entries.length === 0) {
      return { recoveredCount: 0, remainingCount: 0, updatedEntities: {} };
    }

    const allTargets = entries.flatMap((entry) => entry.failClosedTargets);
    const applied = applyFailClosedTargetsToSources(entities, allTargets);
    const updatedEntities: Record<string, LocalEntity> = {};
    for (const source of applied.updatedSources) {
      entities[source.id] = source;
      updatedEntities[source.id] = source;
    }

    if (readOnly) {
      return {
        recoveredCount: 0,
        remainingCount: entries.length,
        updatedEntities,
      };
    }

    const failedIds = await persistRecoveredSources(
      applied.updatedSources,
      persistEntity,
    );
    const remaining =
      failedIds.size === 0
        ? []
        : entries.filter((entry) =>
            entry.failClosedTargets.some((t) => failedIds.has(t.sourceId)),
          );
    let recoveredCount = entries.length - remaining.length;
    let remainingCount = remaining.length;

    if (remaining.length !== entries.length) {
      const wrote = await writeJournalRemainingSafely(
        adapter,
        vaultId,
        remaining,
      );
      if (!wrote) {
        recoveredCount = 0;
        remainingCount = entries.length;
      }
    }

    return {
      recoveredCount,
      remainingCount,
      updatedEntities,
    };
  });
}

export function createVisibilityJournalEntryId(): string {
  return typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function normalizeLabel(label?: string): string {
  return (label ?? "").trim().toLowerCase();
}

function buildHiddenKeyMap(
  bases: Record<string, LocalEntity>,
): Map<string, Set<string>> {
  const hiddenByOwner = new Map<string, Set<string>>();
  for (const [ownerId, entity] of Object.entries(bases)) {
    const keys = new Set<string>();
    for (const conn of entity.connections ?? []) {
      if (conn.hidden === true) {
        keys.add(`${conn.target}\0${conn.type}\0${normalizeLabel(conn.label)}`);
      }
    }
    hiddenByOwner.set(ownerId, keys);
  }
  return hiddenByOwner;
}

export function collectFailClosedTargets(
  bases: Record<string, LocalEntity>,
  changes: ConnectionVisibilityChange[],
): ConnectionVisibilityTarget[] {
  const hiddenByOwner = buildHiddenKeyMap(bases);
  const targets: ConnectionVisibilityTarget[] = [];
  for (const change of changes) {
    const key = `${change.targetId}\0${change.type}\0${normalizeLabel(change.label)}`;
    if (!change.hidden && !hiddenByOwner.get(change.sourceId)?.has(key)) {
      continue;
    }
    targets.push({
      sourceId: change.sourceId,
      targetId: change.targetId,
      type: change.type,
      hidden: true,
      label: change.label ?? "",
    });
  }
  return targets;
}
