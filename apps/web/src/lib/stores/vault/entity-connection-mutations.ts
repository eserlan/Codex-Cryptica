import { persistAndCommitVisibilityBatch } from "./connection-visibility-batch";
import * as vaultEntities from "./entities";
import type {
  ConnectionVisibilityChange,
  ConnectionVisibilityTarget,
} from "./entities";
import { vaultEventBus } from "./events.svelte";
import type { EntityMutationContext } from "./entity-mutation-context";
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
    oldLabel?: string,
  ): Promise<boolean> {
    await this.ensureContentLoaded(sourceId);
    const { entities, updatedSource } = vaultEntities.updateConnection(
      this.context.entities,
      sourceId,
      targetId,
      oldType,
      newType,
      newLabel,
      oldLabel,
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

    return persistAndCommitVisibilityBatch(
      this.context,
      updates,
      staged,
      vaultId,
      {
        publish: (updatedSources, changes) =>
          this.publishConnectionVisibility(updatedSources, changes),
      },
    );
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
    label?: string,
  ): Promise<boolean> {
    await this.ensureContentLoaded(sourceId);
    const { entities, updatedSource } = vaultEntities.removeConnection(
      this.context.entities,
      sourceId,
      targetId,
      type,
      label,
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
