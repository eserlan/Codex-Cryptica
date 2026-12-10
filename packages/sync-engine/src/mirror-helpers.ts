import { type Clock, type IdGenerator, type VaultLockFn } from "@codex/runtime";
import { hashBlob } from "./hash";
import { type SyncRegistry } from "./SyncRegistry";
import { type MirrorTargetFs, type MirrorTargetStat } from "./FsaMirrorTarget";
import { type MirrorPendingEntry, type SyncEntry } from "./types";

export const DEFAULT_MIRROR_DEBOUNCE_MS = 800;
export const MAX_AUTO_ERROR_ATTEMPTS = 3;
const MTIME_TOLERANCE_MS = 1000;

export interface MirrorOpfsReader {
  readFile(
    vaultId: string,
    filePath: string,
  ): Promise<{ blob: Blob; size: number; lastModified: number } | null>;
}

export interface MirrorConfigStore {
  isAutoMirrorEnabled(vaultId: string): Promise<boolean>;
  hasVerifiedBaseline(vaultId: string): Promise<boolean>;
}

export interface MirrorDrainSummary {
  vaultId: string;
  status:
    | "disabled"
    | "up_to_date"
    | "permission_required"
    | "conflict_or_error"
    | "aborted";
  processed: number;
  written: number;
  deleted: number;
  skipped: number;
  conflicts: number;
  errors: number;
  remainingPending: number;
}

export interface WriteThroughMirrorServiceDependencies {
  registry: SyncRegistry;
  opfsReader: MirrorOpfsReader;
  targetFs: MirrorTargetFs;
  configStore: MirrorConfigStore;
  withVaultLock?: VaultLockFn;
  clock?: Clock;
  idGenerator?: IdGenerator;
  debounceMs?: number;
  onMirrorSynced?: (vaultId: string, timestamp: number) => Promise<void> | void;
  onStatusChanged?: (vaultId: string) => Promise<void> | void;
}

export type EntryOutcome = "written" | "deleted" | "skipped" | "conflict";

export function normalizeMirrorPath(filePath: string): string | null {
  let normalized = filePath.replace(/\\/g, "/");
  while (normalized.startsWith("./")) {
    normalized = normalized.slice(2);
  }
  normalized = normalized.replace(/^\/+/, "");
  if (!normalized || normalized.endsWith("/")) return null;
  const parts = normalized.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) {
    return null;
  }
  return normalized;
}

/** Files/prefixes never written or tracked by write-through folder mirroring. */
export function isMirrorExcludedPath(filePath: string): boolean {
  const normalized = normalizeMirrorPath(filePath);
  if (!normalized) return true;
  if (normalized.includes(".conflict-")) return true;
  if (normalized === "snapshots" || normalized.startsWith("snapshots/")) {
    return true;
  }
  if (normalized === ".cache" || normalized.startsWith(".cache/")) {
    return true;
  }
  return false;
}

export function isProtectedDeletePath(filePath: string): boolean {
  return filePath.startsWith("images/") || filePath.startsWith(".cache/");
}

export type BaselineVerificationResult =
  | { matched: true; via: "metadata" | "sha256"; fsHash?: string }
  | {
      matched: false;
      reason:
        | "prior_conflict"
        | "size_mismatch"
        | "missing_baseline_hash"
        | "hash_mismatch";
      fsHash?: string;
    };

export async function verifyDiskMatchesBaseline(
  baseline: SyncEntry,
  fsMeta: Extract<MirrorTargetStat, { exists: true }>,
): Promise<BaselineVerificationResult> {
  if (baseline.status !== "SYNCED") {
    return { matched: false, reason: "prior_conflict" };
  }
  if (
    baseline.lastSyncedFsSize === undefined ||
    fsMeta.size !== baseline.lastSyncedFsSize
  ) {
    return { matched: false, reason: "size_mismatch" };
  }
  if (
    baseline.lastSyncedFsModified !== undefined &&
    Math.abs(fsMeta.lastModified - baseline.lastSyncedFsModified) <=
      MTIME_TOLERANCE_MS
  ) {
    return { matched: true, via: "metadata" };
  }
  if (!baseline.lastSyncedOpfsHash) {
    return { matched: false, reason: "missing_baseline_hash" };
  }
  const fsHash = await hashBlob(fsMeta.file);
  if (fsHash === baseline.lastSyncedOpfsHash) {
    return { matched: true, via: "sha256", fsHash };
  }
  return { matched: false, reason: "hash_mismatch", fsHash };
}

export function countRemainingRows(rows: MirrorPendingEntry[]): {
  pending: number;
  conflicts: number;
  errors: number;
} {
  let pending = 0;
  let conflicts = 0;
  let errors = 0;
  for (const row of rows) {
    if (row.status === "pending") pending++;
    else if (row.status === "conflict") conflicts++;
    else if (row.status === "error") errors++;
  }
  return { pending, conflicts, errors };
}

export function shouldNotifyMirrorSynced(
  status: MirrorDrainSummary["status"],
  processed: number,
  remaining: { pending: number; conflicts: number; errors: number },
): boolean {
  if (status !== "up_to_date" || processed === 0) return false;
  return (
    remaining.pending === 0 &&
    remaining.conflicts === 0 &&
    remaining.errors === 0
  );
}

export function deriveDrainStatus(
  stopReason: "permission" | "disconnected" | "aborted" | null,
  remaining: { conflicts: number; errors: number },
): MirrorDrainSummary["status"] {
  if (stopReason === "permission") return "permission_required";
  if (stopReason === "aborted") return "aborted";
  if (
    stopReason === "disconnected" ||
    remaining.conflicts > 0 ||
    remaining.errors > 0
  ) {
    return "conflict_or_error";
  }
  return "up_to_date";
}
