import type {
  AdventureArchiveEntry,
  AdventureSessionRepository,
} from "#lib/services/adventure/adventure-session-repository.js";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import type { SoloSessionIdentity } from "./solo-adventure-eligibility.js";
export const SOLO_SAVE_INDEX_KEY = "codex_solo_adventure_library_v1";
export const SOLO_LIBRARY_PAGE_SIZE = 20;
export const SOLO_VAULT_ENTRY_LIMIT = 20;
export const SOLO_LIBRARY_VAULT_PROBE_BUDGET = 25;
export const SOLO_DURABLE_INDEX_FILENAME = "solo-adventure-library.json";

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,160}$/;

type SoloSaveErrorCode =
  | "guest-restricted"
  | "storage-unavailable"
  | "storage-full"
  | "storage-permission"
  | "missing-save"
  | "write-failed";

export class SoloSaveError extends Error {
  constructor(
    readonly code: SoloSaveErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "SoloSaveError";
  }
}

export interface SoloSaveIndex {
  version: 1;
  vaultIds: string[];
  lastPlayed: { vaultId: string; sessionId: string; updatedAt?: string } | null;
  pendingVault: { key: string; vaultId: string } | null;
  launchedTokens?: Record<string, SoloSessionIdentity>;
}

export interface SoloSavedAdventureItem {
  vaultId: string;
  entry: AdventureArchiveEntry;
  isLastPlayed: boolean;
}

export interface SoloLibraryCursor {
  vaultIndex: number;
  entryOffset: number;
}

export interface SoloLibraryListing {
  items: SoloSavedAdventureItem[];
  continueItem: SoloSavedAdventureItem | null;
  missingLastPlayed: SoloSessionIdentity | null;
  hasMore: boolean;
  nextCursor: SoloLibraryCursor | null;
}

export interface SoloDurableIndexPort {
  read(): Promise<string | null>;
  write(json: string): Promise<void>;
}

export interface SoloAdventureSaveStoreDeps {
  storage?: StorageLike;
  durableIndex?: SoloDurableIndexPort | null;
  repository?: Pick<AdventureSessionRepository, "list" | "load">;
  createVault?: (name: string) => Promise<string>;
  hasVault?: (vaultId: string) => Promise<boolean>;
  isGuest?: () => boolean;
  vaultProbeBudget?: number;
}

export function isSafeId(value: unknown): value is string {
  return typeof value === "string" && SAFE_ID_PATTERN.test(value);
}

export function errorNameOf(cause: unknown): string {
  return cause && typeof cause === "object" && "name" in cause
    ? String((cause as { name: unknown }).name)
    : "";
}

export function isPermissionError(cause: unknown): boolean {
  const name = errorNameOf(cause);
  return name === "NotAllowedError" || name === "SecurityError";
}

export function isNotFoundError(cause: unknown): boolean {
  return errorNameOf(cause) === "NotFoundError";
}

export function classifyProvisionError(cause: unknown): SoloSaveError {
  if (cause instanceof SoloSaveError) return cause;
  const name = errorNameOf(cause);
  if (name === "QuotaExceededError") {
    return new SoloSaveError(
      "storage-full",
      "Device storage is full. Free some space and try again.",
      { cause },
    );
  }
  if (isPermissionError(cause)) {
    return new SoloSaveError(
      "storage-permission",
      "Browser storage permissions blocked creating a solo save.",
      { cause },
    );
  }
  return new SoloSaveError(
    "storage-unavailable",
    "Local storage on this device is unavailable right now.",
    { cause },
  );
}
