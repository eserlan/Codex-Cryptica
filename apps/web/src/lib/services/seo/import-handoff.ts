import type { StorageLike } from "#lib/utils/runtime-deps.js";
import {
  classifyStorageError,
  formatImportStorageError,
  strictLocalStorage,
  type BrowserStorageFailureKind,
} from "./storage-errors.js";
import {
  PENDING_IMPORT_KEY,
  type PendingImportClaimCoordinator,
} from "./pending-import-claim.js";
import { PENDING_IMPORT_PROGRESS_KEY } from "./import-progress.js";
import type {
  CheckPendingImportOptions,
  DiscardPendingImportOptions,
  DiscardPendingImportResult,
  PendingImportResult,
} from "./import-types.js";
import {
  clearPendingAdventureChoices,
  parsePendingAdventureEnvelope,
} from "./pending-adventure-handoff.js";

export const STALE_PENDING_IMPORT_MESSAGE =
  "This staged adventure was discarded or replaced in another tab.";

export function importFailure(error: unknown, fallback?: string) {
  const failureKind = classifyStorageError(error);
  return {
    failureKind,
    message: formatImportStorageError(
      failureKind,
      error instanceof Error ? error.message : fallback,
    ),
  };
}

export function toFailedResult(
  failureKind: BrowserStorageFailureKind,
  message: string,
  identity?: { fingerprint?: string; packageId?: string },
): PendingImportResult {
  return {
    status: "failed",
    ...(failureKind !== "unknown" ? { failureKind } : {}),
    message,
    ...(identity?.fingerprint ? { fingerprint: identity.fingerprint } : {}),
    ...(identity?.packageId ? { packageId: identity.packageId } : {}),
  };
}

export class ImportHandoff {
  constructor(
    private storage: StorageLike,
    private claims: PendingImportClaimCoordinator,
    private win: any,
    private doc: any,
  ) {}

  private readPendingAdventurePackageId(): string | null {
    try {
      const raw = this.storage.getItem(PENDING_IMPORT_KEY);
      if (!raw) return null;
      const parsed = parsePendingAdventureEnvelope(raw);
      if (parsed.status === "ok") return parsed.envelope.packageId;
      return parsed.status === "invalid" ? (parsed.packageId ?? null) : null;
    } catch {
      return null;
    }
  }

  private checkPendingMatchesExpected(
    expectedRawPayload: string | null | undefined,
  ):
    | { ok: true; matches: boolean }
    | { ok: false; result: DiscardPendingImportResult } {
    if (expectedRawPayload === undefined) {
      return { ok: true, matches: true };
    }
    try {
      const currentRaw = this.storage.getItem(PENDING_IMPORT_KEY);
      return {
        ok: true,
        matches: currentRaw !== null && currentRaw === expectedRawPayload,
      };
    } catch (err) {
      const { failureKind, message } = importFailure(err);
      return { ok: false, result: { ok: false, failureKind, message } };
    }
  }

  private removePendingImportKey(): DiscardPendingImportResult | null {
    try {
      this.storage.removeItem(PENDING_IMPORT_KEY);
      return null;
    } catch (err) {
      const { failureKind, message } = importFailure(err);
      return { ok: false, failureKind, message };
    }
  }

  private shouldClearChoices(
    packageId: string | null,
    removedPending: boolean,
  ): boolean {
    if (!packageId) return false;
    if (removedPending) return true;
    return this.readPendingAdventurePackageId() !== packageId;
  }

  private cleanupConsumedKeys(
    packageId: string | null,
    removedPending: boolean,
    fingerprint?: string,
  ): void {
    try {
      if (removedPending) {
        this.storage.removeItem(PENDING_IMPORT_PROGRESS_KEY);
      }
      if (this.shouldClearChoices(packageId, removedPending)) {
        clearPendingAdventureChoices(packageId!, this.storage);
      }
      if (removedPending) {
        this.claims.clear();
      } else if (fingerprint) {
        this.claims.release(fingerprint);
      }
    } catch {
      // Best-effort cleanup of auxiliary keys once the payload itself is gone.
    }
  }

  private resolveChoicesPackageId(
    options: {
      choicesPackageId?: string;
      expectedRawPayload?: string | null;
    },
    matchesExpected: boolean,
  ): string | null {
    const explicit = options.choicesPackageId?.trim() || null;
    if (explicit) return explicit;
    if (options.expectedRawPayload !== undefined && !matchesExpected) {
      return null;
    }
    return this.readPendingAdventurePackageId();
  }

  private applyConsumedCleanup(
    options: {
      broadcast?: "imported" | "discarded";
      fingerprint?: string;
    },
    packageId: string | null,
    removedPending: boolean,
  ): void {
    this.cleanupConsumedKeys(packageId, removedPending, options.fingerprint);
    if (!removedPending) return;
    this.claims.broadcastOutcome({
      type: options.broadcast ?? "discarded",
      ...(options.fingerprint ? { fingerprint: options.fingerprint } : {}),
    });
  }

  /** Consumes the pending payload, auxiliary progress/choices keys, and claim. */
  consumePendingImport(options: {
    broadcast?: "imported" | "discarded";
    fingerprint?: string;
    choicesPackageId?: string;
    expectedRawPayload?: string | null;
  }): DiscardPendingImportResult {
    if (!this.storage) return { ok: true };
    const matchCheck = this.checkPendingMatchesExpected(
      options.expectedRawPayload,
    );
    if (!matchCheck.ok) return matchCheck.result;

    const shouldRemovePending = matchCheck.matches;
    const packageId = this.resolveChoicesPackageId(
      options,
      shouldRemovePending,
    );
    if (shouldRemovePending) {
      const removeFailure = this.removePendingImportKey();
      if (removeFailure) return removeFailure;
    }
    this.applyConsumedCleanup(options, packageId, shouldRemovePending);
    if (!shouldRemovePending) {
      return {
        ok: false,
        failureKind: "unknown",
        stale: true,
        message: STALE_PENDING_IMPORT_MESSAGE,
      };
    }
    return { ok: true };
  }

  /** Removes the pending draft, its progress record, and any active claim. */
  discardPendingImport(
    options?: DiscardPendingImportOptions,
  ): DiscardPendingImportResult {
    return this.consumePendingImport({
      broadcast: "discarded",
      ...(options?.expectedRawPayload !== undefined
        ? { expectedRawPayload: options.expectedRawPayload }
        : {}),
      ...(options?.fingerprint ? { fingerprint: options.fingerprint } : {}),
      ...(options?.choicesPackageId
        ? { choicesPackageId: options.choicesPackageId }
        : {}),
    });
  }

  hasHandoffQuery(): boolean {
    const search = this.win?.location?.search;
    if (typeof search !== "string" || !search) return false;
    const params = new URLSearchParams(search);
    const medium = params.get("utm_medium");
    const source = params.get("utm_source") ?? "";
    return (
      medium === "save-to-vault" ||
      medium === "save-all" ||
      source.startsWith("generator-") ||
      source.startsWith("importer-")
    );
  }

  readPendingPayload(
    options: CheckPendingImportOptions,
    hadHandoffQuery: boolean,
  ):
    | { status: "ok"; payload: string }
    | { status: "stop"; result: PendingImportResult } {
    try {
      const payload = this.storage.getItem(PENDING_IMPORT_KEY);
      return payload
        ? { status: "ok", payload }
        : { status: "stop", result: { status: "none" } };
    } catch (err) {
      const { failureKind, message } = importFailure(err);
      const isColdVisitBlockedStorage =
        !hadHandoffQuery &&
        !options.isRetry &&
        !options.targetVaultId &&
        this.storage === strictLocalStorage &&
        failureKind === "storage_blocked";
      if (isColdVisitBlockedStorage) {
        // Do not surface a false pending-draft alert on normal visits to `/`
        // in browsers that block site storage globally.
        return { status: "stop", result: { status: "none" } };
      }
      return {
        status: "stop",
        result: toFailedResult(failureKind, message),
      };
    }
  }

  /** Removes UTM query parameters from the address bar if present. */
  cleanAddressBar(): void {
    if (this.win.history && this.win.location?.search?.includes("utm_source")) {
      const cleanUrl = this.win.location.pathname + this.win.location.hash;
      this.win.history.replaceState({}, this.doc?.title || "", cleanUrl);
    }
  }
}
