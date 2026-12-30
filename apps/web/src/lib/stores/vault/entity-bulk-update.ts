import { vaultEventBus } from "./events.svelte";
import type { LocalEntity } from "./types";
import type { EntityMutationContext } from "./entity-mutation-context";
import type {
  ImmediateSaveEntry,
  ImmediateSaveResult,
} from "./entity-persistence";
import {
  summarizeBulkMutation,
  type BulkMutationResult,
  type BulkMutationItemResult,
} from "./bulk-results";
import {
  finishBulkMutation,
  hasLongFormUpdate,
  markMutationContentLoaded,
} from "./entity-mutation-effects";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { systemClock } from "#lib/utils/runtime-deps.js";
import type { PerformanceRecorder } from "@codex/performance-observability";

type Patches = Record<string, Partial<LocalEntity>>;
interface StagedUpdate {
  /** Each entity as it was when its patch was applied. */
  bases: Record<string, LocalEntity>;
  entities: Record<string, LocalEntity>;
  patches: Patches;
  entries: ImmediateSaveEntry[];
  items: BulkMutationItemResult[];
}

/** Leaves out each field that somebody else has changed since `base`. */
function withoutNewer(
  patch: Partial<LocalEntity>,
  base: LocalEntity,
  live: LocalEntity,
): Partial<LocalEntity> {
  const keepOld = <T extends object>(from: T, old?: object, now?: object) =>
    Object.fromEntries(
      Object.entries(from).filter(
        ([key]) =>
          (old as Record<string, unknown> | undefined)?.[key] ===
          (now as Record<string, unknown> | undefined)?.[key],
      ),
    ) as Partial<T>;
  const { metadata, ...fields } = patch;
  const kept: Partial<LocalEntity> = keepOld(fields, base, live);
  if ("metadata" in patch)
    kept.metadata = metadata && keepOld(metadata, base.metadata, live.metadata);
  return kept;
}

export class EntityBulkUpdate {
  constructor(
    private readonly context: EntityMutationContext,
    private readonly recorder: PerformanceRecorder,
  ) {}

  async bulkUpdate(updates: Patches): Promise<BulkMutationResult> {
    const requestedIds = Object.keys(updates);
    const span = this.recorder.start("vault_bulk_mutation");
    const vaultId = this.context.deps.activeVaultId();
    const currentEntities = this.context.entities;
    const staged = this.stageUpdates(updates, currentEntities);
    if (staged.entries.length === 0) {
      span.complete(() => ({ changedEntityCount: 0 }));
      return summarizeBulkMutation(requestedIds, staged.items);
    }
    if (sessionModeStore.isDemoMode || this.context.deps.isGuest()) {
      this.commitLocalUpdates(staged);
    } else {
      const persisted = await this.context.deps.persistence.persistImmediately(
        staged.entries,
      );
      if (vaultId !== this.context.deps.activeVaultId()) {
        for (const id of Object.keys(staged.patches)) {
          staged.items.push({ id, status: "cancelled" });
        }
        span.cancel(() => ({ changedEntityCount: 0 }));
        return summarizeBulkMutation(requestedIds, staged.items);
      }
      this.commitPersistedUpdates(staged, persisted);
    }
    return finishBulkMutation(
      span,
      summarizeBulkMutation(requestedIds, staged.items),
    );
  }

  private stageUpdates(
    updates: Patches,
    currentEntities: Record<string, LocalEntity>,
  ): StagedUpdate {
    const staged: StagedUpdate = {
      bases: {},
      entities: { ...currentEntities },
      patches: {},
      entries: [],
      items: [],
    };
    for (const [id, patch] of Object.entries(updates)) {
      const current = currentEntities[id];
      if (!current) {
        staged.items.push({ id, status: "skipped" });
        continue;
      }
      const merged = this.mergePatch(current, patch);
      staged.bases[id] = current;
      staged.entities[id] = merged;
      staged.patches[id] = patch;
      this.invalidatePatchImage(current, patch);
      staged.entries.push({
        entity: merged,
        options: { preserveCachedContent: !hasLongFormUpdate(patch) },
      });
    }
    return staged;
  }

  private mergePatch(
    current: LocalEntity,
    patch: Partial<LocalEntity>,
  ): LocalEntity {
    const merged = {
      ...current,
      ...patch,
      metadata:
        patch.metadata !== undefined
          ? { ...(current.metadata ?? {}), ...patch.metadata }
          : current.metadata,
      content: this.resolveContent(current, patch),
      lore: patch.lore !== undefined ? patch.lore : current.lore,
      updatedAt: systemClock.now(),
      modifiedAt: systemClock.now(),
    } as LocalEntity;
    for (const key of Object.keys(patch) as (keyof LocalEntity)[]) {
      if (patch[key] === undefined) delete merged[key];
    }
    return merged;
  }

  private resolveContent(current: LocalEntity, patch: Partial<LocalEntity>) {
    if (patch.content === undefined) return current.content;
    if (
      this.context.deps.isGuest() &&
      patch.content === "" &&
      current.content
    ) {
      return current.content;
    }
    return patch.content;
  }

  private invalidatePatchImage(
    current: LocalEntity,
    patch: Partial<LocalEntity>,
  ): void {
    if (patch.image && this.context.deps.invalidateUrlCache) {
      this.context.deps.invalidateUrlCache(patch.image);
    } else if (
      Object.hasOwn(patch, "image") &&
      patch.image === undefined &&
      current.image &&
      this.context.deps.invalidateUrlCache
    ) {
      this.context.deps.invalidateUrlCache(current.image);
    }
  }

  private commitLocalUpdates(staged: StagedUpdate): void {
    this.context.entities = staged.entities;
    this.context.deps.onBatchUpdate?.(staged.patches);
    const entities: LocalEntity[] = [];
    for (const id in staged.patches) {
      if (!Object.hasOwn(staged.patches, id)) continue;
      staged.items.push({ id, status: "success" });
      entities.push(staged.entities[id]);
    }
    this.emitBatchUpdate(entities, staged.patches);
  }

  private commitPersistedUpdates(
    staged: StagedUpdate,
    persisted: ImmediateSaveResult[],
  ): void {
    const persistedById = new Map(
      persisted.map((result) => [result.id, result]),
    );
    // The live map, as others may have changed it while this was being saved.
    const committed = { ...this.context.entities };
    const patches: Patches = {};
    const overtaken: string[] = [];
    for (const id of Object.keys(staged.patches)) {
      const result = persistedById.get(id);
      const live = committed[id];
      if (result?.ok && !live) {
        // Deleted meanwhile, so do not bring it back.
        staged.items.push({ id, status: "skipped" });
      } else if (result?.ok) {
        if (live !== staged.bases[id]) {
          this.moveOnto(live, staged, id);
          overtaken.push(id);
        }
        committed[id] = staged.entities[id];
        patches[id] = staged.patches[id];
        if (hasLongFormUpdate(staged.patches[id])) {
          // Mark the staged record before publishing the committed repository.
          markMutationContentLoaded(this.context, id, staged.entities);
        }
        staged.items.push({ id, status: "success" });
      } else {
        staged.items.push({ id, status: "failed", error: result?.error });
      }
    }
    const entities = Object.keys(patches).map((id) => committed[id]);
    if (entities.length === 0) return;
    this.context.entities = committed;
    // Neither save on disk holds both changes yet.
    for (const id of overtaken)
      void this.context.deps.persistence.scheduleSave(committed[id]);
    this.context.deps.onBatchUpdate?.(patches);
    this.emitBatchUpdate(entities, patches);
  }

  /** Applies what is left of a patch to an entity that changed since. */
  private moveOnto(live: LocalEntity, staged: StagedUpdate, id: string): void {
    const patch = withoutNewer(staged.patches[id], staged.bases[id], live);
    staged.patches[id] = patch;
    staged.entities[id] = this.mergePatch(live, patch);
  }

  private emitBatchUpdate(entities: LocalEntity[], patches: Patches): void {
    vaultEventBus.emit({
      type: "BATCH_UPDATED",
      vaultId: this.context.deps.activeVaultId() || "unknown",
      entities,
      patches,
    });
  }
}
