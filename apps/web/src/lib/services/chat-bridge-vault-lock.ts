const VAULT_WRITE_LOCK_PREFIX = "codex-vault-write:";
export const DEFAULT_VAULT_WRITE_LOCK_TIMEOUT_MS = 5000;

export class VaultWriteLockTimeoutError extends Error {
  readonly code = "lock_timeout" as const;
  readonly vaultId: string;
  readonly timeoutMs: number;

  constructor(vaultId: string, timeoutMs: number) {
    super(
      `Timed out acquiring write lock for vault "${vaultId}" after ${timeoutMs}ms.`,
    );
    this.name = "VaultWriteLockTimeoutError";
    this.vaultId = vaultId;
    this.timeoutMs = timeoutMs;
  }
}

export interface VaultWriteLockOptions {
  timeoutMs?: number;
  locks?: Pick<LockManager, "request"> | null;
}

export function vaultWriteLockName(vaultId: string): string {
  return `${VAULT_WRITE_LOCK_PREFIX}${vaultId}`;
}

export function isVaultWriteLockTimeoutError(
  error: unknown,
): error is VaultWriteLockTimeoutError {
  return (
    error instanceof VaultWriteLockTimeoutError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === "lock_timeout")
  );
}

const fallbackLocks = new Map<string, Promise<void>>();

export function normalizeLockTimeout(rawTimeout?: number): number {
  const timeout = rawTimeout ?? DEFAULT_VAULT_WRITE_LOCK_TIMEOUT_MS;
  return Number.isFinite(timeout) && timeout >= 0
    ? timeout
    : DEFAULT_VAULT_WRITE_LOCK_TIMEOUT_MS;
}

export function resolveWebLocks(
  override?: Pick<LockManager, "request"> | null,
): Pick<LockManager, "request"> | undefined {
  if (override !== undefined) return override ?? undefined;
  return typeof globalThis.navigator !== "undefined"
    ? globalThis.navigator.locks
    : undefined;
}

export function isFallbackQueueLockHeld(lockName: string): boolean {
  return fallbackLocks.has(lockName);
}

export async function withWebLockByName<T>(
  locks: Pick<LockManager, "request">,
  lockName: string,
  vaultId: string,
  fn: () => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let acquired = false;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      if (acquired) return;
      timedOut = true;
      controller.abort();
      reject(new VaultWriteLockTimeoutError(vaultId, timeoutMs));
    }, timeoutMs);
  });

  const requestPromise = locks
    .request(lockName, { signal: controller.signal }, async () => {
      if (timedOut) {
        throw new VaultWriteLockTimeoutError(vaultId, timeoutMs);
      }
      acquired = true;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      return await fn();
    })
    .catch((err) => {
      if (
        timedOut ||
        controller.signal.aborted ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        throw new VaultWriteLockTimeoutError(vaultId, timeoutMs);
      }
      throw err;
    });

  // Prevent unhandled rejection if timeout wins the race while requestPromise settles later.
  void requestPromise.catch(() => undefined);

  try {
    return await Promise.race([requestPromise, timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }
}

export async function withFallbackQueueLockByName<T>(
  lockName: string,
  vaultId: string,
  fn: () => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const previous = fallbackLocks.get(lockName) ?? Promise.resolve();
  let settleTail!: () => void;
  const currentTail = new Promise<void>((resolve) => {
    settleTail = resolve;
  });
  const releaseTail = () => {
    if (fallbackLocks.get(lockName) === currentTail) {
      fallbackLocks.delete(lockName);
    }
    settleTail();
  };
  fallbackLocks.set(lockName, currentTail);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(new VaultWriteLockTimeoutError(vaultId, timeoutMs));
    }, timeoutMs);
  });

  try {
    await Promise.race([previous, timeoutPromise]);
  } catch (err) {
    // Keep mutual exclusion intact: do not release our queue slot until the prior holder finishes.
    void previous.finally(releaseTail);
    throw err;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }

  if (timedOut) {
    void previous.finally(releaseTail);
    throw new VaultWriteLockTimeoutError(vaultId, timeoutMs);
  }

  try {
    return await fn();
  } finally {
    releaseTail();
  }
}

/**
 * Serializes writes targeting the same `vaultId` across foreground tabs and
 * service workers using Web Locks (`codex-vault-write:<vaultId>`) with an
 * AbortController timeout and a per-vault promise-queue fallback when Web Locks
 * are unavailable. Distinct `vaultId`s execute concurrently.
 */
export async function withVaultWriteLock<T>(
  vaultId: string,
  fn: () => Promise<T>,
  options: VaultWriteLockOptions = {},
): Promise<T> {
  const trimmed = vaultId.trim();
  if (!trimmed) {
    throw new Error("vaultId is required for write locking.");
  }
  const timeoutMs = normalizeLockTimeout(options.timeoutMs);
  const lockName = vaultWriteLockName(trimmed);
  const locks = resolveWebLocks(options.locks);
  if (locks && typeof locks.request === "function") {
    return withWebLockByName(locks, lockName, trimmed, fn, timeoutMs);
  }
  return withFallbackQueueLockByName(lockName, trimmed, fn, timeoutMs);
}
