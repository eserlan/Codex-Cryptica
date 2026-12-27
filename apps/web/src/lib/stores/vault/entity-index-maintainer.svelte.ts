import type { LocalEntity } from "./types";
import {
  isGraphRelevantEntityChange,
  stringArrayEqual,
} from "./entity-equality";
import {
  appendTitleAndAliasEntries,
  collectUniqueLabels,
  indexFieldsChanged,
  insertTitleAndAliasEntries,
  replaceOrAppendById,
  replaceTitleAndAliasEntries,
  sortTitleAndAliasIndex,
  type TitleAndAliasIndexEntry,
} from "./entity-index-helpers";

export type { TitleAndAliasIndexEntry };

/**
 * More index-relevant changes than this in one batch (adds, deletes, and edits
 * to a title, alias, label, parent, status or visibility) are cheaper to apply
 * by rebuilding every index once than one at a time. A full rebuild took 6 ms
 * at 1,600 entities; each incremental change took about 5 ms, because each one
 * searches and copies several lists.
 */
const REBUILD_ABOVE_CHANGES = 3;

/**
 * Owns the secondary indexes derived from the entity map (label/title/alias
 * lookups, parent-child mapping, graph-relevant entity list). Rebuilds are
 * O(n) over all entities; incremental add/update/delete paths keep those
 * indexes in sync without a full rebuild on every entity mutation.
 */
export class EntityIndexMaintainer {
  allEntities = $state.raw<LocalEntity[]>([]);
  allActiveEntities = $state.raw<LocalEntity[]>([]);
  graphEntities = $state.raw<LocalEntity[]>([]);
  graphStructureVersion = $state(0);
  parentToChildren = $state<Record<string, string[]>>({});
  labelIndex = $state<string[]>([]);
  labelCounts = $state<Record<string, number>>({});
  titleAndAliasIndex = $state.raw<TitleAndAliasIndexEntry[]>([]);

  /**
   * Replacements gathered while one batch is processed, applied once at the end
   * of `handleEntitiesUpdate`. Each array is reactive, so finding an entity and
   * copying the array for every edit made a batch of k edits cost k passes over
   * all entities (about 5 ms per edit at 1,600 entities: 220 ms for 50 edits).
   */
  private pendingIndexReplacements = new Map<string, LocalEntity>();
  private pendingGraphPatches = new Map<string, LocalEntity>();
  private mutationRevision = 0;
  private mutationLog: Array<{ rev: number; id: string | null }> = [];

  recordContentMutation(id: string): void {
    this.recordMutation(id);
  }

  getMutationDeltaSince(sinceRevision?: string | number): {
    revision: number;
    unchanged?: boolean;
    dirtyIds?: ReadonlySet<string>;
    reset?: boolean;
  } {
    const revision = this.mutationRevision;
    if (
      typeof sinceRevision !== "number" ||
      sinceRevision < 0 ||
      sinceRevision > revision
    ) {
      return { revision, reset: true };
    }
    if (sinceRevision === revision) return { revision, unchanged: true };
    const oldestKept = this.mutationLog[0]?.rev;
    if (oldestKept === undefined || sinceRevision < oldestKept - 1) {
      return { revision, reset: true };
    }
    return this.collectDirtyIdsFromLog(revision, sinceRevision);
  }

  private collectDirtyIdsFromLog(revision: number, sinceRevision: number) {
    const dirtyIds = new Set<string>();
    for (const entry of this.mutationLog) {
      if (entry.rev <= sinceRevision) continue;
      if (entry.id === null) return { revision, reset: true };
      dirtyIds.add(entry.id);
    }
    return { revision, dirtyIds };
  }

  private recordMutation(id: string | null): void {
    this.mutationRevision += 1;
    this.mutationLog.push({ rev: this.mutationRevision, id });
    if (this.mutationLog.length > 512) {
      this.mutationLog.splice(0, this.mutationLog.length - 256);
    }
  }

  rebuildIndexes(entities: Record<string, LocalEntity>) {
    // ⚡ Bolt Optimization: Use a single imperative loop over keys instead of Object.values() + .filter()
    // to populate all three derived arrays (all, active, graph) in one O(n) pass rather than multiple
    // separate iteration passes over the entity map.
    const all: LocalEntity[] = [];
    const active: LocalEntity[] = [];
    const graph: LocalEntity[] = [];

    for (const key in entities) {
      if (Object.prototype.hasOwnProperty.call(entities, key)) {
        const entity = entities[key];
        all.push(entity);
        graph.push(entity);
        if (entity.status !== "draft") {
          active.push(entity);
        }
      }
    }

    this.allEntities = all;
    this.allActiveEntities = active;
    this.graphEntities = graph;
    this.bumpGraphStructureVersion();
    this.recordMutation(null);

    const parentMap: Record<string, string[]> = {};
    const labelsSet = new Set<string>();
    const counts: Record<string, number> = {};
    const titleAndAlias: TitleAndAliasIndexEntry[] = [];

    for (let i = 0; i < all.length; i++) {
      const entity = all[i];

      if (entity.parent) {
        if (!parentMap[entity.parent]) {
          parentMap[entity.parent] = [];
        }
        parentMap[entity.parent].push(entity.id);
      }

      if (entity.labels) {
        const isDraft = entity.status === "draft";
        for (let j = 0; j < entity.labels.length; j++) {
          labelsSet.add(entity.labels[j]);
        }
        if (!isDraft) {
          const uniqueLabels = new Set(entity.labels);
          for (const l of uniqueLabels) {
            counts[l] = (counts[l] || 0) + 1;
          }
        }
      }

      appendTitleAndAliasEntries(titleAndAlias, entity);
    }

    this.parentToChildren = parentMap;
    this.labelIndex = Array.from(labelsSet).sort();
    this.labelCounts = counts;
    this.titleAndAliasIndex = sortTitleAndAliasIndex(titleAndAlias);
  }

  handleEntitiesUpdate(
    oldMap: Record<string, LocalEntity>,
    newMap: Record<string, LocalEntity>,
  ) {
    // A batch that threw part-way must not leak its replacements into this one.
    this.pendingIndexReplacements.clear();
    this.pendingGraphPatches.clear();

    const oldKeys = Object.keys(oldMap);
    const newKeys = Object.keys(newMap);

    // If either map is completely empty, do a full rebuild.
    if (oldKeys.length === 0 || newKeys.length === 0) {
      this.rebuildIndexes(newMap);
      return;
    }

    if (this.exceedsRebuildThreshold(oldMap, newMap, oldKeys, newKeys)) {
      this.rebuildIndexes(newMap);
      return;
    }

    // Detect deleted entities
    for (let i = 0; i < oldKeys.length; i++) {
      const id = oldKeys[i];
      if (!newMap[id]) {
        this.incrementalDelete(oldMap[id]);
      }
    }

    // Detect added or modified entities
    for (let i = 0; i < newKeys.length; i++) {
      const id = newKeys[i];
      const oldEnt = oldMap[id];
      const newEnt = newMap[id];

      if (!oldEnt) {
        this.incrementalAdd(newEnt);
      } else if (oldEnt !== newEnt) {
        const graphChanged = isGraphRelevantEntityChange(oldEnt, newEnt);

        if (indexFieldsChanged(oldEnt, newEnt)) {
          this.incrementalUpdate(oldEnt, newEnt);
        } else {
          // Cold content or timestamp update path (e.g. keystroke inside editor).
          // The array identity is replaced (once, after the batch) so derived
          // graph elements resync for connection-only updates without
          // rebuilding all secondary indexes.
          this.pendingIndexReplacements.set(id, newEnt);
          this.recordMutation(id);
          if (graphChanged) {
            this.patchGraphEntity(newEnt);
          }
        }
      }
    }

    this.flushPendingPatches();
  }

  /** Counts adds, deletes and index-relevant edits, stopping once past the limit. */
  private exceedsRebuildThreshold(
    oldMap: Record<string, LocalEntity>,
    newMap: Record<string, LocalEntity>,
    oldKeys: string[],
    newKeys: string[],
  ): boolean {
    let changes = 0;
    for (let i = 0; i < oldKeys.length; i++) {
      if (!newMap[oldKeys[i]] && ++changes > REBUILD_ABOVE_CHANGES) return true;
    }
    for (let i = 0; i < newKeys.length; i++) {
      const oldEnt = oldMap[newKeys[i]];
      const newEnt = newMap[newKeys[i]];
      const changed =
        !oldEnt || (oldEnt !== newEnt && indexFieldsChanged(oldEnt, newEnt));
      if (changed && ++changes > REBUILD_ABOVE_CHANGES) return true;
    }
    return false;
  }

  private incrementalAdd(entity: LocalEntity) {
    const id = entity.id;

    this.allEntities = [...this.allEntities, entity];
    this.graphEntities = [...this.graphEntities, entity];
    this.bumpGraphStructureVersion();
    this.recordMutation(id);
    if (entity.status !== "draft") {
      this.allActiveEntities = [...this.allActiveEntities, entity];
    }

    if (entity.parent) {
      if (!this.parentToChildren[entity.parent]) {
        this.parentToChildren[entity.parent] = [];
      }
      if (!this.parentToChildren[entity.parent].includes(id)) {
        this.parentToChildren[entity.parent].push(id);
      }
    }

    this.titleAndAliasIndex = insertTitleAndAliasEntries(
      this.titleAndAliasIndex,
      entity,
    );

    if (entity.labels) {
      const isDraft = entity.status === "draft";
      let labelsAdded = false;
      const uniqueLabels = new Set(entity.labels);

      for (const l of uniqueLabels) {
        if (!this.labelIndex.includes(l)) {
          this.labelIndex.push(l);
          labelsAdded = true;
        }
        if (!isDraft) {
          this.labelCounts[l] = (this.labelCounts[l] || 0) + 1;
        }
      }

      if (labelsAdded) {
        this.labelIndex.sort();
      }
    }
  }

  private incrementalDelete(entity: LocalEntity) {
    const id = entity.id;

    this.allEntities = this.allEntities.filter((e) => e.id !== id);
    this.graphEntities = this.graphEntities.filter((e) => e.id !== id);
    this.bumpGraphStructureVersion();
    this.recordMutation(null);
    if (entity.status !== "draft") {
      this.allActiveEntities = this.allActiveEntities.filter(
        (e) => e.id !== id,
      );
    }

    if (entity.parent && this.parentToChildren[entity.parent]) {
      this.parentToChildren[entity.parent] = this.parentToChildren[
        entity.parent
      ].filter((cid) => cid !== id);
      if (this.parentToChildren[entity.parent].length === 0) {
        delete this.parentToChildren[entity.parent];
      }
    }
    if (this.parentToChildren[id]) {
      delete this.parentToChildren[id];
    }

    this.titleAndAliasIndex = this.titleAndAliasIndex.filter(
      (item) => item.entityId !== id,
    );

    if (entity.labels) {
      const isDraft = entity.status === "draft";
      const uniqueLabels = new Set(entity.labels);
      for (const l of uniqueLabels) {
        if (!isDraft && this.labelCounts[l] !== undefined) {
          this.labelCounts[l]--;
          if (this.labelCounts[l] <= 0) {
            delete this.labelCounts[l];
          }
        }
      }

      this.labelIndex = collectUniqueLabels(this.allEntities);
    }
  }

  private incrementalUpdate(oldEntity: LocalEntity, newEntity: LocalEntity) {
    const id = newEntity.id;
    this.recordMutation(id);

    this.allEntities = replaceOrAppendById(this.allEntities, newEntity);
    this.patchGraphEntity(newEntity);

    const wasActive = oldEntity.status !== "draft";
    const isActive = newEntity.status !== "draft";

    if (wasActive && !isActive) {
      this.allActiveEntities = this.allActiveEntities.filter(
        (e) => e.id !== id,
      );
    } else if (!wasActive && isActive) {
      this.allActiveEntities = [...this.allActiveEntities, newEntity];
    } else if (isActive) {
      this.allActiveEntities = replaceOrAppendById(
        this.allActiveEntities,
        newEntity,
      );
    }

    if (oldEntity.parent !== newEntity.parent) {
      if (oldEntity.parent && this.parentToChildren[oldEntity.parent]) {
        this.parentToChildren[oldEntity.parent] = this.parentToChildren[
          oldEntity.parent
        ].filter((cid) => cid !== id);
        if (this.parentToChildren[oldEntity.parent].length === 0) {
          delete this.parentToChildren[oldEntity.parent];
        }
      }
      if (newEntity.parent) {
        if (!this.parentToChildren[newEntity.parent]) {
          this.parentToChildren[newEntity.parent] = [];
        }
        if (!this.parentToChildren[newEntity.parent].includes(id)) {
          this.parentToChildren[newEntity.parent].push(id);
        }
      }
    }

    this.titleAndAliasIndex = replaceTitleAndAliasEntries(
      this.titleAndAliasIndex,
      id,
      newEntity,
    );

    if (wasActive && oldEntity.labels) {
      const uniqueOldLabels = new Set(oldEntity.labels);
      for (const l of uniqueOldLabels) {
        if (this.labelCounts[l] !== undefined) {
          this.labelCounts[l]--;
          if (this.labelCounts[l] <= 0) {
            delete this.labelCounts[l];
          }
        }
      }
    }
    if (isActive && newEntity.labels) {
      const uniqueLabels = new Set(newEntity.labels);
      for (const l of uniqueLabels) {
        this.labelCounts[l] = (this.labelCounts[l] || 0) + 1;
      }
    }

    if (!stringArrayEqual(oldEntity.labels, newEntity.labels)) {
      this.labelIndex = collectUniqueLabels(this.allEntities);
    }
  }

  private patchGraphEntity(entity: LocalEntity) {
    this.pendingGraphPatches.set(entity.id, entity);
  }

  /** Applies the batch's replacements, one pass and one assignment per array. */
  private flushPendingPatches() {
    const replacements = this.pendingIndexReplacements;
    if (replacements.size > 0) {
      this.allEntities = this.allEntities.map(
        (e) => replacements.get(e.id) ?? e,
      );

      let activeChanged = false;
      const nextActive = this.allActiveEntities.map((e) => {
        const replacement = replacements.get(e.id);
        if (replacement && replacement.status !== "draft") {
          activeChanged = true;
          return replacement;
        }
        return e;
      });
      if (activeChanged) {
        this.allActiveEntities = nextActive;
      }

      replacements.clear();
    }

    const patches = this.pendingGraphPatches;
    if (patches.size > 0) {
      const unplaced = new Map(patches);
      const next = this.graphEntities.map((e) => {
        const patch = unplaced.get(e.id);
        if (!patch) return e;
        unplaced.delete(e.id);
        return patch;
      });
      for (const patch of unplaced.values()) next.push(patch);
      this.graphEntities = next;
      this.bumpGraphStructureVersion();
      patches.clear();
    }
  }

  private bumpGraphStructureVersion() {
    this.graphStructureVersion++;
  }
}
