import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CHAT_BRIDGE_ACCEPTED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL,
  CHAT_BRIDGE_GRANTS_KEY,
  CHAT_BRIDGE_SHARE_KEY,
} from "#lib/config/chat-bridge.js";
import { syncAiDisabledToIndexedDb } from "#lib/stores/ui/discovery-policy.svelte.js";
import { entityDb } from "#lib/utils/entity-db.js";
import { ChatBridgeGrantsStore } from "./chat-bridge-grants.svelte";

const CONN_ID = "11111111-1111-1111-1111-111111111111";
const SESSION_KEY = `${CONN_ID}.${"a".repeat(64)}`;

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

const stores: ChatBridgeGrantsStore[] = [];
const createStore = (
  deps: ConstructorParameters<typeof ChatBridgeGrantsStore>[0] = {},
) => {
  const store = new ChatBridgeGrantsStore({
    subscribeToRegistryChanges: () => () => undefined,
    notifyRegistryChanged: () => undefined,
    ...deps,
  });
  stores.push(store);
  return store;
};

describe("ChatBridgeGrantsStore", () => {
  afterEach(async () => {
    for (const store of stores.splice(0)) store.dispose();
    await Promise.all(entityDb.tables.map((t) => t.clear()));
  });

  it("migrates legacy background share into IndexedDB idempotently without losing scope or expiry", async () => {
    const expiresAt = Date.now() + 60_000;
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_BACKGROUND_KEY,
      value: {
        key: SESSION_KEY,
        grant: { vaultId: "vault-a", expiresAt },
        relayUrl: "https://relay.test",
        defaultVisibility: "hidden",
      },
      updatedAt: 100,
    });

    const store = createStore({
      tabStorage: createMemoryStorage(),
      deviceStorage: createMemoryStorage({
        [CHAT_BRIDGE_ACCEPTED_KEY]: SESSION_KEY,
      }),
      isMultiVaultEnabled: () => false,
      fetch: vi.fn(async () => new Response(null, { status: 204 })),
    });

    const first = await store.ensureInitialized();
    expect(first).not.toBeNull();
    expect(first!.migratedFromLegacy).toBe(true);
    expect(Object.keys(first!.connections)).toEqual([CONN_ID]);
    const grants = Object.values(first!.grants);
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({
      vaultId: "vault-a",
      scope: "read",
      expiresAt,
      imagesConsented: true,
    });

    // Legacy row stays intact while multi-vault flag is off.
    expect(
      await entityDb.appSettings.get(CHAT_BRIDGE_BACKGROUND_KEY),
    ).toBeDefined();

    // Re-running initialization does not overwrite or duplicate grants.
    const second = await store.ensureInitialized();
    expect(second).toEqual(first);
  });

  it.each([
    [true, "read_write"],
    [false, "read"],
  ])(
    "keeps canWrite=%s of a legacy background share as %s (#6746)",
    async (canWrite, scope) => {
      await entityDb.appSettings.put({
        key: CHAT_BRIDGE_BACKGROUND_KEY,
        value: {
          key: SESSION_KEY,
          grant: { vaultId: "vault-a", expiresAt: Date.now() + 60_000 },
          relayUrl: "https://relay.test",
          defaultVisibility: "hidden",
          canWrite,
        },
        updatedAt: 100,
      });
      const store = createStore({
        tabStorage: createMemoryStorage(),
        deviceStorage: createMemoryStorage(),
        isMultiVaultEnabled: () => false,
        fetch: vi.fn(async () => new Response(null, { status: 204 })),
      });
      const registry = await store.ensureInitialized();
      expect(Object.values(registry!.grants)).toMatchObject([{ scope }]);
    },
  );

  it("migrates from tabStorage when background row is absent and preserves canWrite=true", async () => {
    const expiresAt = Date.now() + 60_000;
    const store = createStore({
      tabStorage: createMemoryStorage({
        [CHAT_BRIDGE_SHARE_KEY]: JSON.stringify({
          key: SESSION_KEY,
          grant: { vaultId: "vault-tab", expiresAt },
          canWrite: true,
        }),
      }),
      deviceStorage: createMemoryStorage(),
      isMultiVaultEnabled: () => false,
    });

    const state = await store.ensureInitialized();
    const grants = Object.values(state!.grants);
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({
      vaultId: "vault-tab",
      scope: "read_write",
      expiresAt,
      imagesConsented: false,
    });
  });

  it("checks the current local per-vault scope by session key", async () => {
    const store = createStore({
      tabStorage: createMemoryStorage(),
      deviceStorage: createMemoryStorage(),
      isMultiVaultEnabled: () => false,
    });
    await store.recordPairedConnection({
      sessionKey: SESSION_KEY,
      clientId: "client-1",
      clientName: "ChatGPT",
      oauthScopeCeiling: "read_write",
      expiresAt: Date.now() + 120_000,
      vaultId: "vault-a",
      scope: "read_write",
      consentVersion: 1,
      imagesConsented: true,
      grantId: "grant-a",
    });

    expect(store.allowsSessionVault(SESSION_KEY, "vault-a", true)).toBe(true);
    expect(store.allowsSessionVault(SESSION_KEY, "vault-b", false)).toBe(false);
    await store.updateGrantScope("grant-a", "read");
    expect(store.allowsSessionVault(SESSION_KEY, "vault-a")).toBe(true);
    expect(store.allowsSessionVault(SESSION_KEY, "vault-a", true)).toBe(false);
    await store.revokeGrant("grant-a");
    expect(store.allowsSessionVault(SESSION_KEY, "vault-a")).toBe(false);
  });

  it("reloads a grant downgrade from another tab before allowing writes", async () => {
    const listeners = new Set<() => void>();
    const makeStore = () =>
      createStore({
        tabStorage: createMemoryStorage(),
        deviceStorage: createMemoryStorage(),
        isMultiVaultEnabled: () => true,
        subscribeToRegistryChanges: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        notifyRegistryChanged: () => {
          for (const listener of listeners) listener();
        },
      });
    const writer = makeStore();
    const bridgeTab = makeStore();
    await writer.recordPairedConnection({
      sessionKey: SESSION_KEY,
      clientId: "client-1",
      clientName: "ChatGPT",
      oauthScopeCeiling: "read_write",
      expiresAt: Date.now() + 120_000,
      vaultId: "vault-a",
      scope: "read_write",
      consentVersion: 1,
      imagesConsented: true,
      grantId: "grant-cross-tab",
    });
    await bridgeTab.ensureInitialized();
    expect(bridgeTab.allowsSessionVault(SESSION_KEY, "vault-a", true)).toBe(
      true,
    );

    await writer.updateGrantScope("grant-cross-tab", "read");

    expect(bridgeTab.allowsSessionVault(SESSION_KEY, "vault-a", true)).toBe(
      false,
    );
    await vi.waitFor(() => {
      expect(bridgeTab.registry?.grants["grant-cross-tab"]?.scope).toBe("read");
      expect(bridgeTab.allowsSessionVault(SESSION_KEY, "vault-a", true)).toBe(
        false,
      );
    });
  });

  it("invalidates cached grants in another tab immediately when AI Disabled revokes them in IDB", async () => {
    const channels = new Set<FakeBroadcastChannel>();
    class FakeBroadcastChannel {
      name: string;
      onmessage: ((event: MessageEvent) => void) | null = null;
      constructor(name: string) {
        this.name = name;
        channels.add(this);
      }
      postMessage(data: unknown) {
        for (const ch of channels) {
          if (ch !== this && ch.name === this.name) {
            ch.onmessage?.({ data } as MessageEvent);
          }
        }
      }
      close() {
        channels.delete(this);
      }
    }

    const originalBC = globalThis.BroadcastChannel;
    globalThis.BroadcastChannel =
      FakeBroadcastChannel as unknown as typeof BroadcastChannel;
    try {
      const bridgeTab = new ChatBridgeGrantsStore({
        tabStorage: createMemoryStorage(),
        deviceStorage: createMemoryStorage(),
        isMultiVaultEnabled: () => true,
      });
      stores.push(bridgeTab);
      await bridgeTab.recordPairedConnection({
        sessionKey: SESSION_KEY,
        clientId: "client-1",
        clientName: "ChatGPT",
        oauthScopeCeiling: "read_write",
        expiresAt: Date.now() + 120_000,
        vaultId: "vault-a",
        scope: "read_write",
        consentVersion: 1,
        imagesConsented: true,
        grantId: "grant-ai-disabled",
      });
      expect(bridgeTab.allowsSessionVault(SESSION_KEY, "vault-a", true)).toBe(
        true,
      );

      const synced = await syncAiDisabledToIndexedDb(true);
      expect(synced).toBe(true);
      expect(bridgeTab.allowsSessionVault(SESSION_KEY, "vault-a", true)).toBe(
        false,
      );
      await vi.waitFor(() => {
        expect(
          bridgeTab.registry?.grants["grant-ai-disabled"]?.revokedReason,
        ).toBe("ai_disabled");
      });
      expect(bridgeTab.allowsSessionVault(SESSION_KEY, "vault-a", false)).toBe(
        false,
      );
      expect(
        [...channels].filter(
          (ch) => ch.name === CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL,
        ),
      ).toHaveLength(1);
    } finally {
      globalThis.BroadcastChannel = originalBC;
    }
  });

  it("fails closed when CHAT_BRIDGE_GRANTS_KEY is corrupt and recovers only via explicit reset", async () => {
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: { schemaVersion: 1, bad: true },
      updatedAt: 1,
    });
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      const store = createStore({
        tabStorage: createMemoryStorage(),
        deviceStorage: createMemoryStorage(),
        fetch: fetchFn,
      });

      expect(await store.ensureInitialized()).toBeNull();
      expect(store.corrupt).toBe(true);
      expect(store.activeConnections).toEqual([]);

      await expect(
        store.addGrant({
          connectionId: CONN_ID,
          vaultId: "vault-b",
          scope: "read",
          consentVersion: 1,
          imagesConsented: true,
        }),
      ).rejects.toThrow();

      await store.resetCorruptRegistry();
      expect(store.corrupt).toBe(false);
      expect(store.registry?.connections).toEqual({});
    } finally {
      warn.mockRestore();
    }
  });

  it("revokes only matching vault grants on vault deletion and revokes all on AI disabled", async () => {
    const fetchFn = vi.fn(async () =>
      Response.json({ version: 1, grants: [] }, { status: 200 }),
    );
    const store = createStore({
      relayUrl: "https://relay.test",
      tabStorage: createMemoryStorage(),
      deviceStorage: createMemoryStorage(),
      isMultiVaultEnabled: () => true,
      isOnline: () => true,
      fetch: fetchFn,
    });

    await store.recordPairedConnection({
      sessionKey: SESSION_KEY,
      clientId: "client-1",
      clientName: "ChatGPT",
      oauthScopeCeiling: "read_write",
      expiresAt: Date.now() + 120_000,
      vaultId: "vault-a",
      scope: "read_write",
      consentVersion: 1,
      imagesConsented: true,
      grantId: "grant-a",
    });
    await store.addGrant({
      connectionId: CONN_ID,
      vaultId: "vault-b",
      scope: "read",
      consentVersion: 1,
      imagesConsented: true,
    });

    await store.handleVaultDeleted("vault-a");
    const activeAfterDelete = store.grantsForConnection(CONN_ID);
    expect(activeAfterDelete).toHaveLength(1);
    expect(activeAfterDelete[0].vaultId).toBe("vault-b");
    expect(store.registry?.grants["grant-a"].revokedReason).toBe(
      "vault_deleted",
    );

    await store.handleAiDisabled();
    expect(store.activeConnections).toEqual([]);
    expect(store.grantsForConnection(CONN_ID)).toEqual([]);
    expect(fetchFn).toHaveBeenCalledWith(
      "https://relay.test/revoke",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("retries 409 version conflict on /grants/sync and queues offline sync retries", async () => {
    let online = true;
    let calls = 0;
    const syncedVersions: number[] = [];
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/grants/sync")) {
        calls++;
        const body = init?.body as URLSearchParams | undefined;
        const payload = JSON.parse(body?.get("payload") ?? "{}");
        syncedVersions.push(payload.version);
        if (calls === 1) {
          return Response.json(
            { error: "stale_version", currentVersion: 5 },
            { status: 409 },
          );
        }
        return Response.json(payload, { status: 200 });
      }
      return new Response(null, { status: 204 });
    });

    const store = createStore({
      relayUrl: "https://relay.test",
      tabStorage: createMemoryStorage(),
      deviceStorage: createMemoryStorage(),
      isMultiVaultEnabled: () => true,
      isOnline: () => online,
      fetch: fetchFn,
    });

    await store.recordPairedConnection({
      sessionKey: SESSION_KEY,
      clientId: "client-1",
      clientName: "ChatGPT",
      oauthScopeCeiling: "read_write",
      expiresAt: Date.now() + 120_000,
      vaultId: "vault-a",
      scope: "read",
      consentVersion: 1,
      imagesConsented: true,
    });

    // 409 triggered reload & bump past remote version 5 -> 6
    expect(syncedVersions).toEqual([1, 6]);
    expect(store.registry?.syncVersion).toBe(6);

    // Offline queues retry and flushes when back online
    online = false;
    await store.addGrant({
      connectionId: CONN_ID,
      vaultId: "vault-b",
      scope: "read",
      consentVersion: 1,
      imagesConsented: true,
    });
    expect(store.pendingSyncCount).toBe(1);

    online = true;
    await store.flushPendingSyncs();
    expect(store.pendingSyncCount).toBe(0);
    expect(syncedVersions[2]).toBe(7);
  });

  it("notifies other tabs when resetCorruptRegistry resets a corrupt registry", async () => {
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: { corrupt: true },
      updatedAt: 1,
    });
    const listeners = new Set<() => void>();
    const makeTab = () =>
      createStore({
        tabStorage: createMemoryStorage(),
        deviceStorage: createMemoryStorage(),
        subscribeToRegistryChanges: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        notifyRegistryChanged: () => {
          for (const listener of listeners) listener();
        },
      });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const tabA = makeTab();
      const tabB = makeTab();
      expect(await tabA.ensureInitialized()).toBeNull();
      expect(await tabB.ensureInitialized()).toBeNull();
      expect(tabA.corrupt).toBe(true);
      expect(tabB.corrupt).toBe(true);

      await tabA.resetCorruptRegistry();
      expect(tabA.corrupt).toBe(false);
      await vi.waitFor(() => {
        expect(tabB.corrupt).toBe(false);
        expect(tabB.registry?.connections).toEqual({});
      });
    } finally {
      warn.mockRestore();
    }
  });

  it("persists empty migrated registry on corrupt CHAT_BRIDGE_GRANTS_KEY during AI Disabled and prevents tabStorage re-migration", async () => {
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: { corrupt: true },
      updatedAt: 1,
    });

    const channels = new Set<FakeBroadcastChannel>();
    class FakeBroadcastChannel {
      name: string;
      onmessage: ((event: MessageEvent) => void) | null = null;
      constructor(name: string) {
        this.name = name;
        channels.add(this);
      }
      postMessage(data: unknown) {
        for (const ch of channels) {
          if (ch !== this && ch.name === this.name) {
            ch.onmessage?.({ data } as MessageEvent);
          }
        }
      }
      close() {
        channels.delete(this);
      }
    }

    const originalBC = globalThis.BroadcastChannel;
    globalThis.BroadcastChannel =
      FakeBroadcastChannel as unknown as typeof BroadcastChannel;
    try {
      const otherTab = new ChatBridgeGrantsStore({
        tabStorage: createMemoryStorage({
          [CHAT_BRIDGE_SHARE_KEY]: JSON.stringify({
            key: SESSION_KEY,
            grant: { vaultId: "vault-tab", expiresAt: Date.now() + 60_000 },
            canWrite: true,
          }),
        }),
        deviceStorage: createMemoryStorage(),
        isMultiVaultEnabled: () => true,
      });
      stores.push(otherTab);

      const synced = await syncAiDisabledToIndexedDb(true);
      expect(synced).toBe(true);

      const row = await entityDb.appSettings.get(CHAT_BRIDGE_GRANTS_KEY);
      expect(row?.value).toMatchObject({
        schemaVersion: 1,
        migratedFromLegacy: true,
        connections: {},
        grants: {},
      });

      await vi.waitFor(() => {
        expect(otherTab.corrupt).toBe(false);
        expect(otherTab.registry?.connections).toEqual({});
      });
      expect(otherTab.allowsSessionVault(SESSION_KEY, "vault-tab", false)).toBe(
        false,
      );
    } finally {
      globalThis.BroadcastChannel = originalBC;
    }
  });

  it("triggers /grants/sync when renewConnectionExpiry updates expiry (and queues if offline)", async () => {
    let online = true;
    const syncedPayloads: Array<{
      version: number;
      grants: Array<{ expiresAt: number }>;
    }> = [];
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/grants/sync")) {
        const body = init?.body as URLSearchParams | undefined;
        const payload = JSON.parse(body?.get("payload") ?? "{}");
        syncedPayloads.push(payload);
        return Response.json(payload, { status: 200 });
      }
      return new Response(null, { status: 204 });
    });

    const store = createStore({
      relayUrl: "https://relay.test",
      tabStorage: createMemoryStorage(),
      deviceStorage: createMemoryStorage(),
      isMultiVaultEnabled: () => true,
      isOnline: () => online,
      fetch: fetchFn,
    });

    const initialExpiry = Date.now() + 60_000;
    await store.recordPairedConnection({
      sessionKey: SESSION_KEY,
      clientId: "client-1",
      clientName: "ChatGPT",
      oauthScopeCeiling: "read_write",
      expiresAt: initialExpiry,
      vaultId: "vault-a",
      scope: "read_write",
      consentVersion: 1,
      imagesConsented: true,
      grantId: "grant-a",
    });
    expect(syncedPayloads).toHaveLength(1);

    const extendedExpiry = initialExpiry + 120_000;
    await store.renewConnectionExpiry(SESSION_KEY, extendedExpiry);
    expect(syncedPayloads).toHaveLength(2);
    expect(syncedPayloads[1].grants[0].expiresAt).toBe(extendedExpiry);

    online = false;
    const offlineExpiry = extendedExpiry + 120_000;
    await store.renewConnectionExpiry(SESSION_KEY, offlineExpiry);
    expect(syncedPayloads).toHaveLength(2);
    expect(store.pendingSyncCount).toBe(1);

    online = true;
    await store.flushPendingSyncs();
    expect(store.pendingSyncCount).toBe(0);
    expect(syncedPayloads).toHaveLength(3);
    expect(syncedPayloads[2].grants[0].expiresAt).toBe(offlineExpiry);
  });
});
