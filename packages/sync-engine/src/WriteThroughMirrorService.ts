import { type OpfsMutationEvent } from "@codex/events";
import {
  type Clock,
  type IdGenerator,
  type VaultLockFn,
  systemClock,
  systemIdGenerator,
  withVaultMirrorLock,
} from "@codex/runtime";
import {
  MirrorPermissionError,
  MirrorRootDisconnectedError,
} from "./FsaMirrorTarget";
import { MirrorEntryProcessor } from "./mirror-entry-processor";
import {
  DEFAULT_MIRROR_DEBOUNCE_MS,
  MAX_AUTO_ERROR_ATTEMPTS,
  type MirrorConfigStore,
  type MirrorDrainSummary,
  type MirrorOpfsReader,
  type WriteThroughMirrorServiceDependencies,
  countRemainingRows,
  deriveDrainStatus,
  isMirrorExcludedPath,
  normalizeMirrorPath,
  shouldNotifyMirrorSynced,
} from "./mirror-helpers";
import { type MirrorPendingEntry } from "./types";

export {
  DEFAULT_MIRROR_DEBOUNCE_MS,
  MAX_AUTO_ERROR_ATTEMPTS,
  isMirrorExcludedPath,
  type MirrorConfigStore,
  type MirrorDrainSummary,
  type MirrorOpfsReader,
  type WriteThroughMirrorServiceDependencies,
};

/**
 * Mirrors internal OPFS vault mutations into an opt-in user-linked local folder
 * with baseline verification, conflict isolation, and cross-tab locking.
 */
export class WriteThroughMirrorService {
  private readonly withVaultLock: VaultLockFn;
  private readonly clock: Clock;
  private readonly idGenerator: IdGenerator;
  private readonly debounceMs: number;
  private readonly processor: MirrorEntryProcessor;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly enqueueChains = new Map<string, Promise<void>>();
  private readonly knownVaults = new Set<string>();
  private disposed = false;

  constructor(private readonly deps: WriteThroughMirrorServiceDependencies) {
    this.withVaultLock = deps.withVaultLock ?? withVaultMirrorLock;
    this.clock = deps.clock ?? systemClock;
    this.idGenerator = deps.idGenerator ?? systemIdGenerator;
    this.debounceMs = deps.debounceMs ?? DEFAULT_MIRROR_DEBOUNCE_MS;
    this.processor = new MirrorEntryProcessor(deps, this.clock);
  }

  async enqueueMutation(event: OpfsMutationEvent): Promise<void> {
    if (this.disposed) return;
    const normalizedPath = normalizeMirrorPath(event.filePath);
    if (!normalizedPath || isMirrorExcludedPath(normalizedPath)) return;

    const prev = this.enqueueChains.get(event.vaultId) ?? Promise.resolve();
    const next = prev
      .then(() =>
        this.persistEnqueue(event.vaultId, normalizedPath, event.type),
      )
      .catch((err) => {
        console.warn("[WriteThroughMirror] Enqueue failed", err);
      });
    this.enqueueChains.set(event.vaultId, next);
    try {
      await next;
    } finally {
      if (this.enqueueChains.get(event.vaultId) === next) {
        this.enqueueChains.delete(event.vaultId);
      }
    }
  }

  private async persistEnqueue(
    vaultId: string,
    filePath: string,
    op: "put" | "delete",
  ): Promise<void> {
    if (this.disposed) return;
    if (!(await this.deps.configStore.isAutoMirrorEnabled(vaultId))) return;

    const existing = await this.deps.registry.getMirrorPending(
      vaultId,
      filePath,
    );
    const now = this.clock.now();
    const enqueuedAt =
      existing?.status === "pending" ? existing.enqueuedAt : now;

    const version = this.idGenerator.uuid();
    await this.deps.registry.putMirrorPending({
      vaultId,
      filePath,
      op,
      status: "pending",
      version,
      enqueuedAt,
      updatedAt: now,
      attempts: 0,
    });

    // Guard against concurrent disable/relink/unlink flipping autoMirror off mid-enqueue.
    if (!(await this.deps.configStore.isAutoMirrorEnabled(vaultId))) {
      await this.deps.registry.deleteMirrorPendingIfVersion(
        vaultId,
        filePath,
        version,
      );
      this.cancelVault(vaultId);
      return;
    }

    this.knownVaults.add(vaultId);
    this.armDebounce(vaultId);
    await this.notifyStatusChanged(vaultId);
  }

  private armDebounce(vaultId: string): void {
    if (this.disposed) return;
    this.cancelVault(vaultId);
    const timer = setTimeout(() => {
      this.timers.delete(vaultId);
      void this.drainVault(vaultId, { includeErrors: false }).catch((err) => {
        console.warn("[WriteThroughMirror] Scheduled drain failed", err);
      });
    }, this.debounceMs);
    this.timers.set(vaultId, timer);
  }

  cancelVault(vaultId: string): void {
    const timer = this.timers.get(vaultId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(vaultId);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  async flushAll(options?: { signal?: AbortSignal }): Promise<void> {
    const vaultIds = new Set<string>([
      ...this.timers.keys(),
      ...this.knownVaults,
    ]);
    for (const vaultId of vaultIds) {
      this.cancelVault(vaultId);
    }
    await Promise.all(
      Array.from(vaultIds).map((vaultId) =>
        this.drainVault(vaultId, {
          signal: options?.signal,
          includeErrors: false,
        }),
      ),
    );
  }

  async drainVault(
    vaultId: string,
    options?: { signal?: AbortSignal; includeErrors?: boolean },
  ): Promise<MirrorDrainSummary> {
    // Wait for any in-flight enqueue persistence before scanning mirror_pending.
    while (this.enqueueChains.has(vaultId)) {
      await this.enqueueChains.get(vaultId);
    }

    // Clear timer on entry so edits arriving mid-drain arm a fresh follow-up timer cleanly.
    this.cancelVault(vaultId);
    this.knownVaults.add(vaultId);

    const includeErrors = options?.includeErrors !== false;

    const summary = await this.withVaultLock(vaultId, async () => {
      const [enabled, verified] = await Promise.all([
        this.deps.configStore.isAutoMirrorEnabled(vaultId),
        this.deps.configStore.hasVerifiedBaseline(vaultId),
      ]);

      if (!enabled || !verified) {
        return this.emptySummary(vaultId, "disabled");
      }

      const allRows = await this.deps.registry.getMirrorPendingByVault(vaultId);
      const rowsToProcess = allRows.filter(
        (row) =>
          row.status === "pending" ||
          (row.status === "error" &&
            (includeErrors || (row.attempts ?? 0) < MAX_AUTO_ERROR_ATTEMPTS)),
      );

      if (rowsToProcess.length === 0) {
        const hasIssue = allRows.some(
          (r) => r.status === "conflict" || r.status === "error",
        );
        return this.emptySummary(
          vaultId,
          hasIssue ? "conflict_or_error" : "up_to_date",
        );
      }

      const permission = await this.deps.targetFs.checkPermission(vaultId);
      if (permission === "prompt" || permission === "denied") {
        return {
          ...this.emptySummary(vaultId, "permission_required"),
          remainingPending: allRows.filter((r) => r.status === "pending")
            .length,
        };
      }
      if (permission === "missing") {
        return {
          ...this.emptySummary(vaultId, "conflict_or_error"),
          remainingPending: allRows.filter((r) => r.status === "pending")
            .length,
        };
      }

      return this.processRows(vaultId, rowsToProcess, options?.signal);
    });

    await this.notifyStatusChanged(vaultId);
    return summary;
  }

  private async processRows(
    vaultId: string,
    rows: MirrorPendingEntry[],
    signal?: AbortSignal,
  ): Promise<MirrorDrainSummary> {
    const counts = {
      processed: 0,
      written: 0,
      deleted: 0,
      skipped: 0,
      conflicts: 0,
      errors: 0,
    };
    let stopReason: "permission" | "disconnected" | "aborted" | null = null;

    for (const row of rows) {
      if (signal?.aborted) {
        stopReason = "aborted";
        break;
      }
      stopReason = await this.runSingleRow(row, counts);
      if (stopReason !== null) break;
    }

    const remainingRows =
      await this.deps.registry.getMirrorPendingByVault(vaultId);
    const remaining = countRemainingRows(remainingRows);
    const status = deriveDrainStatus(stopReason, remaining);

    if (shouldNotifyMirrorSynced(status, counts.processed, remaining)) {
      await this.notifyMirrorSynced(vaultId);
    }

    return {
      vaultId,
      status,
      ...counts,
      remainingPending: remaining.pending,
    };
  }

  private async runSingleRow(
    row: MirrorPendingEntry,
    counts: {
      processed: number;
      written: number;
      deleted: number;
      skipped: number;
      conflicts: number;
      errors: number;
    },
  ): Promise<"permission" | "disconnected" | null> {
    try {
      const outcome = await this.processor.processEntry(row);
      counts.processed++;
      if (outcome === "written") counts.written++;
      else if (outcome === "deleted") counts.deleted++;
      else if (outcome === "skipped") counts.skipped++;
      else counts.conflicts++;
      return null;
    } catch (err) {
      if (err instanceof MirrorPermissionError) return "permission";
      if (err instanceof MirrorRootDisconnectedError) return "disconnected";
      counts.processed++;
      counts.errors++;
      const message = err instanceof Error ? err.message : String(err);
      await this.processor.markRowErrorIfVersion(row, message);
      return null;
    }
  }

  private async notifyMirrorSynced(vaultId: string): Promise<void> {
    try {
      await this.deps.onMirrorSynced?.(vaultId, this.clock.now());
    } catch (err) {
      console.warn("[WriteThroughMirror] onMirrorSynced failed", err);
    }
  }

  private async notifyStatusChanged(vaultId: string): Promise<void> {
    try {
      await this.deps.onStatusChanged?.(vaultId);
    } catch (err) {
      console.warn("[WriteThroughMirror] onStatusChanged failed", err);
    }
  }

  private emptySummary(
    vaultId: string,
    status: MirrorDrainSummary["status"],
  ): MirrorDrainSummary {
    return {
      vaultId,
      status,
      processed: 0,
      written: 0,
      deleted: 0,
      skipped: 0,
      conflicts: 0,
      errors: 0,
      remainingPending: 0,
    };
  }
}
