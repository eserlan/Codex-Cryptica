import { z } from "zod";
import { debugStore } from "../debug.svelte";
import * as vaultEntities from "./entities";
import type {
  ConnectionVisibilityChange,
  ConnectionVisibilityTarget,
} from "./entities";
import {
  loadVisibilityJournalFromDisk,
  saveVisibilityJournalToDisk,
} from "./io";
import type { LocalEntity } from "./types";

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

const VisibilityJournalSchema = z.array(VisibilityJournalEntrySchema);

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
      return parsed.data;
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

export function appendVisibilityJournalEntry(
  adapter: ConnectionVisibilityJournalAdapter,
  vaultId: string,
  entry: VisibilityJournalEntry,
): Promise<void> {
  return serializeForVault(vaultId, async () => {
    const entries = await adapter.read(vaultId);
    await adapter.write(vaultId, [...entries, entry]);
  });
}

export function removeVisibilityJournalEntry(
  adapter: ConnectionVisibilityJournalAdapter,
  vaultId: string,
  entryId: string,
): Promise<void> {
  return serializeForVault(vaultId, async () => {
    const entries = await adapter.read(vaultId);
    const next = entries.filter((entry) => entry.id !== entryId);
    if (next.length === entries.length) return;
    await adapter.write(vaultId, next);
  });
}

/**
 * Applies `hidden: true` for each target that currently exists in `entities`.
 * Skips missing entities/connections so one deleted target cannot block hiding
 * the remaining links in a journal entry.
 */
export function applyFailClosedTargets(
  entities: Record<string, LocalEntity>,
  targets: ConnectionVisibilityTarget[],
): {
  entities: Record<string, LocalEntity>;
  updatedSources: LocalEntity[];
  patches: Record<string, Partial<LocalEntity>>;
} {
  let nextEntities = entities;
  const updatedById = new Map<string, LocalEntity>();

  for (const target of targets) {
    const forceHidden: ConnectionVisibilityTarget = { ...target, hidden: true };
    const applied = vaultEntities.setConnectionsHidden(nextEntities, [
      forceHidden,
    ]);
    if (!applied.ok || applied.updatedSources.length === 0) continue;
    nextEntities = applied.entities;
    for (const source of applied.updatedSources) {
      updatedById.set(source.id, source);
    }
  }

  const patches: Record<string, Partial<LocalEntity>> = {};
  for (const [id, source] of updatedById) {
    patches[id] = { connections: source.connections };
  }
  return {
    entities: nextEntities,
    updatedSources: [...updatedById.values()],
    patches,
  };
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
): Promise<boolean> {
  let allSaved = true;
  for (const source of sources) {
    try {
      await persistEntity(source);
    } catch (error) {
      allSaved = false;
      debugStore.warn(
        `[VisibilityJournal] Failed to recover ${source.id}.`,
        error,
      );
    }
  }
  return allSaved;
}

async function writeJournalRemainingSafely(
  adapter: ConnectionVisibilityJournalAdapter,
  vaultId: string,
  remaining: VisibilityJournalEntry[],
): Promise<void> {
  try {
    await adapter.write(vaultId, remaining);
  } catch (error) {
    debugStore.warn(
      "[VisibilityJournal] Failed to update journal after recovery.",
      error,
    );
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

    let working = entities;
    const updatedEntities: Record<string, LocalEntity> = {};
    const remaining: VisibilityJournalEntry[] = [];
    let recoveredCount = 0;

    for (const entry of entries) {
      const applied = applyFailClosedTargets(working, entry.failClosedTargets);
      working = applied.entities;
      for (const source of applied.updatedSources) {
        entities[source.id] = source;
        updatedEntities[source.id] = source;
      }

      if (readOnly) {
        remaining.push(entry);
        continue;
      }
      if (
        await persistRecoveredSources(applied.updatedSources, persistEntity)
      ) {
        recoveredCount++;
      } else {
        remaining.push(entry);
      }
    }

    if (!readOnly && remaining.length !== entries.length) {
      await writeJournalRemainingSafely(adapter, vaultId, remaining);
    }

    return {
      recoveredCount,
      remainingCount: remaining.length,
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
