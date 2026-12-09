import type { IDBPDatabase } from "idb";
import type { OpfsMutationEvent } from "@codex/events";
import {
  type Clock,
  type IdGenerator,
  type VaultLockFn,
  systemClock,
  systemIdGenerator,
  withVaultMirrorLock,
} from "@codex/runtime";
import {
  SyncRegistry,
  type WriteThroughMirrorService,
  type MirrorDrainSummary,
  type MirrorPendingEntry,
} from "@codex/sync-engine";
import type { SyncCoordinatorHooks } from "@codex/vault-engine";
import { getDB } from "../../utils/idb";
import { getOpfsRoot } from "../../utils/opfs";
import { isFileSystemAccessSupported } from "../../utils/fs";
import { syncIOAdapter } from "./adapters.svelte";
import { updateLastSavedToFolder } from "./registry";
import {
  type FolderMirrorState,
  type MirrorHydrateSnapshot,
  createFolderMirrorSyncHooks,
  createMirrorServiceInstance,
  deriveMirrorState,
  fetchMirrorHydrateSnapshot,
  partitionMirrorPendingRows,
} from "./folder-mirror-hooks";

export type { FolderMirrorState };

const FOLDER_MIRROR_CHANNEL = "codex-folder-mirror-sync";

export interface FolderMirrorStoreDependencies {
  getDb?: () => Promise<IDBPDatabase<any>>;
  getOpfsRoot?: () => Promise<FileSystemDirectoryHandle>;
  getLocalHandle?: (
    vaultId: string,
  ) => Promise<FileSystemDirectoryHandle | null>;
  setLocalHandle?: (
    vaultId: string,
    handle: FileSystemDirectoryHandle,
  ) => Promise<void>;
  deleteLocalHandle?: (vaultId: string) => Promise<void>;
  pickDirectory?: () => Promise<FileSystemDirectoryHandle>;
  isSupported?: () => boolean;
  withVaultLock?: VaultLockFn;
  onMirrorSynced?: (vaultId: string, timestamp: number) => Promise<void>;
  clock?: Clock;
  idGenerator?: IdGenerator;
  debounceMs?: number;
}

export class FolderMirrorStore {
  private mirrorService: WriteThroughMirrorService | null = null;
  private mirrorServiceDb: IDBPDatabase<any> | null = null;
  private channel: BroadcastChannel | null = null;
  private activeVaultId: string | null = null;
  private hydrateGeneration = 0;
  private readonly pendingEnqueueChains = new Map<string, Promise<void>>();

  supported = $state(false);
  hasFolderHandle = $state(false);
  folderName = $state<string | null>(null);
  autoMirrorEnabled = $state(false);
  baselineVerified = $state(false);
  baselineVerifiedAt = $state<number | null>(null);
  permission = $state<PermissionState | "missing">("missing");
  rootDisconnected = $state(false);
  pendingCount = $state(0);
  conflicts = $state<MirrorPendingEntry[]>([]);
  errors = $state<MirrorPendingEntry[]>([]);
  lastMirroredAt = $state<number | null>(null);
  isDraining = $state(false);

  state = $derived.by<FolderMirrorState>(() =>
    deriveMirrorState({
      supported: this.supported,
      hasFolderHandle: this.hasFolderHandle,
      autoMirrorEnabled: this.autoMirrorEnabled,
      hasIssues:
        this.conflicts.length > 0 ||
        this.errors.length > 0 ||
        this.rootDisconnected,
      permission: this.permission,
      pendingCount: this.pendingCount,
      isDraining: this.isDraining,
    }),
  );

  constructor(private readonly deps: FolderMirrorStoreDependencies = {}) {
    this.supported = this.checkSupported();
  }

  private resolveDb(): Promise<IDBPDatabase<any>> {
    return (this.deps.getDb ?? getDB)();
  }

  private resolveOpfsRoot(): Promise<FileSystemDirectoryHandle> {
    return (this.deps.getOpfsRoot ?? getOpfsRoot)();
  }

  private resolveLocalHandle(
    vaultId: string,
  ): Promise<FileSystemDirectoryHandle | null> {
    return (this.deps.getLocalHandle ?? syncIOAdapter.getLocalHandle)(vaultId);
  }

  private persistLocalHandle(
    vaultId: string,
    handle: FileSystemDirectoryHandle,
  ): Promise<void> {
    return (this.deps.setLocalHandle ?? syncIOAdapter.setLocalHandle)(
      vaultId,
      handle,
    );
  }

  private removeLocalHandle(vaultId: string): Promise<void> {
    return (this.deps.deleteLocalHandle ?? syncIOAdapter.deleteLocalHandle)(
      vaultId,
    );
  }

  private openPicker(): Promise<FileSystemDirectoryHandle> {
    return (this.deps.pickDirectory ?? syncIOAdapter.showDirectoryPicker)();
  }

  private checkSupported(): boolean {
    return (this.deps.isSupported ?? isFileSystemAccessSupported)();
  }

  private runWithLock<T>(
    vaultId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    return (this.deps.withVaultLock ?? withVaultMirrorLock)(vaultId, operation);
  }

  private getClock(): Clock {
    return this.deps.clock ?? systemClock;
  }

  private getIdGenerator(): IdGenerator {
    return this.deps.idGenerator ?? systemIdGenerator;
  }

  private ensureChannel(): BroadcastChannel | null {
    if (this.channel || typeof BroadcastChannel === "undefined") {
      return this.channel;
    }
    try {
      this.channel = new BroadcastChannel(FOLDER_MIRROR_CHANNEL);
      this.channel.onmessage = (event: MessageEvent) => {
        const data = event.data as { vaultId?: string } | undefined;
        if (data?.vaultId && data.vaultId === this.activeVaultId) {
          void this.hydrate(data.vaultId);
        }
      };
    } catch {
      this.channel = null;
    }
    return this.channel;
  }

  private broadcast(vaultId: string): void {
    try {
      this.ensureChannel()?.postMessage({
        type: "MIRROR_STATE_CHANGED",
        vaultId,
      });
    } catch {
      // Ignore BroadcastChannel serialization/close errors
    }
  }

  private async ensureService(): Promise<{
    db: IDBPDatabase<any>;
    registry: SyncRegistry;
    service: WriteThroughMirrorService;
  }> {
    const db = await this.resolveDb();
    if (this.mirrorService && this.mirrorServiceDb === db) {
      return {
        db,
        registry: new SyncRegistry(db),
        service: this.mirrorService,
      };
    }
    this.mirrorService?.dispose();
    const { registry, service } = createMirrorServiceInstance({
      db,
      getDb: () => this.resolveDb(),
      resolveOpfsRoot: () => this.resolveOpfsRoot(),
      resolveLocalHandle: (vaultId) => this.resolveLocalHandle(vaultId),
      withVaultLock: (vaultId, op) => this.runWithLock(vaultId, op),
      clock: this.getClock(),
      idGenerator: this.getIdGenerator(),
      debounceMs: this.deps.debounceMs,
      onMirrorSynced: async (vaultId, ts) => {
        if (this.deps.onMirrorSynced) {
          await this.deps.onMirrorSynced(vaultId, ts);
        } else {
          await updateLastSavedToFolder(vaultId);
        }
      },
      onStatusChanged: async (vaultId) => {
        if (vaultId === this.activeVaultId) {
          await this.hydrate(vaultId);
        }
      },
    });
    this.mirrorService = service;
    this.mirrorServiceDb = db;
    return { db, registry, service };
  }

  private applyHydrateSnapshot(snap: MirrorHydrateSnapshot): void {
    this.hasFolderHandle = Boolean(snap.handle);
    this.folderName = snap.handle?.name ?? null;
    this.autoMirrorEnabled = snap.autoMirror === true;
    this.baselineVerified = Boolean(snap.baseline);
    this.baselineVerifiedAt = snap.baseline?.verifiedAt ?? null;
    this.permission = snap.permission;
    this.rootDisconnected = snap.disconnected;
    this.lastMirroredAt = snap.vaultRecord?.lastSavedToFolder || null;
    this.applyPendingRows(snap.pendingRows);
  }

  async hydrate(vaultId: string | null): Promise<void> {
    this.supported = this.checkSupported();
    this.activeVaultId = vaultId;
    const generation = ++this.hydrateGeneration;
    this.ensureChannel();

    if (!vaultId) {
      this.resetReactiveState();
      return;
    }

    try {
      const db = await this.resolveDb();
      const snap = await fetchMirrorHydrateSnapshot(db, vaultId, (id) =>
        this.resolveLocalHandle(id),
      );
      if (
        generation !== this.hydrateGeneration ||
        vaultId !== this.activeVaultId
      ) {
        return;
      }
      this.applyHydrateSnapshot(snap);
    } catch (err) {
      console.warn("[FolderMirrorStore] Failed to hydrate state", err);
    }
  }

  private applyPendingRows(pendingRows: MirrorPendingEntry[]): void {
    const partitioned = partitionMirrorPendingRows(pendingRows);
    this.pendingCount = partitioned.pendingCount;
    this.conflicts = partitioned.conflicts;
    this.errors = partitioned.errors;
  }

  private async waitForPendingEnqueues(vaultId: string): Promise<void> {
    while (this.pendingEnqueueChains.has(vaultId)) {
      await this.pendingEnqueueChains.get(vaultId);
    }
  }

  async enqueueMutation(event: OpfsMutationEvent): Promise<void> {
    const prev =
      this.pendingEnqueueChains.get(event.vaultId) ?? Promise.resolve();
    const next = prev
      .then(async () => {
        const { service } = await this.ensureService();
        await service.enqueueMutation(event);
      })
      .catch((err) => {
        console.warn("[FolderMirrorStore] Enqueue mutation failed", err);
      });
    this.pendingEnqueueChains.set(event.vaultId, next);
    try {
      await next;
    } finally {
      if (this.pendingEnqueueChains.get(event.vaultId) === next) {
        this.pendingEnqueueChains.delete(event.vaultId);
      }
    }
  }

  async drainVault(
    vaultId: string,
    options?: { signal?: AbortSignal; includeErrors?: boolean },
  ): Promise<MirrorDrainSummary> {
    await this.waitForPendingEnqueues(vaultId);
    const { service } = await this.ensureService();
    const isActive = vaultId === this.activeVaultId;
    if (isActive) this.isDraining = true;
    try {
      const summary = await service.drainVault(vaultId, options);
      if (isActive) {
        await this.hydrate(vaultId);
        if (
          summary.status === "conflict_or_error" &&
          this.conflicts.length === 0 &&
          this.errors.length === 0
        ) {
          this.rootDisconnected = true;
        }
      }
      return summary;
    } finally {
      if (isActive) this.isDraining = false;
    }
  }

  async flushAll(options?: { signal?: AbortSignal }): Promise<void> {
    await Promise.all(
      Array.from(this.pendingEnqueueChains.keys()).map((id) =>
        this.waitForPendingEnqueues(id),
      ),
    );
    if (!this.mirrorService) return;
    await this.mirrorService.flushAll(options);
  }

  cancelVault(vaultId: string): void {
    this.mirrorService?.cancelVault(vaultId);
  }

  async hasUnresolvedWork(vaultId: string): Promise<boolean> {
    try {
      await this.waitForPendingEnqueues(vaultId);
      const db = await this.resolveDb();
      const enabled =
        (await db.get("settings", `autoMirrorToFolder_${vaultId}`)) === true;
      if (!enabled || !db.objectStoreNames.contains("mirror_pending")) {
        return false;
      }
      const rows = await new SyncRegistry(db).getMirrorPendingByVault(vaultId);
      return rows.some(
        (r) =>
          r.status === "pending" ||
          r.status === "conflict" ||
          r.status === "error",
      );
    } catch {
      return false;
    }
  }

  async setAutoMirror(vaultId: string, enabled: boolean): Promise<boolean> {
    if (!enabled) {
      await this.runWithLock(vaultId, async () => {
        this.cancelVault(vaultId);
        const { db, registry } = await this.ensureService();
        await db.put("settings", false, `autoMirrorToFolder_${vaultId}`);
        if (db.objectStoreNames.contains("mirror_pending")) {
          await registry.clearMirrorPendingByVault(vaultId);
        }
      });
      await this.hydrate(vaultId);
      this.broadcast(vaultId);
      return false;
    }

    if (!this.checkSupported()) return false;

    const ok = await this.runWithLock(vaultId, async () => {
      const db = await this.resolveDb();
      const [handle, baseline] = await Promise.all([
        this.resolveLocalHandle(vaultId),
        db.get("settings", `folderBaseline_${vaultId}`),
      ]);
      if (!handle || !baseline) return false;

      try {
        let perm = await handle.queryPermission({ mode: "readwrite" });
        if (perm !== "granted") {
          perm = await handle.requestPermission({ mode: "readwrite" });
        }
        if (perm !== "granted") {
          return false;
        }
      } catch {
        return false;
      }

      await db.put("settings", true, `autoMirrorToFolder_${vaultId}`);
      return true;
    });

    await this.hydrate(vaultId);
    this.broadcast(vaultId);
    return ok;
  }

  async grantAccess(vaultId: string): Promise<boolean> {
    const handle = await this.resolveLocalHandle(vaultId);
    if (!handle) {
      await this.hydrate(vaultId);
      return false;
    }

    try {
      const perm = await handle.requestPermission({ mode: "readwrite" });
      if (perm !== "granted") {
        await this.hydrate(vaultId);
        return false;
      }
    } catch {
      await this.hydrate(vaultId);
      return false;
    }

    await this.drainVault(vaultId, { includeErrors: true });
    this.broadcast(vaultId);
    return true;
  }

  async linkFolder(vaultId: string): Promise<boolean> {
    if (!this.checkSupported()) return false;
    try {
      const handle = await this.openPicker();
      await this.persistLocalHandle(vaultId, handle);
      await this.hydrate(vaultId);
      this.broadcast(vaultId);
      return true;
    } catch (err: any) {
      if (err?.name === "AbortError") return false;
      throw err;
    }
  }

  async unlinkFolder(vaultId: string): Promise<void> {
    this.cancelVault(vaultId);
    await this.removeLocalHandle(vaultId);
    await this.hydrate(vaultId);
    this.broadcast(vaultId);
  }

  async drainNow(vaultId: string): Promise<MirrorDrainSummary> {
    const summary = await this.drainVault(vaultId, { includeErrors: true });
    this.broadcast(vaultId);
    return summary;
  }

  async dismissIssue(vaultId: string, filePath: string): Promise<void> {
    await this.runWithLock(vaultId, async () => {
      const { db, registry } = await this.ensureService();
      if (db.objectStoreNames.contains("mirror_pending")) {
        await registry.deleteMirrorPending(vaultId, filePath);
      }
      const regEntry = await registry.getEntry(vaultId, filePath);
      if (regEntry?.status === "CONFLICT") {
        await registry.deleteEntry(vaultId, filePath);
      }
    });
    await this.hydrate(vaultId);
    this.broadcast(vaultId);
  }

  getSyncCoordinatorHooks(): SyncCoordinatorHooks {
    return createFolderMirrorSyncHooks({
      getDb: () => this.resolveDb(),
      clock: this.getClock(),
      onSyncCompleted: async (vaultId) => {
        if (vaultId === this.activeVaultId) {
          await this.hydrate(vaultId);
        }
        this.broadcast(vaultId);
      },
    });
  }

  destroy(): void {
    this.mirrorService?.dispose();
    this.mirrorService = null;
    this.mirrorServiceDb = null;
    this.channel?.close();
    this.channel = null;
  }

  private resetReactiveState(): void {
    this.hasFolderHandle = false;
    this.folderName = null;
    this.autoMirrorEnabled = false;
    this.baselineVerified = false;
    this.baselineVerifiedAt = null;
    this.permission = "missing";
    this.rootDisconnected = false;
    this.pendingCount = 0;
    this.conflicts = [];
    this.errors = [];
    this.lastMirroredAt = null;
    this.isDraining = false;
  }
}

export const folderMirrorStore = new FolderMirrorStore();
