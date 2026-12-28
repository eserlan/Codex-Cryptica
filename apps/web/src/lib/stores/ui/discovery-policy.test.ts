import { describe, it, expect, vi } from "vitest";

// Stub $state before importing the store
(global as any).$state = (v: any) => v;

import {
  DiscoveryPolicyStore,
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
    expect(store.aiDisabledSyncError).toMatch(/background ChatGPT sharing/i);
  });

  it("reports true only when IndexedDB commits or does not exist yet, and false on errors", async () => {
    const original = globalThis.indexedDB;
    const emptyTx = (mode: "complete" | "error" | "abort") => {
      const tx: Record<string, any> = {
        objectStore: () => ({ put: vi.fn(), delete: vi.fn() }),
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
});
