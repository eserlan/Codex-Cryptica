/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import {
  PENDING_IMPORT_KEY,
  PendingImportClaimCoordinator,
  subscribeCrossTabPendingImportClear,
  subscribeCrossTabPendingImportInvalidation,
} from "./pending-import-claim";

const CLAIM_KEY = "__codex_pending_import_claim";
const CHANNEL_NAME = "codex-pending-import";

function makeMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe("PendingImportClaimCoordinator", () => {
  it("prevents a second tab from acquiring a live claim and recovers after stale TTL", () => {
    let now = 10_000;
    const storage = makeMemoryStorage();
    const tabA = new PendingImportClaimCoordinator(() => storage, {
      clock: () => now,
      tabId: "tab-a",
      claimTtlMs: 30_000,
    });
    const tabB = new PendingImportClaimCoordinator(() => storage, {
      clock: () => now,
      tabId: "tab-b",
      claimTtlMs: 30_000,
    });

    expect(tabA.tryAcquire("fp-1")).toBe(true);
    expect(tabB.tryAcquire("fp-1")).toBe(false);
    expect(tabB.isOwned("fp-1")).toBe(false);

    // Before TTL expires, tabB cannot steal.
    now += 29_999;
    expect(tabB.tryAcquire("fp-1")).toBe(false);

    // Once TTL expires (stale claim from crashed tabA), tabB takes over.
    now += 1;
    expect(tabB.tryAcquire("fp-1")).toBe(true);
    expect(tabA.isOwned("fp-1")).toBe(false);
    expect(tabB.isOwned("fp-1")).toBe(true);

    // Releasing by former owner tabA must NOT clear tabB's claim.
    tabA.release("fp-1");
    expect(storage.getItem(CLAIM_KEY)).not.toBeNull();

    // Releasing by current owner tabB clears the claim cleanly.
    tabB.release("fp-1");
    expect(storage.getItem(CLAIM_KEY)).toBeNull();
  });

  it("renews claim expiration and broadcasts outcome safely", () => {
    let now = 1_000;
    const storage = makeMemoryStorage();
    const postMessage = vi.fn();
    const close = vi.fn();
    const coordinator = new PendingImportClaimCoordinator(() => storage, {
      clock: () => now,
      tabId: "tab-a",
      claimTtlMs: 5_000,
      channelFactory: () => ({ postMessage, close }) as any,
    });

    expect(coordinator.tryAcquire("fp-2")).toBe(true);
    now += 4_000;
    expect(coordinator.renew("fp-2")).toBe(true);
    expect(coordinator.read()?.expiresAt).toBe(10_000);

    coordinator.broadcastOutcome({ type: "imported", fingerprint: "fp-2" });
    expect(postMessage).toHaveBeenCalledWith({
      type: "imported",
      fingerprint: "fp-2",
    });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("uses an injected ID generator for its tab identity", () => {
    const storage = makeMemoryStorage();
    const uuid = vi.fn(() => "tab-generated");
    const coordinator = new PendingImportClaimCoordinator(() => storage, {
      clock: () => 1_500,
      idGenerator: { uuid },
    });

    expect(coordinator.tryAcquire("fp-generated")).toBe(true);
    expect(uuid).toHaveBeenCalledTimes(1);
    expect(coordinator.tabId).toBe("tab-generated");
    expect(coordinator.read()).toEqual({
      fingerprint: "fp-generated",
      tabId: "tab-generated",
      acquiredAt: 1_500,
      expiresAt: 31_500,
    });
  });
});

describe("subscribeCrossTabPendingImportClear", () => {
  it("notifies when pending import key is removed or storage is cleared, ignoring writes and unrelated keys", () => {
    const onCleared = vi.fn();
    const stop = subscribeCrossTabPendingImportClear(onCleared);

    // Writing a new draft must NOT clear active UI.
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: PENDING_IMPORT_KEY,
        newValue: '{"title":"Npc"}',
      }),
    );
    // Unrelated key removals must be ignored.
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "other-key",
        newValue: null,
      }),
    );
    expect(onCleared).not.toHaveBeenCalled();

    // Consuming/removing __codex_pending_import notifies.
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: PENDING_IMPORT_KEY,
        newValue: null,
      }),
    );
    expect(onCleared).toHaveBeenCalledTimes(1);

    // Clearing all storage (key === null) also notifies.
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
    expect(onCleared).toHaveBeenCalledTimes(2);

    // Cleanup unsubscribes listener.
    stop();
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: PENDING_IMPORT_KEY,
        newValue: null,
      }),
    );
    expect(onCleared).toHaveBeenCalledTimes(2);
  });

  it("notifies on BroadcastChannel imported/discarded messages and closes on cleanup", () => {
    const listeners = new Set<(event: MessageEvent) => void>();
    const close = vi.fn();
    let constructedChannelName = "";
    class FakeBroadcastChannel {
      constructor(name: string) {
        constructedChannelName = name;
      }
      addEventListener(type: string, cb: (event: MessageEvent) => void) {
        if (type === "message") listeners.add(cb);
      }
      close() {
        close();
        listeners.clear();
      }
    }
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

    try {
      const onCleared = vi.fn();
      const stop = subscribeCrossTabPendingImportClear(onCleared);
      expect(constructedChannelName).toBe(CHANNEL_NAME);

      const dispatch = (data: unknown) => {
        for (const cb of listeners) {
          cb({ data } as MessageEvent);
        }
      };

      dispatch({ type: "other" });
      expect(onCleared).not.toHaveBeenCalled();

      dispatch({ type: "imported" });
      expect(onCleared).toHaveBeenCalledTimes(1);

      dispatch({ type: "discarded" });
      expect(onCleared).toHaveBeenCalledTimes(2);

      stop();
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("strict live ownership and invalidation", () => {
  it("isActivelyOwned rejects absent, expired, wrong-fingerprint, and other-tab claims and renew refuses to resurrect cleared claims", () => {
    let now = 1_000;
    const storage = makeMemoryStorage();
    const tabA = new PendingImportClaimCoordinator(() => storage, {
      clock: () => now,
      tabId: "tab-a",
      claimTtlMs: 5_000,
    });
    const tabB = new PendingImportClaimCoordinator(() => storage, {
      clock: () => now,
      tabId: "tab-b",
      claimTtlMs: 5_000,
    });

    // Absent claim is NOT actively owned
    expect(tabA.isActivelyOwned("fp-1")).toBe(false);
    expect(tabA.renew("fp-1")).toBe(false);

    // Acquired claim is actively owned only by tabA for fp-1
    expect(tabA.tryAcquire("fp-1")).toBe(true);
    expect(tabA.isActivelyOwned("fp-1")).toBe(true);
    expect(tabA.isActivelyOwned("fp-other")).toBe(false);
    expect(tabB.isActivelyOwned("fp-1")).toBe(false);

    // Clearing claim (as on discard) revokes active ownership and prevents renew resurrection
    tabB.clear();
    expect(tabA.isActivelyOwned("fp-1")).toBe(false);
    expect(tabA.renew("fp-1")).toBe(false);
    expect(storage.getItem(CLAIM_KEY)).toBeNull();

    // Expired claim is NOT actively owned and cannot be renewed
    expect(tabA.tryAcquire("fp-1")).toBe(true);
    now += 5_000;
    expect(tabA.isActivelyOwned("fp-1")).toBe(false);
    expect(tabA.renew("fp-1")).toBe(false);
  });

  it("subscribeCrossTabPendingImportInvalidation fires on payload removal, payload replacement, claim change, and BroadcastChannel outcomes", () => {
    const listeners = new Set<(event: MessageEvent) => void>();
    const close = vi.fn();
    class FakeBroadcastChannel {
      addEventListener(type: string, cb: (event: MessageEvent) => void) {
        if (type === "message") listeners.add(cb);
      }
      close() {
        close();
        listeners.clear();
      }
    }

    const onInvalidated = vi.fn();
    const stop = subscribeCrossTabPendingImportInvalidation(
      onInvalidated,
      () => new FakeBroadcastChannel() as unknown as BroadcastChannel,
    );

    window.dispatchEvent(
      new StorageEvent("storage", { key: "unrelated", newValue: "x" }),
    );
    expect(onInvalidated).not.toHaveBeenCalled();

    window.dispatchEvent(
      new StorageEvent("storage", {
        key: PENDING_IMPORT_KEY,
        newValue: '{"replaced":true}',
      }),
    );
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: CLAIM_KEY,
        newValue: null,
      }),
    );
    window.dispatchEvent(
      new StorageEvent("storage", { key: PENDING_IMPORT_KEY, newValue: null }),
    );
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
    for (const cb of listeners) {
      cb({ data: { type: "discarded" } } as MessageEvent);
    }
    expect(onInvalidated).toHaveBeenCalledTimes(5);

    stop();
    expect(close).toHaveBeenCalledTimes(1);
    window.dispatchEvent(
      new StorageEvent("storage", { key: PENDING_IMPORT_KEY, newValue: null }),
    );
    expect(onInvalidated).toHaveBeenCalledTimes(5);
  });
});
