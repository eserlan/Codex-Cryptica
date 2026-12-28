/**
 * Shared runtime seams and pure helpers used across workspace packages.
 *
 * Ambient dependency defaults resolve globals lazily at call time — never
 * captured at construction (the lesson from #1363).
 */
export { singularUnit, travelCostLabel } from "./travel-cost";
export { extractJsonObject } from "./extract-json-object";

export interface Clock {
  now(): number;
}

export interface IdGenerator {
  uuid(): string;
}

/** Production clock backed by `Date`. */
export const systemClock: Clock = {
  now: () => Date.now(),
};

/**
 * Production id generator backed by `crypto.randomUUID`, resolved lazily.
 * Falls back to a non-cryptographic UUID v4 when `crypto.randomUUID` is
 * unavailable (older browsers, some SSR/worker contexts) so callers never
 * crash purely from missing an id and keep the `uuid()` output shape.
 */
export const systemIdGenerator: IdGenerator = {
  uuid: () => {
    if (
      typeof globalThis.crypto !== "undefined" &&
      typeof globalThis.crypto.randomUUID === "function"
    ) {
      return globalThis.crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
      const random = Math.floor(Math.random() * 16);
      const value = char === "x" ? random : (random & 0x3) | 0x8;
      return value.toString(16);
    });
  },
};

export const VAULT_MIRROR_LOCK_PREFIX = "codex-folder-mirror:";

export type VaultLockFn = <T>(
  vaultId: string,
  operation: () => Promise<T>,
) => Promise<T>;

export function vaultMirrorLockName(vaultId: string): string {
  return `${VAULT_MIRROR_LOCK_PREFIX}${vaultId}`;
}

const fallbackVaultLocks = new Map<string, Promise<void>>();

/**
 * Serialize per-vault local folder mirror and sync operations.
 * Uses navigator.locks when available for cross-tab mutual exclusion,
 * falling back to a per-vault promise queue in test/non-Web-Locks runtimes.
 */
export async function withVaultMirrorLock<T>(
  vaultId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const locks =
    typeof globalThis.navigator !== "undefined"
      ? globalThis.navigator.locks
      : undefined;
  if (locks && typeof locks.request === "function") {
    return locks.request(vaultMirrorLockName(vaultId), () => operation());
  }

  const previous = fallbackVaultLocks.get(vaultId) ?? Promise.resolve();
  const execution = previous.then(() => operation());
  const tail = execution.then(
    () => {
      if (fallbackVaultLocks.get(vaultId) === tail) {
        fallbackVaultLocks.delete(vaultId);
      }
    },
    () => {
      if (fallbackVaultLocks.get(vaultId) === tail) {
        fallbackVaultLocks.delete(vaultId);
      }
    },
  );
  fallbackVaultLocks.set(vaultId, tail);
  return execution;
}
