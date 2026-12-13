import type { LocalEntity } from "./types";
import type { IAssetIOAdapter } from "./asset-manager";
import { type VaultLockFn, withVaultMirrorLock } from "./runtime";
import { squashConflictDirectory } from "./conflict-cleanup";

export type SyncDirection = "push" | "pull";

export interface SyncCoordinatorHooks {
  onBeforeSync?: (
    vaultId: string,
    direction: SyncDirection,
  ) => Promise<unknown>;
  onAfterSync?: (
    vaultId: string,
    direction: SyncDirection,
    result: {
      error?: string;
      failed?: { path: string; error: string }[];
      conflicts?: string[];
      created: any[];
      updated: any[];
      deleted: any[];
      verified?: any[];
    },
    beforeSnapshot: unknown,
  ) => Promise<void>;
}

export interface ISyncIOAdapter extends IAssetIOAdapter {
  walkDirectory(dir: FileSystemDirectoryHandle): Promise<any[]>;
  deleteOpfsEntry(
    root: FileSystemDirectoryHandle,
    path: string[],
    vaultId?: string,
  ): Promise<void>;
  getLocalHandle(vaultId: string): Promise<FileSystemDirectoryHandle | null>;
  setLocalHandle(
    vaultId: string,
    handle: FileSystemDirectoryHandle,
  ): Promise<void>;
  deleteLocalHandle(vaultId: string): Promise<void>;
  parseMarkdown(text: string): { metadata: any };
  showDirectoryPicker(): Promise<FileSystemDirectoryHandle>;
}

export interface ISyncNotifier {
  notify(message: string, type: "success" | "error" | "info" | "warning"): void;
  alert(message: string): void;
}

export interface ISyncEngine {
  sync(
    vaultId: string,
    localHandle: FileSystemDirectoryHandle,
    opfsHandle: FileSystemDirectoryHandle,
    direction: SyncDirection,
    validator: (path: string, meta: any) => Promise<boolean>,
    onProgress?: (stats: any) => void,
    signal?: AbortSignal,
  ): Promise<{
    error?: string;
    failed?: { path: string; error: string }[];
    conflicts?: string[];
    created: any[];
    updated: any[];
    deleted: any[];
  }>;
}

export class SyncCoordinator {
  constructor(
    private ioAdapter: ISyncIOAdapter,
    private syncEngine: ISyncEngine,
    private notifier: ISyncNotifier,
    private readonly withVaultLock: VaultLockFn = withVaultMirrorLock,
    private readonly hooks?: SyncCoordinatorHooks,
  ) {}

  async cleanupConflictFiles(
    activeVaultId: string,
    opfsHandle: FileSystemDirectoryHandle,
    onStatusChange: (status: "saving" | "loading" | "idle" | "error") => void,
    reloadFiles: () => Promise<void>,
    signal?: AbortSignal,
  ) {
    if (!activeVaultId || !opfsHandle) return;
    if (signal?.aborted) return;

    onStatusChange("saving");
    try {
      const { opfsResults, fsResults } = await this.withVaultLock(
        activeVaultId,
        async () => {
          const localHandle =
            await this.ioAdapter.getLocalHandle(activeVaultId);
          const opfsRes = await squashConflictDirectory(
            this.ioAdapter,
            opfsHandle,
            activeVaultId,
          );
          let fsRes = { deleted: 0, promoted: 0 };

          if (localHandle) {
            try {
              if (
                (await localHandle.queryPermission({ mode: "readwrite" })) ===
                "granted"
              ) {
                // Local folder cleanup must not emit OPFS mutation events.
                fsRes = await squashConflictDirectory(
                  this.ioAdapter,
                  localHandle,
                  undefined,
                );
              }
            } catch (_err) {
              console.warn(
                "[SyncCoordinator] Could not clean up local folder:",
                _err,
              );
            }
          }
          return { opfsResults: opfsRes, fsResults: fsRes };
        },
      );

      await reloadFiles();

      const totalDeleted = opfsResults.deleted + fsResults.deleted;
      const totalPromoted = opfsResults.promoted + fsResults.promoted;

      this.notifier.notify(
        `History squashed: ${totalDeleted} files removed, ${totalPromoted} versions promoted across stores.`,
        "success",
      );
    } catch (err: any) {
      console.error("[SyncCoordinator] Cleanup failed", err);
      this.notifier.notify("Cleanup failed: " + err.message, "error");
    } finally {
      onStatusChange("idle");
    }
  }

  async push(
    activeVaultId: string,
    opfsHandle: FileSystemDirectoryHandle | undefined,
    currentEntities: Record<string, LocalEntity>,
    waitForSaves: () => Promise<void>,
    onStateChange: (state: {
      status: "saving" | "loading" | "idle" | "error";
      syncType: "local" | null;
      errorMessage?: string;
      failedFiles?: { path: string; error: string }[];
    }) => void,
    checkForConflicts: () => Promise<void>,
    options?: {
      signal?: AbortSignal;
      onProgress?: (stats: any) => void;
      interactive?: boolean;
    },
  ) {
    return this.syncWithLocalFolder(
      activeVaultId,
      opfsHandle,
      "push",
      currentEntities,
      waitForSaves,
      onStateChange,
      checkForConflicts,
      options,
    );
  }

  async pull(
    activeVaultId: string,
    opfsHandle: FileSystemDirectoryHandle | undefined,
    currentEntities: Record<string, LocalEntity>,
    waitForSaves: () => Promise<void>,
    onStateChange: (state: {
      status: "saving" | "loading" | "idle" | "error";
      syncType: "local" | null;
      errorMessage?: string;
      failedFiles?: { path: string; error: string }[];
    }) => void,
    checkForConflicts: () => Promise<void>,
    options?: {
      signal?: AbortSignal;
      onProgress?: (stats: any) => void;
      interactive?: boolean;
    },
  ) {
    return this.syncWithLocalFolder(
      activeVaultId,
      opfsHandle,
      "pull",
      currentEntities,
      waitForSaves,
      onStateChange,
      checkForConflicts,
      options,
    );
  }

  private buildPathToEntityMap(
    currentEntities: Record<string, LocalEntity>,
  ): Map<string, LocalEntity> {
    const pathToEntity = new Map<string, LocalEntity>();
    for (const key in currentEntities) {
      if (!Object.prototype.hasOwnProperty.call(currentEntities, key)) continue;
      const e = currentEntities[key];
      if (e._path) {
        pathToEntity.set(e._path.join("/"), e);
      }
    }
    return pathToEntity;
  }

  private async runLockedSync(
    activeVaultId: string,
    localHandle: FileSystemDirectoryHandle,
    opfsHandle: FileSystemDirectoryHandle,
    direction: SyncDirection,
    pathToEntity: Map<string, LocalEntity>,
    onProgress?: (stats: any) => void,
    signal?: AbortSignal,
  ) {
    return this.withVaultLock(activeVaultId, async () => {
      const beforeSnapshot = await this.hooks?.onBeforeSync?.(
        activeVaultId,
        direction,
      );
      const syncResult = await this.syncEngine.sync(
        activeVaultId,
        localHandle,
        opfsHandle,
        direction,
        async (path, _meta) => {
          if (path.includes(".conflict-")) return false;
          if (!path.endsWith(".md") && !path.endsWith(".markdown")) return true;
          if (pathToEntity.has(path) || _meta.size > 1024 * 1024) return true;
          try {
            if (!(_meta.handle instanceof FileSystemFileHandle)) return true;
            const file = await _meta.handle.getFile();
            const { metadata } = this.ioAdapter.parseMarkdown(
              await file.text(),
            );
            return !!(metadata.id || metadata.title);
          } catch (err) {
            console.error(
              `[SyncCoordinator] Failed to parse markdown for validation: ${path}`,
              err,
            );
            return false;
          }
        },
        onProgress,
        signal,
      );
      await this.hooks?.onAfterSync?.(
        activeVaultId,
        direction,
        syncResult,
        beforeSnapshot,
      );
      return syncResult;
    });
  }

  async syncWithLocalFolder(
    activeVaultId: string,
    opfsHandle: FileSystemDirectoryHandle | undefined,
    direction: SyncDirection,
    currentEntities: Record<string, LocalEntity>,
    waitForSaves: () => Promise<void>,
    onStateChange: (state: {
      status: "saving" | "loading" | "idle" | "error";
      syncType: "local" | null;
      errorMessage?: string;
      failedFiles?: { path: string; error: string }[];
    }) => void,
    checkForConflicts: () => Promise<void>,
    options?: {
      signal?: AbortSignal;
      onProgress?: (stats: any) => void;
      interactive?: boolean;
    },
  ) {
    // Defend against legacy/JS callers that still pass an AbortSignal as the
    // trailing argument (the old positional signature) — treat it as { signal }
    // rather than silently dropping it.
    const { signal, onProgress, interactive } =
      options instanceof AbortSignal ? { signal: options } : (options ?? {});
    if (!opfsHandle) return;
    if (signal?.aborted) return;

    let localHandle = await this.ioAdapter.getLocalHandle(activeVaultId);
    if (signal?.aborted) return;

    if (localHandle) {
      try {
        // Validate handle is still "hot" and accessible
        for await (const _ of localHandle) {
          break;
        }
      } catch (validationErr: any) {
        if (
          validationErr.name === "NotFoundError" ||
          validationErr.message?.includes("not found")
        ) {
          localHandle = null;
          await this.ioAdapter.deleteLocalHandle(activeVaultId);
        }
      }
    }

    if (localHandle) {
      try {
        const permission = await localHandle.queryPermission({
          mode: "readwrite",
        });
        if (permission !== "granted") {
          localHandle = null;
        }
      } catch (err: any) {
        console.warn("[SyncCoordinator] Permission query failed:", err);
        localHandle = null;
      }
    }

    if (!localHandle) {
      // Browsers only allow the directory picker inside a user gesture, so a
      // background sync must not attempt to prompt — it would throw a raw
      // SecurityError. Surface an actionable message instead.
      if (!interactive) {
        onStateChange({
          status: "error",
          syncType: null,
          errorMessage:
            "Folder link lost. Use the sync button to reconnect this vault to its local folder.",
        });
        return;
      }
      try {
        this.notifier.alert(
          "Please select a local folder to link this vault with. This is required to establish or reconnect a lost folder link.",
        );
        localHandle = await this.ioAdapter.showDirectoryPicker();
        await this.ioAdapter.setLocalHandle(activeVaultId, localHandle);
      } catch (_err: any) {
        if (_err.name === "AbortError") return;
        onStateChange({
          status: "error",
          syncType: null,
          errorMessage:
            _err.name === "SecurityError"
              ? "The browser blocked the folder picker. Click the sync button again to choose your folder."
              : _err.name === "NotSupportedError"
                ? _err.message
                : "Failed to select folder: " + _err.message,
        });
        return;
      }
    }

    try {
      await Promise.race([
        waitForSaves(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Save queue timeout")), 10000),
        ),
      ]).catch((_err) =>
        console.warn("Continuing sync despite save queue issues"),
      );

      onStateChange({
        status: direction === "push" ? "saving" : "loading",
        syncType: "local",
      });

      const pathToEntity = this.buildPathToEntityMap(currentEntities);
      const result = await this.runLockedSync(
        activeVaultId,
        localHandle!,
        opfsHandle,
        direction,
        pathToEntity,
        onProgress,
        signal,
      );

      const isHandleError = (msg: string) =>
        msg.includes("NotFoundError") ||
        msg.includes("could not be found") ||
        msg.includes("A requested file or directory could not be found");

      const hasHandleError =
        (result.error && isHandleError(result.error)) ||
        (result.failed && result.failed.some((f) => isHandleError(f.error)));

      if (hasHandleError) {
        onStateChange({ status: "idle", syncType: null });
        this.notifier.notify(
          "Local folder link lost. Please re-select the folder.",
          "error",
        );
        await this.ioAdapter.deleteLocalHandle(activeVaultId);
        return;
      }

      if (result.error) {
        onStateChange({
          status: "error",
          syncType: null,
          errorMessage: result.error,
          failedFiles: result.failed,
        });
      } else {
        onStateChange({
          status: "idle",
          syncType: null,
          failedFiles: result.failed,
        });
        await checkForConflicts();
        const actionType = direction === "push" ? "Save" : "Load";
        const failureCount = result.failed?.length ?? 0;
        const summary =
          `${actionType} complete: ${result.created.length} created, ` +
          `${result.updated.length} updated, ${result.deleted.length} deleted.`;
        if (failureCount > 0) {
          this.notifier.notify(
            `${summary} ${failureCount} file${failureCount === 1 ? "" : "s"} failed.`,
            "warning",
          );
        } else {
          this.notifier.notify(summary, "success");
        }
      }
    } catch (e: any) {
      if (e.name === "AbortError") {
        onStateChange({ status: "idle", syncType: null });
        return;
      }
      onStateChange({
        status: "error",
        syncType: null,
        errorMessage: e.message,
      });
    }
  }
}
