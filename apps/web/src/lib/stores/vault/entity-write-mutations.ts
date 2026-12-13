import * as vaultEntities from "./entities";
import { vaultEventBus } from "./events.svelte";
import type { Entity } from "schema";
import type { LocalEntity, BatchCreateInput } from "./types";
import type { EntityMutationContext } from "./entity-mutation-context";
import type { PerformanceRecorder } from "@codex/performance-observability";
import { sessionModeStore } from "../ui/session-mode.svelte";
import {
  hasLongFormUpdate,
  markMutationContentLoaded,
} from "./entity-mutation-effects";

export class EntityWriteMutations {
  constructor(
    private readonly context: EntityMutationContext,
    private readonly performanceRecorder: PerformanceRecorder,
  ) {}

  async createEntity(
    type: Entity["type"],
    title: string,
    initialData: Partial<Entity> = {},
  ): Promise<string> {
    const span = this.performanceRecorder.start("entity_save");
    const newEntity = vaultEntities.createEntity(
      title,
      type,
      initialData,
      this.context.entities,
    );
    this.context.entities = {
      ...this.context.entities,
      [newEntity.id]: newEntity,
    };
    this.context.deps.loader.markContentLoaded(newEntity.id);

    const activeVaultId = this.context.deps.activeVaultId();
    try {
      await this.persistCreatedEntity(newEntity, activeVaultId);
    } catch (err) {
      this.rollbackCreatedEntity(newEntity.id, newEntity, activeVaultId);
      span.fail("unexpected", () => ({
        entityCount: Object.keys(this.context.entities).length,
      }));
      throw err;
    }

    if (this.context.deps.activeVaultId() !== activeVaultId) {
      span.cancel(() => ({
        entityCount: Object.keys(this.context.entities).length,
      }));
      return newEntity.id;
    }

    if (activeVaultId) {
      await this.syncEntityCountBestEffort(activeVaultId);
    }

    vaultEventBus.emit({
      type: "BATCH_CREATED",
      vaultId: activeVaultId || "unknown",
      entities: [newEntity],
    });

    span.complete(() => ({
      entityCount: Object.keys(this.context.entities).length,
    }));
    return newEntity.id;
  }

  private async persistCreatedEntity(
    entity: LocalEntity,
    activeVaultId: string | null,
  ): Promise<void> {
    const isTransient =
      !activeVaultId ||
      sessionModeStore.isDemoMode ||
      this.context.deps.isGuest();
    if (isTransient) {
      await this.context.deps.persistence.scheduleSave(entity, {
        immediate: true,
      });
      return;
    }
    const persisted = await this.context.deps.persistence.persistImmediately([
      { entity, options: { immediate: true }, notifyOnUpdate: true },
    ]);
    if (!persisted[0]?.ok) {
      throw persisted[0]?.error instanceof Error
        ? persisted[0].error
        : new Error("Failed to save entity to storage.");
    }
  }

  private rollbackCreatedEntity(
    id: string,
    createdEntity: LocalEntity,
    originatingVaultId: string | null,
  ): void {
    // Only roll back when still on the originating vault and the slot holds
    // the exact entity we inserted; never delete a colliding entity after a switch.
    if (
      this.context.deps.activeVaultId() !== originatingVaultId ||
      this.context.entities[id] !== createdEntity
    ) {
      return;
    }
    const { [id]: _removed, ...remaining } = this.context.entities;
    this.context.entities = remaining;
    this.context.deps.loader.unmarkContentLoaded?.(id);
  }

  private async syncEntityCountBestEffort(vaultId: string): Promise<void> {
    try {
      await this.context.deps.updateEntityCount(
        vaultId,
        Object.keys(this.context.entities).length,
      );
    } catch (err) {
      // The entity is already in vault state and persisted; keep creation
      // successful so callers select it instead of retrying into duplicates.
      console.warn(
        "[Vault] Failed to update entity count after entity creation:",
        err,
      );
    }
  }

  async updateEntity(
    id: string,
    updates: Partial<LocalEntity>,
  ): Promise<boolean> {
    const existing = this.context.entities[id];
    if (!existing) return false;
    const span = this.performanceRecorder.start("entity_save");

    const safeUpdates = {
      ...updates,
      content:
        updates.content !== undefined ? updates.content : existing.content,
      lore: updates.lore !== undefined ? updates.lore : existing.lore,
    };

    const { entities, updated } = vaultEntities.updateEntity(
      this.context.entities,
      id,
      safeUpdates,
    );
    if (!updated) return false;

    this.context.entities = entities;

    this.applyUpdateEffects(id, updates, updated);

    try {
      await this.context.deps.persistence.scheduleSave(updated, {
        immediate: hasLongFormUpdate(updates),
      });
    } catch (error) {
      span.fail("unexpected", () => ({
        entityCount: Object.keys(this.context.entities).length,
      }));
      throw error;
    }

    vaultEventBus.emit({
      type: "ENTITY_UPDATED",
      vaultId: this.context.deps.activeVaultId() || "unknown",
      entity: updated,
      patch: updates,
    });

    span.complete(() => ({
      entityCount: Object.keys(this.context.entities).length,
    }));
    return true;
  }

  private applyUpdateEffects(
    id: string,
    updates: Partial<LocalEntity>,
    updated: LocalEntity,
  ): void {
    if (hasLongFormUpdate(updates)) {
      markMutationContentLoaded(this.context, id);
    }
    if (updates.image && this.context.deps.invalidateUrlCache) {
      this.context.deps.invalidateUrlCache(updates.image);
    }
    this.invalidateStyleCache(updated);
  }

  private invalidateStyleCache(updated: LocalEntity): void {
    const services = this.context.deps.getServices();
    if (
      services?.ai &&
      ["art style", "style", "visual aesthetic"].some((keyword) =>
        updated.title.toLowerCase().includes(keyword),
      )
    ) {
      services.ai.clearStyleCache();
    }
  }

  async batchCreateEntities(newEntitiesList: BatchCreateInput[]) {
    const { entities, created } = vaultEntities.batchCreateEntities(
      this.context.entities,
      newEntitiesList,
    );
    this.context.entities = entities;

    const savePromises = created.map(async (entity) => {
      this.context.deps.loader.markContentLoaded(entity.id);
      await this.context.deps.persistence.scheduleSave(entity);
    });

    const activeVaultId = this.context.deps.activeVaultId();
    await Promise.all(savePromises);

    if (activeVaultId) {
      await this.context.deps.updateEntityCount(
        activeVaultId,
        Object.keys(this.context.entities).length,
      );
    }

    vaultEventBus.emit({
      type: "BATCH_CREATED",
      vaultId: activeVaultId || "unknown",
      entities: created,
    });
  }
}
