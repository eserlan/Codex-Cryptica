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

/**
 * Waits for the per-vault pending-changes lock across tabs (Web Locks) and
 * within the current tab (fallback queue) with a bounded timeout. Throws
 * `VaultWriteLockTimeoutError` if the lock cannot be acquired in time.
 */
export function withPendingChangesLock<T>(
  vaultId: string,
  work: () => Promise<T>,
  options: VaultWriteLockOptions = {},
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
