import type { StorageLike } from "#lib/utils/runtime-deps.js";

export const PENDING_IMPORT_KEY = "__codex_pending_import";
const PENDING_IMPORT_CLAIM_KEY = "__codex_pending_import_claim";
const PENDING_IMPORT_CHANNEL_NAME = "codex-pending-import";
const DEFAULT_IMPORT_CLAIM_TTL_MS = 30_000;

export interface ImportClaim {
  fingerprint: string;
  tabId: string;
  acquiredAt: number;
  expiresAt: number;
}

export interface PendingImportClaimOptions {
  clock?: () => number;
  tabId?: string;
  claimTtlMs?: number;
  channelFactory?: (name: string) => BroadcastChannel | null;
}

function generateTabId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`;
}

function hasRequiredClaimFields(value: unknown): value is {
  fingerprint: string;
  tabId: string;
  expiresAt: number;
  acquiredAt?: unknown;
} {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.fingerprint === "string" &&
    typeof candidate.tabId === "string" &&
    typeof candidate.expiresAt === "number"
  );
}

function parseClaim(raw: string | null): ImportClaim | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!hasRequiredClaimFields(parsed)) return null;
    return {
      fingerprint: parsed.fingerprint,
      tabId: parsed.tabId,
      acquiredAt: typeof parsed.acquiredAt === "number" ? parsed.acquiredAt : 0,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

/**
 * Listens for another browser tab consuming or clearing `__codex_pending_import`
 * so stale notices or vault pickers dismiss automatically.
 */
export function subscribeCrossTabPendingImportClear(
  onCleared: () => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const handleStorageChange = (event: StorageEvent) => {
    if (
      (event.key === PENDING_IMPORT_KEY && event.newValue === null) ||
      event.key === null
    ) {
      onCleared();
    }
  };
  window.addEventListener("storage", handleStorageChange);

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(PENDING_IMPORT_CHANNEL_NAME);
      channel.addEventListener("message", (event) => {
        const type = (event.data as { type?: string } | null)?.type;
        if (type === "imported" || type === "discarded") {
          onCleared();
        }
      });
    } catch {
      channel = null;
    }
  }

  return () => {
    window.removeEventListener("storage", handleStorageChange);
    channel?.close();
  };
}

/**
 * Coordinates single-tab ownership of `__codex_pending_import` across concurrent
 * browser tabs using a bounded-TTL claim record in storage plus best-effort
 * BroadcastChannel notifications.
 */
export class PendingImportClaimCoordinator {
  readonly tabId: string;
  readonly claimTtlMs: number;
  private readonly now: () => number;
  private readonly channelFactory: (name: string) => BroadcastChannel | null;

  constructor(
    private readonly getStorage: () => StorageLike,
    options: PendingImportClaimOptions = {},
  ) {
    this.now = options.clock ?? (() => Date.now());
    this.tabId = options.tabId ?? generateTabId();
    this.claimTtlMs = options.claimTtlMs ?? DEFAULT_IMPORT_CLAIM_TTL_MS;
    this.channelFactory =
      options.channelFactory ??
      ((name) =>
        typeof BroadcastChannel === "undefined"
          ? null
          : new BroadcastChannel(name));
  }

  private isClaimHeldByOther(
    claim: ImportClaim | null,
    fingerprint: string,
  ): boolean {
    return Boolean(
      claim &&
      claim.fingerprint === fingerprint &&
      claim.tabId !== this.tabId &&
      claim.expiresAt > this.now(),
    );
  }

  private writeClaim(fingerprint: string): boolean {
    const now = this.now();
    const nextClaim: ImportClaim = {
      fingerprint,
      tabId: this.tabId,
      acquiredAt: now,
      expiresAt: now + this.claimTtlMs,
    };
    this.getStorage().setItem(
      PENDING_IMPORT_CLAIM_KEY,
      JSON.stringify(nextClaim),
    );
    return !this.isClaimHeldByOther(this.read(), fingerprint);
  }

  read(): ImportClaim | null {
    return parseClaim(this.getStorage().getItem(PENDING_IMPORT_CLAIM_KEY));
  }

  tryAcquire(fingerprint: string): boolean {
    if (this.isClaimHeldByOther(this.read(), fingerprint)) {
      return false;
    }
    return this.writeClaim(fingerprint);
  }

  isOwned(fingerprint: string): boolean {
    try {
      return !this.isClaimHeldByOther(this.read(), fingerprint);
    } catch {
      return true;
    }
  }

  renew(fingerprint: string): boolean {
    if (!this.isOwned(fingerprint)) return false;
    return this.writeClaim(fingerprint);
  }

  release(fingerprint: string): void {
    try {
      const existing = this.read();
      if (
        existing &&
        existing.fingerprint === fingerprint &&
        existing.tabId === this.tabId
      ) {
        this.getStorage().removeItem(PENDING_IMPORT_CLAIM_KEY);
      }
    } catch {
      // Best-effort lock release; stale TTL guarantees eventual recovery.
    }
  }

  clear(): void {
    this.getStorage().removeItem(PENDING_IMPORT_CLAIM_KEY);
  }

  broadcastOutcome(message: {
    type: "imported" | "discarded";
    fingerprint?: string;
  }): void {
    let channel: BroadcastChannel | null = null;
    try {
      channel = this.channelFactory(PENDING_IMPORT_CHANNEL_NAME);
      channel?.postMessage(message);
    } catch {
      // BroadcastChannel is best-effort only; storage events remain primary.
    } finally {
      try {
        channel?.close();
      } catch {
        // ignore close failures
      }
    }
  }
}
