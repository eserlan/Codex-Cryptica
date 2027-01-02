import {
  isFallbackQueueLockHeld,
  normalizeLockTimeout,
  resolveWebLocks,
  withFallbackQueueLockByName,
  withWebLockByName,
  type VaultWriteLockOptions,
} from "#lib/services/chat-bridge-vault-lock.js";

const PENDING_CHANGES_LOCK_PREFIX = "codex-chat-bridge-changes";

/** Per-vault lock name shared by chat-bridge queue writers and cloud pull merges. */
function pendingChangesLockName(vaultId?: string): string {
  const trimmed = vaultId?.trim();
  return trimmed
    ? `${PENDING_CHANGES_LOCK_PREFIX}:${trimmed}`
    : PENDING_CHANGES_LOCK_PREFIX;
}

/**
 * Acquires only the in-process per-vault queue lock. Call synchronously at the
 * start of a `ChatBridgeChanges` `alone` callback so fallback serialization
 * stays atomic when Web Locks are unavailable or overridden in tests.
 */
export function withLocalPendingChangesLock<T>(
  vaultId: string,
  work: () => Promise<T>,
  timeoutMs?: number,
): Promise<T> {
  const trimmed = vaultId.trim();
  if (!trimmed) {
    throw new Error("vaultId is required for pending-changes locking.");
  }
  return withFallbackQueueLockByName(
    pendingChangesLockName(trimmed),
    trimmed,
    work,
    normalizeLockTimeout(timeoutMs),
  );
}

class CrossContextLockUnavailableError extends Error {
  readonly code = "cross_context_lock_unavailable" as const;
  readonly vaultId: string;

  constructor(vaultId: string) {
    super(`Cross-context Web Locks are unavailable for vault "${vaultId}".`);
    this.name = "CrossContextLockUnavailableError";
    this.vaultId = vaultId;
  }
}

export function isCrossContextLockUnavailableError(
  error: unknown,
): error is CrossContextLockUnavailableError {
  return (
    error instanceof CrossContextLockUnavailableError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === "cross_context_lock_unavailable")
  );
}

export interface PendingChangesLockOptions extends VaultWriteLockOptions {
  /**
   * When true, fails closed with `CrossContextLockUnavailableError` instead of
   * falling back to the module-local queue when Web Locks are unavailable.
   */
  requireCrossContext?: boolean;
}

/**
 * Waits for the per-vault pending-changes lock across tabs (Web Locks) and
 * within the current tab (fallback queue) with a bounded timeout. Throws
 * `VaultWriteLockTimeoutError` if the lock cannot be acquired in time, or
 * `CrossContextLockUnavailableError` when `requireCrossContext` is true and
 * Web Locks are unavailable.
 */
export function withPendingChangesLock<T>(
  vaultId: string,
  work: () => Promise<T>,
  options: PendingChangesLockOptions = {},
): Promise<T> {
  const trimmed = vaultId.trim();
  if (!trimmed) {
    throw new Error("vaultId is required for pending-changes locking.");
  }
  const lockName = pendingChangesLockName(trimmed);
  const timeoutMs = normalizeLockTimeout(options.timeoutMs);
  const deadline = Date.now() + timeoutMs;
  const runLocal = () =>
    withFallbackQueueLockByName(
      lockName,
      trimmed,
      work,
      Math.max(0, deadline - Date.now()),
    );
  const locks = resolveWebLocks(options.locks);
  if (locks && typeof locks.request === "function") {
    return withWebLockByName(locks, lockName, trimmed, runLocal, timeoutMs);
  }
  if (options.requireCrossContext) {
    return Promise.reject(new CrossContextLockUnavailableError(trimmed));
  }
  return runLocal();
}

/**
 * Non-blocking attempt used by `ChatBridgeChanges`'s default `alone` hook.
 * Must be paired with `withLocalPendingChangesLock` invoked synchronously at
 * the start of `run` when Web Locks are unavailable.
 */
export async function tryAcquirePendingChangesLock(
  vaultId: string | undefined,
  run: () => Promise<void>,
  locks?: Pick<LockManager, "request"> | null,
): Promise<void> {
  const lockName = pendingChangesLockName(vaultId);
  const webLocks = resolveWebLocks(locks);
  if (webLocks && typeof webLocks.request === "function") {
    await webLocks.request(lockName, { ifAvailable: true }, async (lock) => {
      if (lock) await run();
    });
    return;
  }
  if (isFallbackQueueLockHeld(lockName)) return;
  await run();
}
