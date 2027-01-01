import type { StorageLike } from "#lib/utils/runtime-deps.js";
import {
  importFailure,
  toFailedResult,
  type ImportHandoff,
} from "./import-handoff.js";
import type { ExecuteClaimedPendingAdventureResult } from "./import-types.js";
import {
  clearPendingAdventureChoices,
  parsePendingAdventureEnvelope,
} from "./pending-adventure-handoff.js";
import {
  PENDING_IMPORT_KEY,
  type PendingImportClaimCoordinator,
} from "./pending-import-claim.js";

export const CANCELLED_PENDING_ADVENTURE_MESSAGE =
  "Import was cancelled because the staged adventure was discarded or replaced in another tab.";

export type RollbackPendingAdventureFn<T> = (value: T) => Promise<void>;

export type RunClaimedPendingAdventureFn<T> = (
  assertOwned: () => boolean,
  signal: AbortSignal,
  registerRollback: (rollback: RollbackPendingAdventureFn<T>) => void,
) => Promise<T>;

export interface ExecuteClaimedPendingAdventureDeps {
  storage: StorageLike;
  claims: PendingImportClaimCoordinator;
  handoff: ImportHandoff;
  stagedRawPayloads: Map<string, string>;
  now: () => number;
  isFirstRunVault: () => boolean;
  resolveVaultName: () => string;
}

function isAbortLikeError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

function isIncompleteRollbackError(err: unknown): boolean {
  return (
    err instanceof Error &&
    err.name === "IncompleteMaterialisationRollbackError"
  );
}

function cancelMessage(err: unknown): string {
  return err instanceof Error && err.message
    ? err.message
    : CANCELLED_PENDING_ADVENTURE_MESSAGE;
}

function readEnvelopePackageId(raw: string): string | undefined {
  const parsed = parsePendingAdventureEnvelope(raw);
  if (parsed.status === "ok") return parsed.envelope.packageId;
  return parsed.status === "invalid" ? parsed.packageId : undefined;
}

function clearReplacedChoicesIfStale(
  storage: StorageLike,
  packageId: string,
): void {
  const trimmed = packageId.trim();
  if (!trimmed) return;
  try {
    const raw = storage.getItem(PENDING_IMPORT_KEY);
    if (!raw || readEnvelopePackageId(raw) !== trimmed) {
      clearPendingAdventureChoices(trimmed, storage);
    }
  } catch {
    // Best-effort cleanup of stale choices.
  }
}

function readInitialStagedPayload<T>(
  deps: ExecuteClaimedPendingAdventureDeps,
  fingerprint: string,
  packageId: string,
):
  | { ok: true; expectedRawPayload: string }
  | { ok: false; result: ExecuteClaimedPendingAdventureResult<T> } {
  try {
    const stagedRaw = deps.stagedRawPayloads.get(fingerprint);
    const currentRaw = deps.storage.getItem(PENDING_IMPORT_KEY);
    if (
      currentRaw === null ||
      (stagedRaw !== undefined && currentRaw !== stagedRaw)
    ) {
      deps.stagedRawPayloads.delete(fingerprint);
      clearReplacedChoicesIfStale(deps.storage, packageId);
      return {
        ok: false,
        result: {
          status: "cancelled",
          message: CANCELLED_PENDING_ADVENTURE_MESSAGE,
        },
      };
    }
    return { ok: true, expectedRawPayload: stagedRaw ?? currentRaw };
  } catch (err) {
    const { failureKind, message } = importFailure(err, "Import failed");
    return {
      ok: false,
      result: toFailedResult(
        failureKind,
        message,
      ) as ExecuteClaimedPendingAdventureResult<T>,
    };
  }
}

function createLiveOwnershipGuard(
  deps: ExecuteClaimedPendingAdventureDeps,
  fingerprint: string,
  expectedRawPayload: string,
) {
  const abortController = new AbortController();
  const isLiveOwnedAndMatching = (): boolean => {
    if (!deps.claims.isActivelyOwned(fingerprint)) return false;
    try {
      return deps.storage.getItem(PENDING_IMPORT_KEY) === expectedRawPayload;
    } catch {
      return false;
    }
  };

  const abortIfLost = () => {
    if (!abortController.signal.aborted && !isLiveOwnedAndMatching()) {
      abortController.abort(
        new DOMException(CANCELLED_PENDING_ADVENTURE_MESSAGE, "AbortError"),
      );
    }
  };

  let lastRenewedAt = deps.now();
  const renewIntervalMs = Math.max(
    1_000,
    Math.floor(deps.claims.claimTtlMs / 3),
  );
  const assertOwned = (): boolean => {
    if (abortController.signal.aborted) return false;
    const now = deps.now();
    const shouldRenew = now - lastRenewedAt >= renewIntervalMs;
    const ok = shouldRenew
      ? deps.claims.renew(fingerprint) && isLiveOwnedAndMatching()
      : isLiveOwnedAndMatching();
    if (ok && shouldRenew) lastRenewedAt = now;
    if (!ok && !abortController.signal.aborted) {
      abortController.abort(
        new DOMException(CANCELLED_PENDING_ADVENTURE_MESSAGE, "AbortError"),
      );
    }
    return ok;
  };

  return { abortController, isLiveOwnedAndMatching, abortIfLost, assertOwned };
}

async function finalizeClaimedExecution<T>(params: {
  deps: ExecuteClaimedPendingAdventureDeps;
  fingerprint: string;
  packageId: string;
  expectedRawPayload: string;
  value: T;
  isFirstRunVault: boolean;
  aborted: boolean;
  isLiveOwnedAndMatching: () => boolean;
  rollback: RollbackPendingAdventureFn<T> | null;
}): Promise<ExecuteClaimedPendingAdventureResult<T>> {
  const { deps, fingerprint, packageId, expectedRawPayload, value } = params;
  if (params.aborted || !params.isLiveOwnedAndMatching()) {
    if (params.rollback) await params.rollback(value);
    clearReplacedChoicesIfStale(deps.storage, packageId);
    return {
      status: "cancelled",
      message: CANCELLED_PENDING_ADVENTURE_MESSAGE,
    };
  }

  const consumeResult = deps.handoff.consumePendingImport({
    broadcast: "imported",
    fingerprint,
    choicesPackageId: packageId,
    expectedRawPayload,
  });
  if (!consumeResult.ok) {
    if (consumeResult.stale) {
      if (params.rollback) await params.rollback(value);
      return { status: "cancelled", message: consumeResult.message };
    }
    return toFailedResult(
      consumeResult.failureKind,
      consumeResult.message,
    ) as ExecuteClaimedPendingAdventureResult<T>;
  }

  deps.stagedRawPayloads.delete(fingerprint);
  return {
    status: "ok",
    value,
    vaultName: deps.resolveVaultName(),
    isFirstRunVault: params.isFirstRunVault,
  };
}

function handleExecutionError<T>(params: {
  err: unknown;
  storage: StorageLike;
  packageId: string;
  aborted: boolean;
  isLiveOwnedAndMatching: () => boolean;
}): ExecuteClaimedPendingAdventureResult<T> {
  const { err } = params;
  if (isIncompleteRollbackError(err)) {
    return toFailedResult(
      "unknown",
      err instanceof Error ? err.message : "Rollback failed",
    ) as ExecuteClaimedPendingAdventureResult<T>;
  }
  if (
    params.aborted ||
    isAbortLikeError(err) ||
    !params.isLiveOwnedAndMatching()
  ) {
    clearReplacedChoicesIfStale(params.storage, params.packageId);
    return { status: "cancelled", message: cancelMessage(err) };
  }
  console.error("Failed to materialise pending adventure:", err);
  const { failureKind, message } = importFailure(err, "Import failed");
  return toFailedResult(
    failureKind,
    message,
  ) as ExecuteClaimedPendingAdventureResult<T>;
}

/**
 * Executes an explicit adventure materialisation under a live single-tab claim
 * and payload-match guard, aborting and rolling back on cross-tab discard or
 * payload replacement.
 */
export async function executeClaimedPendingAdventureTask<T>(
  deps: ExecuteClaimedPendingAdventureDeps,
  fingerprint: string,
  packageId: string,
  runMaterialisation: RunClaimedPendingAdventureFn<T>,
): Promise<ExecuteClaimedPendingAdventureResult<T>> {
  if (!deps.storage) {
    return { status: "failed", message: "Browser storage is unavailable." };
  }
  const initial = readInitialStagedPayload<T>(deps, fingerprint, packageId);
  if (!initial.ok) return initial.result;

  const { expectedRawPayload } = initial;
  const guard = createLiveOwnershipGuard(deps, fingerprint, expectedRawPayload);
  let claimed = false;
  let unsubscribeInvalidation: (() => void) | null = null;

  try {
    claimed = deps.claims.tryAcquire(fingerprint);
    if (!claimed) return { status: "claimed" };

    unsubscribeInvalidation = deps.claims.subscribeInvalidation(
      guard.abortIfLost,
    );
    guard.abortIfLost();
    if (guard.abortController.signal.aborted) {
      clearReplacedChoicesIfStale(deps.storage, packageId);
      return {
        status: "cancelled",
        message: CANCELLED_PENDING_ADVENTURE_MESSAGE,
      };
    }

    const isFirstRunVault = deps.isFirstRunVault();
    const rollbackBox: { fn: RollbackPendingAdventureFn<T> | null } = {
      fn: null,
    };
    const value = await runMaterialisation(
      guard.assertOwned,
      guard.abortController.signal,
      (rollback) => {
        rollbackBox.fn = rollback;
      },
    );

    return await finalizeClaimedExecution({
      deps,
      fingerprint,
      packageId,
      expectedRawPayload,
      value,
      isFirstRunVault,
      aborted: guard.abortController.signal.aborted,
      isLiveOwnedAndMatching: guard.isLiveOwnedAndMatching,
      rollback: rollbackBox.fn,
    });
  } catch (err) {
    return handleExecutionError({
      err,
      storage: deps.storage,
      packageId,
      aborted: guard.abortController.signal.aborted,
      isLiveOwnedAndMatching: guard.isLiveOwnedAndMatching,
    });
  } finally {
    unsubscribeInvalidation?.();
    if (claimed) deps.claims.release(fingerprint);
  }
}
