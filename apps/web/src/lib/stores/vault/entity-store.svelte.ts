import * as vaultRelationships from "./relationships";
import type { LocalEntity, BatchCreateInput } from "./types";
import { VaultRepository } from "@codex/vault-engine";
import type { Entity } from "schema";
import type { InboundMap } from "./relationships";
import { EntityContentLoader } from "./entity-content-loader.svelte";
import { EntityPersistenceService } from "./entity-persistence";
import { EntityMutationService } from "./entity-mutations";
import { EntityIndexMaintainer } from "./entity-index-maintainer.svelte";
import { vaultEventBus } from "./events.svelte";
import type { BulkMutationResult } from "./bulk-results";

export interface EntityStoreDependencies {
  repository: VaultRepository;
  activeVaultId: () => string | null;
  isGuest: () => boolean;
  getGuestFile?: (path: string) => Promise<Blob>;
  getActiveVaultHandle: () => Promise<FileSystemDirectoryHandle | undefined>;
  getSpecificVaultHandle: (
    vaultId: string,
  ) => Promise<FileSystemDirectoryHandle | undefined>;
  getActiveFolderHandle: () => Promise<FileSystemDirectoryHandle | undefined>;
  getServices: () => any;
  invalidateUrlCache?: (path: string) => void;
  setStatus: (
    status:
      | "idle"
      | "loading"
      | "saving"
      | "saved"
      | "needs-permission"
      | "error",
  ) => void;
  status: () =>
    | "idle"
    | "loading"
    | "saving"
    | "saved"
    | "needs-permission"
    | "error";
  setErrorMessage: (msg: string | null) => void;
  // callbacks
  onEntityUpdate?: (entity: LocalEntity) => void;
  onEntityDelete?: (entityId: string) => void;
  onBatchUpdate?: (updates: Record<string, Partial<LocalEntity>>) => void;
  updateEntityCount: (vaultId: string, count: number) => Promise<void>;
  onEntitiesUpdated?: (
    oldEntities: Record<string, LocalEntity>,
    newEntities: Record<string, LocalEntity>,
  ) => void;
}

/**
 * Order-independent identity of an entity's outgoing connections, for telling a
 * real connection change apart from a record that was merely replaced.
 */
function connectionSignature(
  connections: LocalEntity["connections"] | undefined,
): string {
  // Full content with sorted keys: the inbound map keeps the connection
  // objects themselves, so any field difference must trigger a resync.
  return (connections ?? [])
    .map((c) =>
      JSON.stringify(
        Object.keys(c)
          .sort()
          .map((key) => [key, (c as Record<string, unknown>)[key]]),
      ),
    )
    .sort()
    .join("\n");
}

export class EntityStore {
  private repository: VaultRepository;
  public loader: EntityContentLoader;
  private persistence: EntityPersistenceService;
  private mutations: EntityMutationService;
  private _eventBusUnsubscribe?: () => void;
  private index = new EntityIndexMaintainer();

  get entities() {
    return this.repository.entities;
  }

  set entities(val: Record<string, LocalEntity>) {
    this.repository.entities = val;
  }

  get allEntities() {
    return this.index.allEntities;
  }

  get allActiveEntities() {
    return this.index.allActiveEntities;
  }

  get graphEntities() {
    return this.index.graphEntities;
  }

  get graphStructureVersion() {
    return this.index.graphStructureVersion;
  }

  get parentToChildren() {
    return this.index.parentToChildren;
  }

  get labelIndex() {
    return this.index.labelIndex;
  }

  get labelCounts() {
    return this.index.labelCounts;
  }

  get titleAndAliasIndex() {
    return this.index.titleAndAliasIndex;
  }

  inboundConnections = $state<InboundMap>({});

  constructor(
    depsOrRepository: EntityStoreDependencies | VaultRepository,
    loader?: EntityContentLoader,
    persistence?: EntityPersistenceService,
    mutations?: EntityMutationService,
  ) {
    // Determine if we are in the DI path by checking for the presence of the extra args.
    // We check for loader OR persistence OR mutations to decide we're TRYING to use DI.
    if (
      loader ||
      persistence ||
      mutations ||
      (depsOrRepository &&
        "entities" in depsOrRepository &&
        !("activeVaultId" in depsOrRepository))
    ) {
      if (!loader || !persistence || !mutations) {
        const missing = [
          !loader ? "loader" : null,
          !persistence ? "persistence" : null,
          !mutations ? "mutations" : null,
        ].filter(Boolean);

        throw new Error(
          `EntityStore requires ${missing.join(", ")} when using the Dependency Injection constructor. Pass loader, persistence, and mutations, or use the EntityStoreDependencies object form.`,
        );
      }
      this.repository = depsOrRepository as VaultRepository;
      this.loader = loader;
      this.persistence = persistence;
      this.mutations = mutations;

      const originalOnEntityDelete = this.mutations.deps?.onEntityDelete;
      const originalOnBatchUpdate = this.mutations.deps?.onBatchUpdate;
      const originalOnEntitiesUpdated = this.mutations.deps?.onEntitiesUpdated;

      this.mutations.registerStoreCallbacks({
        onEntityDelete: (id) => {
          this.patchDeleteEntity(id);
          originalOnEntityDelete?.(id);
        },
        onBatchUpdate: (updates) => {
          originalOnBatchUpdate?.(updates);
        },
        onEntitiesUpdated: (oldVal, val) => {
          this.handleEntitiesUpdate(oldVal, val);
          originalOnEntitiesUpdated?.(oldVal, val);
        },
        onConnectionAdded: (sourceId, targetId, connection) => {
          this.patchAddConnection(sourceId, targetId, connection);
        },
        onConnectionRemoved: (sourceId, targetId, type) => {
          this.patchRemoveConnection(sourceId, targetId, type);
        },
        onConnectionUpdated: (sourceId, targetId, oldType, connection) => {
          this.patchUpdateConnection(sourceId, targetId, oldType, connection);
        },
        getInboundConnections: () => this.inboundConnections,
        getParentToChildren: () => this.parentToChildren,
      });
    } else {
      const deps = depsOrRepository as EntityStoreDependencies;
      this.repository = deps.repository;
      this.loader = new EntityContentLoader({
        repository: deps.repository,
        activeVaultId: deps.activeVaultId,
        isGuest: deps.isGuest,
        getGuestFile: deps.getGuestFile,
        getActiveVaultHandle: deps.getActiveVaultHandle,
        getActiveFolderHandle: deps.getActiveFolderHandle,
      });

      this.persistence = new EntityPersistenceService({
        repository: deps.repository,
        activeVaultId: deps.activeVaultId,
        isGuest: deps.isGuest,
        getSpecificVaultHandle: deps.getSpecificVaultHandle,
        setStatus: deps.setStatus,
        status: deps.status,
        setErrorMessage: deps.setErrorMessage,
        onEntityUpdate: deps.onEntityUpdate,
        isContentLoaded: (id) => this.loader.isContentLoaded(id),
        loadContent: (id) => this.loader.internalLoadContent(id),
        markContentLoaded: (id) => this.loader.markContentLoaded(id),
      });

      this.mutations = new EntityMutationService({
        repository: deps.repository,
        persistence: this.persistence,
        loader: this.loader,
        activeVaultId: deps.activeVaultId,
        isGuest: deps.isGuest,
        getActiveVaultHandle: deps.getActiveVaultHandle,
        getActiveFolderHandle: deps.getActiveFolderHandle,
        getServices: deps.getServices,
        invalidateUrlCache: deps.invalidateUrlCache,
        onEntityDelete: (id) => {
          this.patchDeleteEntity(id);
          if (deps.onEntityDelete) deps.onEntityDelete(id);
        },
        onBatchUpdate: deps.onBatchUpdate,
        onEntitiesUpdated: (oldVal, val) => {
          this.handleEntitiesUpdate(oldVal, val);
          if (deps.onEntitiesUpdated) deps.onEntitiesUpdated(oldVal, val);
        },
        updateEntityCount: deps.updateEntityCount,
        onConnectionAdded: (sourceId, targetId, connection) => {
          this.patchAddConnection(sourceId, targetId, connection);
        },
        onConnectionRemoved: (sourceId, targetId, type) => {
          this.patchRemoveConnection(sourceId, targetId, type);
        },
        onConnectionUpdated: (sourceId, targetId, oldType, connection) => {
          this.patchUpdateConnection(sourceId, targetId, oldType, connection);
        },
        getInboundConnections: () => this.inboundConnections,
        getParentToChildren: () => this.parentToChildren,
      });
    }

    this.inboundConnections = vaultRelationships.rebuildInboundMap(
      this.entities,
    );

    this.rebuildIndexes();
    this.initializeInboundConnections();

    this.loader.registerStoreCallbacks?.({
      onMetadataRestored: (oldEntity, newEntity) => {
        // Hydrated connections bypass the mutation service, so keep the
        // reverse lookup used by focus-view traversal in sync incrementally —
        // but only when they changed. Re-patching an identical set replaces
        // every target's inbound list, which rebuilds the graph for nothing.
        if (
          connectionSignature(oldEntity.connections) !==
          connectionSignature(newEntity.connections)
        ) {
          this.resyncRestoredConnections(oldEntity, newEntity);
        }
        this.handleEntitiesUpdate(
          { [oldEntity.id]: oldEntity },
          { [newEntity.id]: newEntity },
        );
      },
      onContentUpdated: (id) => {
        this.index.recordContentMutation(id);
      },
    });

    if (this._eventBusUnsubscribe) {
      this._eventBusUnsubscribe();
    }
    this._eventBusUnsubscribe = vaultEventBus.subscribe((event) => {
      if (
        event.type === "CACHE_LOADED" ||
        event.type === "SYNC_COMPLETE" ||
        event.type === "VAULT_SWITCHED"
      ) {
        this.initializeInboundConnections();
        this.rebuildIndexes();
      }
    }, "EntityStore-InboundRebuild");
  }

  // --- Incremental Index Maintenance ---

  rebuildIndexes() {
    this.index.rebuildIndexes(this.entities);
  }

  handleEntitiesUpdate(
    oldMap: Record<string, LocalEntity>,
    newMap: Record<string, LocalEntity>,
  ) {
    this.index.handleEntitiesUpdate(oldMap, newMap);
  }

  getMutationDeltaSince(sinceRevision?: string | number) {
    return this.index.getMutationDeltaSince(sinceRevision);
  }

  // --- Persistence Delegation ---

  scheduleSave(entity: LocalEntity | Entity): Promise<void> {
    return this.persistence.scheduleSave(entity);
  }

  async flushPendingSaves(timeoutMs?: number): Promise<void> {
    return this.persistence.flushPendingSaves(timeoutMs);
  }

  suspendSaving() {
    this.persistence.suspendSaving();
  }

  resumeSaving() {
    this.persistence.resumeSaving();
  }

  // --- Loader Delegation ---

  async loadEntityContent(id: string): Promise<void> {
    return this.loader.loadEntityContent(id);
  }

  async internalLoadContent(id: string): Promise<void> {
    return this.loader.internalLoadContent(id);
  }

  readFullEntity(id: string): Promise<LocalEntity | null> {
    return this.loader.readFullEntity(id);
  }

  isContentLoaded(id: string) {
    return this.loader.isContentLoaded(id);
  }

  isContentVerified(id: string) {
    return this.loader.isContentVerified(id);
  }

  markContentLoaded(id: string) {
    this.loader.markContentLoaded(id);
  }

  // --- Mutation Delegation ---

  async createEntity(
    type: Entity["type"],
    title: string,
    initialData: Partial<Entity> = {},
  ): Promise<string> {
    return this.mutations.createEntity(type, title, initialData);
  }

  async updateEntity(
    id: string,
    updates: Partial<LocalEntity>,
  ): Promise<boolean> {
    return this.mutations.updateEntity(id, updates);
  }

  async batchUpdate(
    updates: Record<string, Partial<LocalEntity>>,
  ): Promise<boolean> {
    return this.mutations.batchUpdate(updates);
  }

  async bulkUpdate(
    updates: Record<string, Partial<LocalEntity>>,
  ): Promise<BulkMutationResult> {
    return this.mutations.bulkUpdate(updates);
  }

  async deleteEntity(id: string) {
    return this.mutations.deleteEntity(id);
  }

  async bulkDelete(
    ids: string[],
    expectedVaultId?: string,
  ): Promise<BulkMutationResult> {
    return this.mutations.bulkDelete(ids, expectedVaultId);
  }

  async addConnection(
    sourceId: string,
    targetId: string,
    type: string,
    label?: string,
    strength: number = 1.0,
    options?: { hidden?: boolean },
  ): Promise<boolean> {
    return this.mutations.addConnection(
      sourceId,
      targetId,
      type,
      label,
      strength,
      ...(options ? [options] : []),
    );
  }

  async updateConnection(
    sourceId: string,
    targetId: string,
    oldType: string,
    newType: string,
    newLabel?: string,
  ): Promise<boolean> {
    return this.mutations.updateConnection(
      sourceId,
      targetId,
      oldType,
      newType,
      newLabel,
    );
  }

  async setConnectionHidden(
    sourceId: string,
    targetId: string,
    type: string,
    hidden: boolean,
    label?: string,
  ): Promise<boolean> {
    return this.mutations.setConnectionHidden(
      sourceId,
      targetId,
      type,
      hidden,
      ...(label === undefined ? [] : [label]),
    );
  }

  async removeConnection(
    sourceId: string,
    targetId: string,
    type: string,
  ): Promise<boolean> {
    return this.mutations.removeConnection(sourceId, targetId, type);
  }

  async addLabel(id: string, label: string): Promise<boolean> {
    return this.mutations.addLabel(id, label);
  }

  async removeLabel(id: string, label: string): Promise<boolean> {
    return this.mutations.removeLabel(id, label);
  }

  async bulkAddLabel(ids: string[], label: string): Promise<number> {
    return this.mutations.bulkAddLabel(ids, label);
  }

  async bulkRemoveLabel(ids: string[], label: string): Promise<number> {
    return this.mutations.bulkRemoveLabel(ids, label);
  }

  async renameLabel(from: string, to: string): Promise<number> {
    return this.mutations.renameLabel(from, to);
  }

  async deleteLabel(label: string): Promise<number> {
    return this.mutations.deleteLabel(label);
  }

  async batchCreateEntities(newEntitiesList: BatchCreateInput[]) {
    return this.mutations.batchCreateEntities(newEntitiesList);
  }

  // --- Delta Connection Patching (O(1) Hot-Path Optimization) ---

  initializeInboundConnections() {
    this.inboundConnections = vaultRelationships.rebuildInboundMap(
      this.entities,
    );
  }

  /** Replaces an entity's inbound-map contributions after a disk restore. */
  private resyncRestoredConnections(
    oldEntity: LocalEntity,
    newEntity: LocalEntity,
  ) {
    for (const connection of oldEntity.connections ?? []) {
      this.patchRemoveConnection(
        oldEntity.id,
        connection.target,
        connection.type,
      );
    }
    for (const connection of newEntity.connections ?? []) {
      this.patchAddConnection(newEntity.id, connection.target, connection);
    }
  }

  patchAddConnection(sourceId: string, targetId: string, connection: any) {
    if (!this.inboundConnections[targetId]) {
      this.inboundConnections[targetId] = [];
    }
    const list = this.inboundConnections[targetId];
    const exists = list.some(
      (item) =>
        item.sourceId === sourceId && item.connection.type === connection.type,
    );
    if (!exists) {
      this.inboundConnections[targetId] = [...list, { sourceId, connection }];
    }
  }

  patchRemoveConnection(sourceId: string, targetId: string, type: string) {
    const list = this.inboundConnections[targetId];
    if (list) {
      this.inboundConnections[targetId] = list.filter(
        (item) =>
          !(item.sourceId === sourceId && item.connection.type === type),
      );
    }
  }

  patchUpdateConnection(
    sourceId: string,
    targetId: string,
    oldType: string,
    connection: any,
  ) {
    const list = this.inboundConnections[targetId];
    if (list) {
      const idx = list.findIndex(
        (item) =>
          item.sourceId === sourceId && item.connection.type === oldType,
      );
      if (idx !== -1) {
        const updated = [...list];
        updated[idx] = { sourceId, connection };
        this.inboundConnections[targetId] = updated;
      }
    }
  }

  patchDeleteEntity(id: string) {
    delete this.inboundConnections[id];

    for (const targetId in this.inboundConnections) {
      const list = this.inboundConnections[targetId];
      if (list) {
        const filtered = list.filter((item) => item.sourceId !== id);
        if (filtered.length !== list.length) {
          this.inboundConnections[targetId] = filtered;
        }
      }
    }
  }
}
