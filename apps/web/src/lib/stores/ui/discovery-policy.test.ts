import { describe, it, expect, vi } from "vitest";

// Stub $state before importing the store
(global as any).$state = (v: any) => v;

import {
  CHAT_BRIDGE_RELAY_URL,
  CHAT_BRIDGE_SHARE_KEY,
} from "#lib/config/chat-bridge.js";
import {
  DiscoveryPolicyStore,
  revokeActiveChatBridgeShare,
  syncAiDisabledToIndexedDb,
} from "./discovery-policy.svelte";
import { UIPersistence } from "./persistence";

describe("DiscoveryPolicyStore", () => {
  it("initializes with default values", () => {
    const mockStorage = {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    const persistence = new UIPersistence({ storage: mockStorage });
    const store = new DiscoveryPolicyStore(persistence);

    expect(store.aiDisabled).toBe(false);
    expect(store.autoArchive).toBe(false);
    expect(store.entityDiscoveryMode).toBe("suggest");
    expect(store.connectionDiscoveryMode).toBe("suggest");
  });

  it("handles aiDisabled migration from lite_mode", () => {
    const mockStorage = {
      getItem: vi.fn((key) => {
        if (key === "codex_lite_mode") return "true";
        return null;
      }),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    const persistence = new UIPersistence({ storage: mockStorage });
    const store = new DiscoveryPolicyStore(persistence);

    expect(store.aiDisabled).toBe(true);
    expect(mockStorage.setItem).toHaveBeenCalledWith(
      "codex_ai_disabled",
      "true",
    );
    expect(mockStorage.removeItem).toHaveBeenCalledWith("codex_lite_mode");
  });

  it("initializes oracle settings from persistence", () => {
    const mockStorage = {
      getItem: vi.fn((key) => {
        if (key === "codex_entity_discovery_mode") return "auto-create";
        if (key === "codex_connection_discovery_mode") return "off";
        return null;
      }),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    const persistence = new UIPersistence({ storage: mockStorage });
    const store = new DiscoveryPolicyStore(persistence);

    expect(store.entityDiscoveryMode).toBe("suggest");
    expect(store.autoArchive).toBe(false);
    expect(store.connectionDiscoveryMode).toBe("off");
  });

  it("falls back to auto_archive key if entity_discovery_mode is missing", () => {
    const mockStorage = {
      getItem: vi.fn((key) => {
        if (key === "codex_auto_archive") return "true";
        return null;
      }),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    const persistence = new UIPersistence({ storage: mockStorage });
    const store = new DiscoveryPolicyStore(persistence);

    expect(store.autoArchive).toBe(false);
    expect(store.entityDiscoveryMode).toBe("suggest");
    expect(mockStorage.setItem).toHaveBeenCalledWith(
      "codex_entity_discovery_mode",
      "suggest",
    );
    expect(mockStorage.setItem).toHaveBeenCalledWith(
      "codex_auto_archive",
      "false",
    );
  });

  it("updates settings and persists", () => {
    const mockStorage = {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    const persistence = new UIPersistence({ storage: mockStorage });
    const store = new DiscoveryPolicyStore(persistence);

    store.toggleAiDisabled(true);
    expect(store.aiDisabled).toBe(true);
    expect(mockStorage.setItem).toHaveBeenCalledWith(
      "codex_ai_disabled",
      "true",
    );

    store.setEntityDiscoveryMode("off");
    expect(store.entityDiscoveryMode).toBe("off");
    expect(store.autoArchive).toBe(false);
    expect(mockStorage.setItem).toHaveBeenCalledWith(
      "codex_entity_discovery_mode",
      "off",
    );
  });

  it("normalizes legacy auto-apply connection mode to suggest", () => {
    const mockStorage = {
      getItem: vi.fn((key) => {
        if (key === "codex_connection_discovery_mode") return "auto-apply";
        return null;
      }),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    const persistence = new UIPersistence({ storage: mockStorage });
    const store = new DiscoveryPolicyStore(persistence);

    expect(store.connectionDiscoveryMode).toBe("suggest");
    expect(mockStorage.setItem).toHaveBeenCalledWith(
      "codex_connection_discovery_mode",
      "suggest",
    );
  });

  it("syncs aiDisabled changes and migrated values to the injected persistence hook", async () => {
    const sync = vi.fn(async () => {});
    const emptyStorage = {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    const store = new DiscoveryPolicyStore(
      new UIPersistence({ storage: emptyStorage }),
      sync,
    );
    expect(sync).not.toHaveBeenCalled();

    await store.toggleAiDisabled(true);
    await store.toggleAiDisabled(false);
    expect(sync.mock.calls).toEqual([[true], [false]]);

    const migratedSync = vi.fn(async () => {});
    const liteStorage = {
      getItem: vi.fn((key) => (key === "codex_lite_mode" ? "true" : null)),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    new DiscoveryPolicyStore(
      new UIPersistence({ storage: liteStorage }),
      migratedSync,
    );
    expect(migratedSync).toHaveBeenCalledWith(true);
  });

  it("surfaces IndexedDB sync failures without letting stale completions clear newer status", async () => {
    const emptyStorage = {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    let resolveFirst!: (ok: boolean) => void;
    const sync = vi
      .fn<(enabled: boolean) => Promise<boolean>>()
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const store = new DiscoveryPolicyStore(
      new UIPersistence({ storage: emptyStorage }),
      sync,
    );

    const first = store.toggleAiDisabled(true);
    expect(await store.toggleAiDisabled(false)).toBe(true);
    expect(store.aiDisabledSyncError).toBeNull();

    resolveFirst(false);
    expect(await first).toBe(false);
    expect(store.aiDisabledSyncError).toBeNull();

    expect(await store.toggleAiDisabled(true)).toBe(false);
    expect(store.aiDisabledSyncError).toMatch(/background chat sharing/i);
  });

  it("reports true only when IndexedDB commits or does not exist yet, and false on errors", async () => {
    const original = globalThis.indexedDB;
    const emptyTx = (mode: "complete" | "error" | "abort") => {
      const tx: Record<string, any> = {
        objectStore: () => ({
          put: vi.fn(),
          delete: vi.fn(),
          get: () => ({ onsuccess: null }),
        }),
        oncomplete: null,
        onerror: null,
        onabort: null,
      };
      queueMicrotask(() => tx[`on${mode}`]?.());
      return tx;
    };
    const stubOpen = (behavior: (req: Record<string, any>) => void) => {
      (globalThis as any).indexedDB = {
        open: () => {
          const req: Record<string, any> = {
            onupgradeneeded: null,
            onerror: null,
            onblocked: null,
            onsuccess: null,
          };
          queueMicrotask(() => behavior(req));
          return req;
        },
      };
    };

    try {
      stubOpen((req) => {
        req.transaction = { abort: () => req.onerror?.() };
        req.onupgradeneeded?.();
      });
      expect(await syncAiDisabledToIndexedDb(true)).toBe(true);

      stubOpen((req) => req.onerror?.());
      expect(await syncAiDisabledToIndexedDb(true)).toBe(false);

      stubOpen((req) => req.onblocked?.());
      expect(await syncAiDisabledToIndexedDb(true)).toBe(false);

      stubOpen((req) => {
        req.result = {
          objectStoreNames: { contains: () => true },
          transaction: () => emptyTx("abort"),
          close: vi.fn(),
        };
        req.onsuccess?.();
      });
      expect(await syncAiDisabledToIndexedDb(true)).toBe(false);

      stubOpen((req) => {
        req.result = {
          objectStoreNames: { contains: () => true },
          transaction: () => emptyTx("error"),
          close: vi.fn(),
        };
        req.onsuccess?.();
      });
      expect(await syncAiDisabledToIndexedDb(true)).toBe(false);

      stubOpen((req) => {
        req.result = {
          objectStoreNames: { contains: () => true },
          transaction: () => emptyTx("complete"),
          close: vi.fn(),
        };
        req.onsuccess?.();
      });
      expect(await syncAiDisabledToIndexedDb(true)).toBe(true);
    } finally {
      (globalThis as any).indexedDB = original;
    }
  });

  it("revokes the active share via POST /revoke when enabling aiDisabled fails to sync", async () => {
    const storageMap = new Map<string, string>();
    const persistence = new UIPersistence({
      storage: {
        getItem: (k) => storageMap.get(k) ?? null,
        setItem: (k, v) => void storageMap.set(k, v),
        removeItem: (k) => void storageMap.delete(k),
      },
    });
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    const tabStorage = {
      getItem: vi.fn((key: string) =>
        key === CHAT_BRIDGE_SHARE_KEY
          ? JSON.stringify({ key: "share-key-123", grant: { vaultId: "v1" } })
          : null,
      ),
    };
    const sync = vi.fn<() => Promise<boolean>>();
    const store = new DiscoveryPolicyStore(persistence, sync, () =>
      revokeActiveChatBridgeShare({ storage: tabStorage, fetch: fetchMock }),
    );

    // Succeeding sync(true) must NOT revoke.
    sync.mockResolvedValueOnce(true);
    expect(await store.toggleAiDisabled(true)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    // Failing sync(false) must NOT revoke.
    sync.mockResolvedValueOnce(false);
    expect(await store.toggleAiDisabled(false)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    // Failing sync(true) triggers POST /revoke with the active share key.
    sync.mockResolvedValueOnce(false);
    expect(await store.toggleAiDisabled(true)).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(`${CHAT_BRIDGE_RELAY_URL}/revoke`);
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("omit");
    expect(init.keepalive).toBe(true);
    expect((init.body as URLSearchParams).get("key")).toBe("share-key-123");

    // Throwing sync(true) also triggers revoke.
    sync.mockRejectedValueOnce(new Error("idb exploded"));
    expect(await store.toggleAiDisabled(true)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("handles missing sessionStorage, invalid JSON, missing key, and network errors safely in revokeActiveChatBridgeShare", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError("network down");
    });

    // Missing storage -> no-op
    await expect(
      revokeActiveChatBridgeShare({ storage: null, fetch: fetchMock }),
    ).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    // Missing share entry -> no-op
    await expect(
      revokeActiveChatBridgeShare({
        storage: { getItem: () => null },
        fetch: fetchMock,
      }),
    ).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    // Invalid JSON -> no-op
    await expect(
      revokeActiveChatBridgeShare({
        storage: { getItem: () => "{broken-json" },
        fetch: fetchMock,
      }),
    ).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    // Missing or empty key -> no-op
    await expect(
      revokeActiveChatBridgeShare({
        storage: { getItem: () => JSON.stringify({ key: "" }) },
        fetch: fetchMock,
      }),
    ).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    // Network error -> swallowed safely
    await expect(
      revokeActiveChatBridgeShare({
        storage: { getItem: () => JSON.stringify({ key: "k-net-fail" }) },
        fetch: fetchMock,
      }),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
