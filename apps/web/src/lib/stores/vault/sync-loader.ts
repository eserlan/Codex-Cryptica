import type { LocalEntity } from "./types";
import { vaultEventBus } from "./events.svelte";
import { debugStore } from "../debug.svelte";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { browserPerformanceRecorder } from "#lib/services/performance/browser-performance-capture.js";
import type { VaultSyncContext } from "./sync-context";
import type { VaultSyncState } from "./sync-state.svelte";
import type { VaultSyncCache } from "./sync-cache";
import type { VaultFolderSync } from "./sync-folder";
import type { VaultSyncAuxiliary } from "./sync-auxiliary";
import { VaultLoadMeasurement } from "./sync-load-performance";
import { VaultSyncError, type LoadFilesOptions } from "./sync-types";

interface LoadRun {
  vaultId: string;
  signal: AbortSignal;
  skipSyncIfWarm: boolean;
  options: LoadFilesOptions;
  measurement: VaultLoadMeasurement;
  isDemo: boolean;
  cachedMap: Awaited<ReturnType<VaultSyncCache["preload"]>>;
}

type LocalSyncPermission = Awaited<
  ReturnType<VaultFolderSync["queryAutoSyncPermission"]>
>;

function buildWarmSnapshot(
  cachedMap: LoadRun["cachedMap"],
  liveEntities: Record<string, LocalEntity>,
  isSameVault: boolean,
): Record<string, LocalEntity> {
  const snapshot: Record<string, LocalEntity> = {};
  for (const { entity } of cachedMap.values()) {
    snapshot[entity.id] = { ...entity };
  }
  if (!isSameVault) return snapshot;
  for (const [id, live] of Object.entries(liveEntities)) {
    if (live) snapshot[id] = { ...live };
  }
  return snapshot;
}

function applyUpdatedEntitiesToWarmState(
  cachedMap: LoadRun["cachedMap"],
  liveEntities: Record<string, LocalEntity>,
  updatedEntities: Record<string, LocalEntity>,
  isSameVault: boolean,
): void {
  const updatedIds = Object.keys(updatedEntities);
  if (updatedIds.length === 0) return;
  for (const [path, entry] of cachedMap) {
    const updated = updatedEntities[entry.entity.id];
    if (updated) cachedMap.set(path, { ...entry, entity: updated });
  }
  if (!isSameVault) return;
  for (const id of updatedIds) {
    if (liveEntities[id]) liveEntities[id] = updatedEntities[id];
  }
}

/** Orchestrates cache paint, disk parsing and the lifecycle of a cancellable load. */
export class VaultFileLoader {
  private abortController: AbortController | null = null;
  private inFlightLoad: Promise<void> | null = null;
  private reconcilePromises = new Map<string, Promise<void>>();

  constructor(
    private context: VaultSyncContext,
    private state: VaultSyncState,
    private cache: VaultSyncCache,
    private folder: VaultFolderSync,
    private auxiliary: VaultSyncAuxiliary,
    private checkForConflicts: (signal?: AbortSignal) => Promise<void>,
  ) {}

  private get deps() {
    return this.context.deps;
  }

  async loadFiles(skipSyncIfWarm = true, options: LoadFilesOptions = {}) {
    const vaultId = this.deps.activeVaultId();
    if (!vaultId) return;
    const run: LoadRun = {
      vaultId,
      signal: this.beginLoad(),
      skipSyncIfWarm,
      options,
      measurement: new VaultLoadMeasurement(
        () => Object.keys(this.deps.repository.entities).length,
      ),
      isDemo: false,
      cachedMap: new Map(),
    };
    const loadPromise = this.executeLoad(run).finally(() => {
      if (this.inFlightLoad === loadPromise) {
        this.inFlightLoad = null;
      }
    });
    this.inFlightLoad = loadPromise;
    return loadPromise;
  }

  private async executeLoad(run: LoadRun): Promise<void> {
    try {
      await this.loadVault(run);
    } catch (err) {
      this.handleLoadError(run, err);
    } finally {
      await this.finishLoad(run);
    }
  }

  ensureDiskReconciled(): Promise<void> {
    const vaultId = this.deps.activeVaultId();
    if (
      !vaultId ||
      sessionModeStore.isDemoMode ||
      vaultId.startsWith("demo-") ||
      this.state.diskReconciledVaultId === vaultId
    ) {
      return Promise.resolve();
    }
    const existing = this.reconcilePromises.get(vaultId);
    if (existing) {
      return existing;
    }
    const promise = this.runEnsureDiskReconciled(vaultId).finally(() => {
      if (this.reconcilePromises.get(vaultId) === promise) {
        this.reconcilePromises.delete(vaultId);
      }
    });
    this.reconcilePromises.set(vaultId, promise);
    return promise;
  }

  invalidateDiskReconciliation(vaultId?: string): void {
    if (!vaultId || this.state.diskReconciledVaultId === vaultId) {
      this.state.diskReconciledVaultId = null;
    }
  }

  private async runEnsureDiskReconciled(vaultId: string): Promise<void> {
    this.cache.cancelReconcile();
    while (this.inFlightLoad && this.state.diskReconciledVaultId !== vaultId) {
      await this.inFlightLoad;
      if (this.deps.activeVaultId() !== vaultId) {
        throw new VaultSyncError(
          "vault_load_failed",
          "Active vault changed before disk reconciliation completed",
        );
      }
    }
    if (this.state.diskReconciledVaultId === vaultId) {
      return;
    }

    await this.loadFiles(false, { reuseCache: true, throwOnError: true });
    if (this.state.diskReconciledVaultId !== vaultId) {
      throw new VaultSyncError(
        "vault_load_failed",
        "Vault disk state could not be verified before sharing",
      );
    }
  }

  private beginLoad(): AbortSignal {
    // A new load supersedes both a pending reconcile and an earlier load.
    this.cache.cancelReconcile();
    this.abortController?.abort();
    this.abortController = new AbortController();
    this.state.diskReconciledVaultId = null;
    this.state.currentStatus = "loading";
    this.state.loadPhase = "scanning";
    this.state.errorMessage = null;
    this.state.syncStats = {
      updated: 0,
      created: 0,
      deleted: 0,
      failed: 0,
      total: 0,
      progress: 0,
    };
    this.state.failedFiles = [];
    return this.abortController.signal;
  }

  private stopStale(run: LoadRun): boolean {
    if (!this.context.isStale(run.vaultId, run.signal)) return false;
    run.measurement.stale();
    return true;
  }

  private async loadVault(run: LoadRun) {
    const { vaultId, signal, options, measurement } = run;
    vaultEventBus.reset();
    vaultEventBus.emit({ type: "VAULT_OPENING", vaultId });
    const isSameVault = this.cache.prepare(vaultId);
    run.isDemo = sessionModeStore.isDemoMode || vaultId.startsWith("demo-");
    const cachedMap = await this.cache.preload(vaultId, run.isDemo, options);
    run.cachedMap = cachedMap;
    const cacheState = cachedMap.size > 0 ? "warm" : "cold";
    measurement.start(cachedMap.size > 0);
    if (this.stopStale(run)) return;
    await this.applyWarmVisibility(run, cachedMap, isSameVault);
    if (this.stopStale(run)) return;
    options.onCacheReady?.({
      cacheState,
      count: cachedMap.size,
    });
    if (cachedMap.size > 0) {
      this.cache.seed(vaultId, cachedMap, isSameVault);
      this.state.setStatus("idle");
    }

    // Bootstrap defers permission queries so they cannot block entity readiness.
    const permission = options.deferAuxiliary
      ? { localHandle: undefined, skipLocalSync: false }
      : await this.folder.queryAutoSyncPermission(
          run.isDemo,
          run.vaultId,
          run.signal,
        );
    if (this.stopStale(run)) return;
    if (cachedMap.size > 0 && run.skipSyncIfWarm) {
      debugStore.log(
        "[SyncStore] Cache is warm. Painting from cache, reconciling after.",
      );
      this.state.diskReconciledVaultId = null;
      await this.auxiliary.loadWarm(vaultId, cachedMap.size, signal, options);
      measurement.complete();
      // OPFS remains authoritative even if an earlier cache write failed (#2619).
      this.cache.scheduleReconcile(vaultId);
      return;
    }
    await this.loadFromDisk(run, permission);
  }

  private async applyWarmVisibility(
    run: LoadRun,
    cachedMap: LoadRun["cachedMap"],
    isSameVault: boolean,
  ): Promise<void> {
    if (
      cachedMap.size === 0 ||
      run.isDemo ||
      !this.deps.applyPendingVisibilityToSnapshot
    ) {
      return;
    }
    const vaultDir = await this.deps.getActiveVaultHandle();
    if (!vaultDir || this.stopStale(run)) return;

    const snapshot = buildWarmSnapshot(
      cachedMap,
      this.deps.repository.entities,
      isSameVault,
    );
    const applied = await this.deps.applyPendingVisibilityToSnapshot(
      run.vaultId,
      vaultDir,
      snapshot,
    );
    if (this.stopStale(run)) return;

    applyUpdatedEntitiesToWarmState(
      cachedMap,
      this.deps.repository.entities,
      applied.updatedEntities,
      isSameVault,
    );
  }

  private async loadFromDisk(run: LoadRun, permission: LocalSyncPermission) {
    const vaultDir = await this.deps.getActiveVaultHandle();
    if (this.stopStale(run)) return;
    if (!vaultDir) {
      this.handleMissingDirectory(run);
      return;
    }
    if (!(await this.syncBeforeParsing(run, vaultDir, permission))) return;
    if (run.cachedMap.size > 0) this.state.currentStatus = "idle";
    this.state.loadPhase = "parsing";
    await this.parseFiles(run, vaultDir);
    if (this.stopStale(run)) return;
    const journalChecked = await this.recoverPendingVisibility(run, vaultDir);
    if (this.stopStale(run)) return;
    if (journalChecked) {
      this.state.diskReconciledVaultId = run.vaultId;
    }
    await this.loadAuxiliary(run, vaultDir);
    if (this.stopStale(run)) return;
    if (this.state.currentStatus === "loading") this.state.setStatus("idle");
    vaultEventBus.emit({ type: "SYNC_COMPLETE", vaultId: run.vaultId });
    run.measurement.complete();
  }

  private async recoverPendingVisibility(
    run: LoadRun,
    vaultDir: FileSystemDirectoryHandle,
  ): Promise<boolean> {
    if (!this.deps.recoverVisibilityJournal) return true;
    const result = await this.deps.recoverVisibilityJournal(
      run.vaultId,
      vaultDir,
    );
    if (this.stopStale(run)) return false;
    const hasEnvelope =
      typeof result.checked === "boolean" &&
      typeof result.updatedEntities === "object" &&
      result.updatedEntities !== null;
    const recovered = hasEnvelope
      ? (result.updatedEntities as Record<string, LocalEntity>)
      : (result as Record<string, LocalEntity>);
    const checked = hasEnvelope ? (result.checked as boolean) : true;
    if (Object.keys(recovered).length > 0) {
      const total = Object.keys(this.deps.repository.entities).length;
      this.onChunkReady(run, total, total, recovered);
    }
    return checked;
  }

  private async syncBeforeParsing(
    run: LoadRun,
    vaultDir: FileSystemDirectoryHandle,
    permission: LocalSyncPermission,
  ): Promise<boolean> {
    if (
      !run.options.deferAuxiliary &&
      permission.localHandle &&
      !permission.skipLocalSync
    ) {
      if (
        !(await this.folder.pullBeforeLoad(run.vaultId, vaultDir, run.signal))
      ) {
        run.measurement.stale();
        return false;
      }
    }
    return !this.stopStale(run);
  }

  private handleMissingDirectory(run: LoadRun) {
    if (run.isDemo || run.cachedMap.size > 0) {
      this.state.setStatus("idle");
      run.measurement.complete();
      return;
    }
    this.state.setStatus("error");
    this.state.errorMessage = "Failed to resolve vault directory handle";
    run.measurement.fail();
    if (run.options.throwOnError) {
      throw new VaultSyncError("vault_handle_missing", this.state.errorMessage);
    }
  }

  private parseFiles(run: LoadRun, vaultDir: FileSystemDirectoryHandle) {
    return this.deps.repository
      .loadFiles(
        run.vaultId,
        vaultDir,
        async (_chunk, current, total, newOrChanged) => {
          this.onChunkReady(run, current, total, newOrChanged);
        },
      )
      .then(async () => {
        if (this.context.isStale(run.vaultId, run.signal)) return;
        debugStore.log(
          `[SyncStore] Load complete. Indexed ${this.state.syncStats.created} entities.`,
        );
        if (!run.options.deferAuxiliary) {
          await this.deps.updateEntityCount(
            run.vaultId,
            Object.keys(this.deps.repository.entities).length,
          );
        }
      });
  }

  private onChunkReady(
    run: LoadRun,
    current: number,
    total: number,
    newOrChanged: Record<string, LocalEntity>,
  ) {
    if (this.context.isStale(run.vaultId, run.signal)) return;
    this.state.syncStats.total = total;
    this.state.syncStats.progress = Math.round((current / total) * 100);
    this.state.syncStats.created = current;
    const changedIds = Object.keys(newOrChanged);
    if (changedIds.length === 0) return;
    const chunkSpan = browserPerformanceRecorder.start("vault_sync_chunk");
    // Consumers need just the changed records; the repository owns the full map.
    vaultEventBus.emit({
      type: "SYNC_CHUNK_READY",
      vaultId: run.vaultId,
      entities: newOrChanged,
      newOrChangedIds: changedIds,
    });
    chunkSpan.complete(() => ({
      changedEntityCount: changedIds.length,
      entityCount: Object.keys(this.deps.repository.entities).length,
    }));
  }

  private async loadAuxiliary(
    run: LoadRun,
    vaultDir: FileSystemDirectoryHandle,
  ) {
    const { vaultId, signal, options } = run;
    if (options.deferAuxiliary) {
      this.auxiliary.dispatch(
        vaultId,
        vaultDir,
        signal,
        options.onAuxiliaryDegraded,
        { includeEntityCount: true, includePublishRegistry: true },
      );
      if (run.skipSyncIfWarm && !run.isDemo) {
        void this.folder.runDeferred(
          vaultId,
          vaultDir,
          signal,
          options.onAuxiliaryDegraded,
        );
      }
    } else {
      await this.auxiliary.loadAfterParse(vaultId, vaultDir, signal);
    }
  }

  private handleLoadError(run: LoadRun, err: any) {
    if (
      err?.name === "AbortError" ||
      err?.message === "AbortError" ||
      this.context.isStale(run.vaultId, run.signal)
    ) {
      run.measurement.stale();
      return;
    }
    run.measurement.fail();
    debugStore.error("[SyncStore] Load failed", err);
    this.state.setStatus("error");
    this.state.errorMessage = err?.message || "Failed to load vault files";
    if (run.options.throwOnError) {
      throw this.wrapLoadError(err);
    }
  }

  private wrapLoadError(err: unknown): VaultSyncError {
    return err instanceof VaultSyncError
      ? err
      : new VaultSyncError(
          "vault_load_failed",
          this.state.errorMessage ?? "Failed to load vault files",
          err,
        );
  }

  private async finishLoad(run: LoadRun) {
    const { signal, options } = run;
    // An aborted invocation must leave the newer load's phase and status alone.
    if (!signal.aborted) this.state.loadPhase = null;
    if (!signal.aborted && !options.deferAuxiliary)
      await this.checkForConflicts(signal);
    if (this.state.currentStatus === "loading" && !signal.aborted)
      this.state.setStatus("idle");
    run.measurement.settle(
      () => signal.aborted || this.context.isStale(run.vaultId, signal),
    );
  }
}
