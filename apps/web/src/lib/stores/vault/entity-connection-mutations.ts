import {
  appendVisibilityJournalEntry,
  applyFailClosedTargets,
  collectFailClosedTargets,
  createVisibilityJournalEntryId,
  removeVisibilityJournalEntry,
  type VisibilityJournalEntry,
} from "./connection-visibility-journal";
import * as vaultEntities from "./entities";
import type {
  ConnectionVisibilityChange,
  ConnectionVisibilityTarget,
} from "./entities";
import { vaultEventBus } from "./events.svelte";
import type { EntityMutationContext } from "./entity-mutation-context";
import type { ImmediateSaveResult } from "./entity-persistence";
import type { LocalEntity } from "./types";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";

export class EntityConnectionMutations {
  constructor(private readonly context: EntityMutationContext) {}

  private async ensureContentLoaded(sourceId: string): Promise<void> {
    if (!this.context.deps.loader.isContentLoaded(sourceId)) {
      await this.context.deps.loader.loadEntityContent(sourceId);
    }
  }

  async addConnection(
    sourceId: string,
    targetId: string,
    type: string,
    label?: string,
    strength: number = 1.0,
    options?: { hidden?: boolean },
  ): Promise<boolean> {
    await this.ensureContentLoaded(sourceId);
    const { entities, updatedSource } = vaultEntities.addConnection(
      this.context.entities,
      sourceId,
      targetId,
      type,
      label,
      strength,
      ...(options ? [options] : []),
    );
    if (updatedSource) {
      this.context.entities = entities;
      await this.context.deps.persistence.scheduleSave(updatedSource);

      vaultEventBus.emit({
        type: "CONNECTION_ADDED",
        vaultId: this.context.deps.activeVaultId() || "unknown",
        sourceId,
        targetId,
        connectionType: type,
        label,
        strength,
      });

      return true;
    }
    return false;
  }

  async updateConnection(
    sourceId: string,
    targetId: string,
    oldType: string,
    newType: string,
    newLabel?: string,
  ): Promise<boolean> {
    await this.ensureContentLoaded(sourceId);
    const { entities, updatedSource } = vaultEntities.updateConnection(
      this.context.entities,
      sourceId,
      targetId,
      oldType,
      newType,
      newLabel,
    );
    if (updatedSource) {
      this.context.entities = entities;
      await this.context.deps.persistence.scheduleSave(updatedSource);

      vaultEventBus.emit({
        type: "CONNECTION_UPDATED",
        vaultId: this.context.deps.activeVaultId() || "unknown",
        sourceId,
        targetId,
        oldType,
        newType,
        newLabel,
      });

      return true;
    }
    return false;
  }

  /**
   * Hides or shows one connection everywhere it is drawn (graph, Connections
   * diagram). The connection itself is kept and still listed on the entity.
   */
  async setConnectionHidden(
    sourceId: string,
    targetId: string,
    type: string,
    hidden: boolean,
    label?: string,
  ): Promise<boolean> {
    return this.setConnectionsHidden([
      {
        sourceId,
        targetId,
        type,
        hidden,
        ...(label === undefined ? {} : { label }),
      },
    ]);
  }

  /** Applies connection visibility updates atomically, persisting before publishing. */
  async setConnectionsHidden(
    updates: ConnectionVisibilityTarget[],
  ): Promise<boolean> {
    if (updates.length === 0) return false;

    const vaultId = this.context.deps.activeVaultId();
    const isTransient =
      !vaultId || sessionModeStore.isDemoMode || this.context.deps.isGuest();
    // A delayed save from an earlier edit would write the entry as it was
    // before this change, over the one saved here.
    if (!isTransient) await this.context.deps.persistence.flushPendingSaves();
    const staged = await this.stageVisibilityUpdates(updates, vaultId);
    if (!staged) return false;

    if (isTransient) {
      this.context.entities = staged.entities;
      this.publishConnectionVisibility(staged.updatedSources, staged.changes);
      return true;
    }

    return this.persistAndCommitVisibilityBatch(updates, staged, vaultId);
  }

  private async stageVisibilityUpdates(
    updates: ConnectionVisibilityTarget[],
    vaultId: string | null,
  ) {
    const ownerIds = [...new Set(updates.map((u) => u.sourceId))];
    for (const ownerId of ownerIds) {
      await this.ensureContentLoaded(ownerId);
      if (this.context.entities[ownerId]?.contentLoaded === false) {
        return null;
      }
    }
    if (this.context.deps.activeVaultId() !== vaultId) return null;

    const staged = vaultEntities.setConnectionsHidden(
      this.context.entities,
      updates,
    );
    return staged.ok && staged.updatedSources.length > 0 ? staged : null;
  }

  private async persistAndCommitVisibilityBatch(
    updates: ConnectionVisibilityTarget[],
    staged: ReturnType<typeof vaultEntities.setConnectionsHidden>,
    vaultId: string,
  ): Promise<boolean> {
    const bases: Record<string, LocalEntity> = {};
    for (const source of staged.updatedSources) {
      bases[source.id] = this.context.entities[source.id];
    }

    const failClosedTargets = collectFailClosedTargets(bases, staged.changes);
    const journalEntry = await this.writeJournalEntry(
      vaultId,
      staged.updatedSources.length,
      failClosedTargets,
    );
    if (journalEntry === "failed") return false;
    if (this.context.deps.activeVaultId() !== vaultId) return false;

    const persisted = await this.persistStagedSources(
      vaultId,
      staged.updatedSources,
      journalEntry,
      failClosedTargets,
    );
    if (!persisted) return false;

    const stillSameVault = this.context.deps.activeVaultId() === vaultId;
    const persistedById = new Map(persisted.map((r) => [r.id, r]));
    const allPersisted = staged.updatedSources.every(
      (entity) => persistedById.get(entity.id)?.ok === true,
    );
    if (!stillSameVault || !allPersisted) {
      if (stillSameVault) {
        await this.handleFailedVisibilityBatch(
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

    return this.commitVisibilityBatch(
      vaultId,
      updates,
      staged,
      bases,
      persistedById,
      journalEntry,
      failClosedTargets,
    );
  }

  private async writeJournalEntry(
    vaultId: string,
    ownerCount: number,
    failClosedTargets: ConnectionVisibilityTarget[],
  ): Promise<VisibilityJournalEntry | null | "failed"> {
    const journal = this.context.deps.persistence.visibilityJournal;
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

  private async persistStagedSources(
    vaultId: string,
    updatedSources: LocalEntity[],
    journalEntry: VisibilityJournalEntry | null,
    failClosedTargets: ConnectionVisibilityTarget[],
  ): Promise<ImmediateSaveResult[] | null> {
    try {
      return await this.context.deps.persistence.persistImmediately(
        updatedSources.map((entity) => ({ entity })),
        { vaultId },
      );
    } catch {
      if (journalEntry) {
        this.applyFailClosedIfSameVault(vaultId, failClosedTargets);
      }
      return null;
    }
  }

  private async handleFailedVisibilityBatch(
    vaultId: string,
    updatedSources: LocalEntity[],
    bases: Record<string, LocalEntity>,
    persistedById: Map<string, ImmediateSaveResult>,
    journalEntry: VisibilityJournalEntry | null,
    failClosedTargets: ConnectionVisibilityTarget[],
  ): Promise<void> {
    const rolledBack = await this.rollbackPersistedSources(
      vaultId,
      updatedSources,
      bases,
      persistedById,
    );
    const journal = this.context.deps.persistence.visibilityJournal;
    if (rolledBack && journal && journalEntry) {
      await removeVisibilityJournalEntry(
        journal,
        vaultId,
        journalEntry.id,
      ).catch(() => {});
      return;
    }
    if (!rolledBack && journalEntry) {
      this.applyFailClosedIfSameVault(vaultId, failClosedTargets);
    }
  }

  private findOvertakenIds(
    liveEntities: Record<string, LocalEntity>,
    updatedSources: LocalEntity[],
    bases: Record<string, LocalEntity>,
  ): string[] {
    return updatedSources
      .map((entity) => entity.id)
      .filter((id) => liveEntities[id] !== bases[id]);
  }

  private async commitVisibilityBatch(
    vaultId: string,
    updates: ConnectionVisibilityTarget[],
    staged: ReturnType<typeof vaultEntities.setConnectionsHidden>,
    bases: Record<string, LocalEntity>,
    persistedById: Map<string, ImmediateSaveResult>,
    journalEntry: VisibilityJournalEntry | null,
    failClosedTargets: ConnectionVisibilityTarget[],
  ): Promise<boolean> {
    const liveEntities = this.context.entities;
    const overtakenIds = this.findOvertakenIds(
      liveEntities,
      staged.updatedSources,
      bases,
    );

    if (overtakenIds.length > 0) {
      const rebased = vaultEntities.setConnectionsHidden(liveEntities, updates);
      if (!rebased.ok) {
        await this.handleFailedVisibilityBatch(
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
      !(await this.clearJournalOrFailClosed(
        vaultId,
        updates,
        staged.updatedSources,
        bases,
        persistedById,
        journalEntry,
        failClosedTargets,
      ))
    ) {
      return false;
    }

    if (this.context.deps.activeVaultId() !== vaultId) return false;
    return this.publishCommittedBatch(updates, staged, bases);
  }

  private async clearJournalOrFailClosed(
    vaultId: string,
    updates: ConnectionVisibilityTarget[],
    updatedSources: LocalEntity[],
    bases: Record<string, LocalEntity>,
    persistedById: Map<string, ImmediateSaveResult>,
    journalEntry: VisibilityJournalEntry | null,
    failClosedTargets: ConnectionVisibilityTarget[],
  ): Promise<boolean> {
    const journal = this.context.deps.persistence.visibilityJournal;
    if (!journal || !journalEntry) return true;
    try {
      await removeVisibilityJournalEntry(journal, vaultId, journalEntry.id);
      return true;
    } catch {
      // Keep memory fail-closed (and attempt rollback if the batch revealed a link)
      // because reload will replay the pending journal entry as hidden.
      if (this.context.deps.activeVaultId() !== vaultId) return false;
      if (updates.some((u) => !u.hidden)) {
        await this.rollbackPersistedSources(
          vaultId,
          updatedSources,
          bases,
          persistedById,
        );
      }
      this.applyFailClosedIfSameVault(vaultId, failClosedTargets);
      return false;
    }
  }

  private publishCommittedBatch(
    updates: ConnectionVisibilityTarget[],
    staged: ReturnType<typeof vaultEntities.setConnectionsHidden>,
    bases: Record<string, LocalEntity>,
  ): boolean {
    const liveEntities = this.context.entities;
    const overtakenIds = this.findOvertakenIds(
      liveEntities,
      staged.updatedSources,
      bases,
    );

    if (overtakenIds.length === 0) {
      const committed = { ...liveEntities };
      for (const source of staged.updatedSources) {
        committed[source.id] = source;
      }
      this.context.entities = committed;
      this.publishConnectionVisibility(staged.updatedSources, staged.changes);
      return true;
    }
    const rebased = vaultEntities.setConnectionsHidden(liveEntities, updates);
    if (!rebased.ok) return false;
    this.context.entities = rebased.entities;
    for (const id of overtakenIds) {
      void this.context.deps.persistence.scheduleSave(rebased.entities[id]);
    }
    this.publishConnectionVisibility(rebased.updatedSources, rebased.changes);
    return true;
  }

  private async rollbackPersistedSources(
    vaultId: string,
    updatedSources: LocalEntity[],
    bases: Record<string, LocalEntity>,
    persistedById: Map<string, ImmediateSaveResult>,
  ): Promise<boolean> {
    if (this.context.deps.activeVaultId() !== vaultId) return false;
    const rollbackEntries = updatedSources
      .filter((entity) => persistedById.get(entity.id)?.ok === true)
      .map((entity) => ({ entity: bases[entity.id] }));
    if (rollbackEntries.length === 0) return true;
    try {
      const results = await this.context.deps.persistence.persistImmediately(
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

  private applyFailClosedIfSameVault(
    vaultId: string,
    failClosedTargets: ConnectionVisibilityTarget[],
  ): void {
    if (this.context.deps.activeVaultId() !== vaultId) return;
    const applied = applyFailClosedTargets(
      this.context.entities,
      failClosedTargets,
    );
    if (applied.updatedSources.length === 0) return;
    this.context.entities = applied.entities;
    this.context.deps.onBatchUpdate?.(applied.patches);
  }

  private publishConnectionVisibility(
    updatedSources: LocalEntity[],
    changes: ConnectionVisibilityChange[],
  ): void {
    const patches: Record<string, Partial<LocalEntity>> = {};
    for (const source of updatedSources) {
      patches[source.id] = { connections: source.connections };
    }
    this.context.deps.onBatchUpdate?.(patches);

    const vaultId = this.context.deps.activeVaultId() || "unknown";
    for (const change of changes) {
      vaultEventBus.emit({
        type: "CONNECTION_UPDATED",
        vaultId,
        sourceId: change.sourceId,
        targetId: change.targetId,
        oldType: change.type,
        newType: change.type,
        newLabel: change.label,
      });
    }
  }

  async removeConnection(
    sourceId: string,
    targetId: string,
    type: string,
  ): Promise<boolean> {
    await this.ensureContentLoaded(sourceId);
    const { entities, updatedSource } = vaultEntities.removeConnection(
      this.context.entities,
      sourceId,
      targetId,
      type,
    );
    if (updatedSource) {
      this.context.entities = entities;
      await this.context.deps.persistence.scheduleSave(updatedSource);

      // CONNECTION_REMOVED carries the full semantic; ENTITY_UPDATED with a
      // connections-only patch was redundant and triggered unnecessary fan-out.
      vaultEventBus.emit({
        type: "CONNECTION_REMOVED",
        vaultId: this.context.deps.activeVaultId() || "unknown",
        sourceId,
        targetId,
        connectionType: type,
      });
      return true;
    }
    return false;
  }
}
