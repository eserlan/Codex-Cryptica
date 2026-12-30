import type {
  RelayIngestDependencies,
  TransferSessionStore,
} from "./image-transfer-types";
import {
  failedIngestReply,
  CONSENT_REQUIRED_MESSAGE,
} from "./image-transfer-replies";
// Slightly below the relay's PULL_HOLD_MS (15s) so local timeout wins cleanly.
const DIRECT_TRANSFER_INGEST_TIMEOUT_MS = 14_500;

export function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<{ aborted: false; value: T } | { aborted: true }> {
  if (signal.aborted) {
    promise.catch(() => undefined);
    return Promise.resolve({ aborted: true });
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      promise.catch(() => undefined);
      resolve({ aborted: true });
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve({ aborted: false, value });
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function formatAbortIngestReply(
  reason: "consent_required" | "timeout" | "cancelled" | null,
  transferId?: string,
): string {
  if (reason === "consent_required") {
    return failedIngestReply(
      "unavailable",
      "consent_required",
      CONSENT_REQUIRED_MESSAGE,
      transferId,
    );
  }
  if (reason === "timeout") {
    return failedIngestReply(
      "unavailable",
      "fetch_timeout",
      "Timed out while downloading or validating the image from the relay.",
      transferId,
    );
  }
  return failedIngestReply(
    "unavailable",
    "unavailable",
    "Nothing was changed. The direct image transfer was cancelled.",
    transferId,
  );
}

export function createIngestGuard(
  current: () => boolean,
  deps: RelayIngestDependencies,
  store: TransferSessionStore,
  now: () => number,
  isShareCurrent: () => boolean,
) {
  const controller = new AbortController();
  let adoptedTransferId: string | undefined;
  let abortReason: "consent_required" | "timeout" | "cancelled" | null = null;

  const cancelAdopted = () => {
    if (adoptedTransferId) {
      store.cancel(adoptedTransferId, now());
    }
  };
  const abortWith = (reason: "consent_required" | "timeout" | "cancelled") => {
    if (abortReason !== null) return;
    abortReason = reason;
    controller.abort(reason);
    cancelAdopted();
  };
  const checkAllowed = (): boolean => {
    if (controller.signal.aborted) return false;
    if (deps.isConsentAllowed && !deps.isConsentAllowed()) {
      abortWith("consent_required");
      return false;
    }
    if (!current() || !isShareCurrent()) {
      abortWith("cancelled");
      return false;
    }
    return true;
  };
  const onExternalAbort = () => {
    const reason = deps.signal?.reason;
    abortWith(
      reason === "consent_revoked"
        ? "consent_required"
        : reason === "timeout"
          ? "timeout"
          : "cancelled",
    );
  };
  if (deps.signal?.aborted) onExternalAbort();
  else deps.signal?.addEventListener("abort", onExternalAbort, { once: true });

  const deadline = setTimeout(
    () => abortWith("timeout"),
    deps.timeoutMs ?? DIRECT_TRANSFER_INGEST_TIMEOUT_MS,
  );
  return {
    signal: controller.signal,
    checkAllowed,
    cancelAdopted,
    setAdopted: (id: string) => {
      adoptedTransferId = id;
    },
    abortReply: () => formatAbortIngestReply(abortReason, adoptedTransferId),
    dispose: () => {
      clearTimeout(deadline);
      deps.signal?.removeEventListener("abort", onExternalAbort);
    },
  };
}
