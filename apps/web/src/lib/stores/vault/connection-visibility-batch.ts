import {
  appendVisibilityJournalEntry,
  applyFailClosedTargets,
  collectFailClosedTargets,
  createVisibilityJournalEntryId,
  removeVisibilityJournalEntry,
  retireVisibilityJournalEntries,
  type VisibilityJournalEntry,
} from "./connection-visibility-journal";
import * as vaultEntities from "./entities";
import type {
  ConnectionVisibilityChange,
  ConnectionVisibilityTarget,
} from "./entities";
import type { EntityMutationContext } from "./entity-mutation-context";
import type { ImmediateSaveResult } from "./entity-persistence";
import type { LocalEntity } from "./types";

type StagedVisibilityBatch = ReturnType<
  typeof vaultEntities.setConnectionsHidden
>;

export interface VisibilityBatchCallbacks {
  publish: (
    updatedSources: LocalEntity[],
    changes: ConnectionVisibilityChange[],
  ) => void;
}

export async function persistAndCommitVisibilityBatch(
  context: EntityMutationContext,
  updates: ConnectionVisibilityTarget[],
  staged: StagedVisibilityBatch,
  vaultId: string,
  callbacks: VisibilityBatchCallbacks,
): Promise<boolean> {
  const bases: Record<string, LocalEntity> = {};
  for (const source of staged.updatedSources) {
    bases[source.id] = context.entities[source.id];
  }

  const failClosedTargets = collectFailClosedTargets(bases, staged.changes);
  const journalEntry = await writeJournalEntry(
    context,
    vaultId,
    staged.updatedSources.length,
    failClosedTargets,
  );
  if (journalEntry === "failed") return false;
  if (context.deps.activeVaultId() !== vaultId) return false;

  const persisted = await persistStagedSources(
    context,
    vaultId,
    staged.updatedSources,
    journalEntry,
    failClosedTargets,
  );
  if (!persisted) return false;

  const stillSameVault = context.deps.activeVaultId() === vaultId;
  const persistedById = new Map(persisted.map((r) => [r.id, r]));
  const allPersisted = staged.updatedSources.every(
    (entity) => persistedById.get(entity.id)?.ok === true,
  );
  if (!stillSameVault || !allPersisted) {
    if (stillSameVault) {
      await handleFailedVisibilityBatch(
        context,
        vaultId,
        staged.updatedSources,
        bases,
        persistedById,
        journalEntry,
        failClosedTargets,
      );
    }
    return false;
  }

  return commitVisibilityBatch(
    context,
    vaultId,
    updates,
    staged,
    bases,
    persistedById,
    journalEntry,
    failClosedTargets,
    callbacks,
  );
}

async function writeJournalEntry(
  context: EntityMutationContext,
  vaultId: string,
  ownerCount: number,
  failClosedTargets: ConnectionVisibilityTarget[],
): Promise<VisibilityJournalEntry | null | "failed"> {
  const journal = context.deps.persistence.visibilityJournal;
  if (!journal || ownerCount <= 1 || failClosedTargets.length === 0) {
    return null;
  }
  const entry: VisibilityJournalEntry = {
    id: createVisibilityJournalEntryId(),
    failClosedTargets,
  };
  try {
    await appendVisibilityJournalEntry(journal, vaultId, entry);
    return entry;
  } catch {
    return "failed";
  }
}

async function persistStagedSources(
  context: EntityMutationContext,
  vaultId: string,
  updatedSources: LocalEntity[],
  journalEntry: VisibilityJournalEntry | null,
  failClosedTargets: ConnectionVisibilityTarget[],
): Promise<ImmediateSaveResult[] | null> {
  try {
    return await context.deps.persistence.persistImmediately(
      updatedSources.map((entity) => ({ entity })),
      { vaultId },
    );
  } catch {
    if (journalEntry) {
      context.deps.invalidateDiskReconciliation?.(vaultId);
      applyFailClosedIfSameVault(context, vaultId, failClosedTargets);
    }
    return null;
  }
}

async function handleFailedVisibilityBatch(
  context: EntityMutationContext,
  vaultId: string,
  updatedSources: LocalEntity[],
  bases: Record<string, LocalEntity>,
  persistedById: Map<string, ImmediateSaveResult>,
  journalEntry: VisibilityJournalEntry | null,
  failClosedTargets: ConnectionVisibilityTarget[],
): Promise<void> {
  const rolledBack = await rollbackPersistedSources(
    context,
    vaultId,
    updatedSources,
    bases,
    persistedById,
  );
  const journal = context.deps.persistence.visibilityJournal;
  if (rolledBack && journal && journalEntry) {
    try {
      await removeVisibilityJournalEntry(journal, vaultId, journalEntry.id);
      return;
    } catch {
      // Journal entry stays on disk: fall through to fail-closed memory and
      // invalidate reconciliation so publish/P2P cannot treat disk as clean.
    }
  }
  if (journalEntry) {
    context.deps.invalidateDiskReconciliation?.(vaultId);
    applyFailClosedIfSameVault(context, vaultId, failClosedTargets);
  }
}

function findOvertakenIds(
  liveEntities: Record<string, LocalEntity>,
  updatedSources: LocalEntity[],
  bases: Record<string, LocalEntity>,
): string[] {
  return updatedSources
    .map((entity) => entity.id)
    .filter((id) => liveEntities[id] !== bases[id]);
}

async function commitVisibilityBatch(
  context: EntityMutationContext,
  vaultId: string,
  updates: ConnectionVisibilityTarget[],
  staged: StagedVisibilityBatch,
  bases: Record<string, LocalEntity>,
  persistedById: Map<string, ImmediateSaveResult>,
  journalEntry: VisibilityJournalEntry | null,
  failClosedTargets: ConnectionVisibilityTarget[],
  callbacks: VisibilityBatchCallbacks,
): Promise<boolean> {
  const liveEntities = context.entities;
  const overtakenIds = findOvertakenIds(
    liveEntities,
    staged.updatedSources,
    bases,
  );

  if (overtakenIds.length > 0) {
    const rebased = vaultEntities.setConnectionsHidden(liveEntities, updates);
    if (!rebased.ok) {
      await handleFailedVisibilityBatch(
        context,
        vaultId,
        staged.updatedSources.filter((e) => Boolean(liveEntities[e.id])),
        bases,
        persistedById,
        journalEntry,
        failClosedTargets,
      );
      return false;
    }
  }

  if (
    !(await clearJournalOrFailClosed(
      context,
      vaultId,
      updates,
      staged.updatedSources,
      staged.changes,
      bases,
      persistedById,
      journalEntry,
      failClosedTargets,
    ))
  ) {
    return false;
  }

  if (context.deps.activeVaultId() !== vaultId) return false;
  return publishCommittedBatch(context, updates, staged, bases, callbacks);
}

async function clearJournalOrFailClosed(
  context: EntityMutationContext,
  vaultId: string,
  updates: ConnectionVisibilityTarget[],
  updatedSources: LocalEntity[],
  changes: ConnectionVisibilityChange[],
  bases: Record<string, LocalEntity>,
  persistedById: Map<string, ImmediateSaveResult>,
  journalEntry: VisibilityJournalEntry | null,
  failClosedTargets: ConnectionVisibilityTarget[],
): Promise<boolean> {
  const journal = context.deps.persistence.visibilityJournal;
  if (!journal) return true;
  try {
    await retireVisibilityJournalEntries(journal, vaultId, {
      removeEntryId: journalEntry?.id,
      supersededTargets: changes,
    });
    return true;
  } catch {
    if (context.deps.activeVaultId() !== vaultId) return false;
    context.deps.invalidateDiskReconciliation?.(vaultId);
    if (updates.some((u) => !u.hidden)) {
      await rollbackPersistedSources(
        context,
        vaultId,
        updatedSources,
        bases,
        persistedById,
      );
    }
    const fallbackTargets =
      failClosedTargets.length > 0
        ? failClosedTargets
        : changes.map((c) => ({
            sourceId: c.sourceId,
            targetId: c.targetId,
            type: c.type,
            hidden: true,
            label: c.label ?? "",
          }));
    applyFailClosedIfSameVault(context, vaultId, fallbackTargets);
    return false;
  }
}

function publishCommittedBatch(
  context: EntityMutationContext,
  updates: ConnectionVisibilityTarget[],
  staged: StagedVisibilityBatch,
  bases: Record<string, LocalEntity>,
  callbacks: VisibilityBatchCallbacks,
): boolean {
  const liveEntities = context.entities;
  const overtakenIds = findOvertakenIds(
    liveEntities,
    staged.updatedSources,
    bases,
  );

  if (overtakenIds.length === 0) {
    const committed = { ...liveEntities };
    for (const source of staged.updatedSources) {
      committed[source.id] = source;
    }
    context.entities = committed;
    callbacks.publish(staged.updatedSources, staged.changes);
    return true;
  }
  const rebased = vaultEntities.setConnectionsHidden(liveEntities, updates);
  if (!rebased.ok) return false;
  context.entities = rebased.entities;
  for (const id of overtakenIds) {
    void context.deps.persistence.scheduleSave(rebased.entities[id]);
  }
  callbacks.publish(rebased.updatedSources, rebased.changes);
  return true;
}

async function rollbackPersistedSources(
  context: EntityMutationContext,
  vaultId: string,
  updatedSources: LocalEntity[],
  bases: Record<string, LocalEntity>,
  persistedById: Map<string, ImmediateSaveResult>,
): Promise<boolean> {
  if (context.deps.activeVaultId() !== vaultId) return false;
  const rollbackEntries = updatedSources
    .filter((entity) => persistedById.get(entity.id)?.ok === true)
    .map((entity) => ({ entity: bases[entity.id] }));
  if (rollbackEntries.length === 0) return true;
  try {
    const results = await context.deps.persistence.persistImmediately(
      rollbackEntries,
      { vaultId },
    );
    const resultsById = new Map(results.map((r) => [r.id, r]));
    return rollbackEntries.every(
      ({ entity }) => resultsById.get(entity.id)?.ok === true,
    );
  } catch {
    return false;
  }
}

function applyFailClosedIfSameVault(
  context: EntityMutationContext,
  vaultId: string,
  failClosedTargets: ConnectionVisibilityTarget[],
): void {
  if (context.deps.activeVaultId() !== vaultId) return;
  const applied = applyFailClosedTargets(context.entities, failClosedTargets);
  if (applied.updatedSources.length === 0) return;
  context.entities = applied.entities;
  context.deps.onBatchUpdate?.(applied.patches);
}
