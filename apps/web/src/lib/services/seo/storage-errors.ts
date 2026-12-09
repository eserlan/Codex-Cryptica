import type { StorageLike } from "#lib/utils/runtime-deps.js";

export type BrowserStorageFailureKind =
  | "quota_exceeded"
  | "storage_blocked"
  | "unknown";

function createSecurityError(message: string): Error {
  if (typeof DOMException !== "undefined") {
    return new DOMException(message, "SecurityError");
  }
  const error = new Error(message);
  error.name = "SecurityError";
  return error;
}

/**
 * Classifies browser storage errors into storage-full vs storage-blocked.
 * Walks `.cause` up to 3 levels to catch wrapped DOMExceptions.
 */
export function classifyStorageError(err: unknown): BrowserStorageFailureKind {
  let current: unknown = err;
  for (
    let depth = 0;
    depth < 3 && current && typeof current === "object";
    depth++
  ) {
    const record = current as {
      name?: unknown;
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    const name = typeof record.name === "string" ? record.name : "";
    const code = typeof record.code === "number" ? record.code : undefined;
    const message = typeof record.message === "string" ? record.message : "";

    if (
      name === "QuotaExceededError" ||
      name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      code === 22 ||
      code === 1014 ||
      /\b(?:QuotaExceededError|NS_ERROR_DOM_QUOTA_REACHED)\b/i.test(message)
    ) {
      return "quota_exceeded";
    }

    if (
      name === "SecurityError" ||
      name === "NotAllowedError" ||
      /\bSecurityError\b/i.test(message)
    ) {
      return "storage_blocked";
    }

    current = record.cause;
  }

  return "unknown";
}

/**
 * Resolves `globalThis.localStorage` lazily without swallowing quota or
 * permission errors, throwing a SecurityError when storage is unavailable.
 */
function getStrictLocalStorage(): Storage {
  let storage: Storage | undefined;
  try {
    storage = globalThis.localStorage;
  } catch (err) {
    const kind = classifyStorageError(err);
    if (kind !== "unknown") throw err;
    throw createSecurityError("Browser storage access is blocked.");
  }
  if (!storage) {
    throw createSecurityError("Browser storage is unavailable.");
  }
  return storage;
}

/**
 * Lazy `StorageLike` backed by `localStorage` that surfaces storage exceptions
 * rather than silently discarding them (so quota vs blocked errors are kept apart).
 */
export const strictLocalStorage: StorageLike = {
  getItem(key) {
    return getStrictLocalStorage().getItem(key);
  },
  setItem(key, value) {
    getStrictLocalStorage().setItem(key, value);
  },
  removeItem(key) {
    getStrictLocalStorage().removeItem(key);
  },
  get length(): number {
    return getStrictLocalStorage().length;
  },
  key(index: number): string | null {
    return getStrictLocalStorage().key(index);
  },
};

export function writePendingStorage(key: string, value: string): void {
  getStrictLocalStorage().setItem(key, value);
}

/**
 * Non-throwing read used strictly for pre-boot UI hints (e.g. suppressing
 * landing flash when a pending draft is staged).
 */
export function readPendingStorageSafe(key: string): string | null {
  try {
    return getStrictLocalStorage().getItem(key);
  } catch {
    return null;
  }
}

export function formatStagingStorageError(
  kind: BrowserStorageFailureKind,
  options: { isHubBatch?: boolean } = {},
): string {
  if (kind === "quota_exceeded") {
    return options.isHubBatch
      ? "Browser storage is full. Clear some site storage or copy drafts manually."
      : "Browser storage is full. Clear some site storage or copy the Markdown below instead.";
  }
  return options.isHubBatch
    ? "Storage access is blocked. Please copy drafts manually."
    : "Storage access is blocked. Please copy the Markdown below instead.";
}

export function formatImportPageStagingError(
  kind: BrowserStorageFailureKind,
): string {
  if (kind === "quota_exceeded") {
    return "Browser storage is full. Free up site storage or import fewer entries at once.";
  }
  return "Storage access is blocked. Allow site storage in your browser settings and try again.";
}

export function formatImportStorageError(
  kind: BrowserStorageFailureKind,
  fallbackMessage?: string,
): string {
  if (kind === "quota_exceeded") {
    return "Browser storage is full. Free up space in this browser and retry — your generated draft is still saved.";
  }
  if (kind === "storage_blocked") {
    return "Browser storage is blocked. Allow site storage in your browser settings and retry — your generated draft is still saved.";
  }
  return (
    fallbackMessage ||
    "Import failed. Please retry — your generated draft is still saved."
  );
}
