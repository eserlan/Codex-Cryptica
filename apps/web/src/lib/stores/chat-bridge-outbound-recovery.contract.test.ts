import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
// Test only: exercises real Relay + ChatBridgeConnection + ChatBridgeStore + ChatBridgeBackground.
import * as relayModule from "../../../../workers/mcp-relay/relay.js";
import * as relayOutboundPage from "../../../../workers/mcp-relay/relay-outbound-page.js";
import * as relaySession from "../../../../workers/mcp-relay/relay-session.js";
import {
  ChatBridgeConnection,
  type BridgeSocket,
  type SavedShare,
} from "chat-bridge-engine";
import {
  CHAT_BRIDGE_ACCEPTED_KEY,
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
} from "#lib/config/chat-bridge.js";
import { ChatBridgeBackground } from "#lib/services/chat-bridge-background.js";
import type { TabHandoffChannel } from "#lib/services/chat-bridge-tab-handoff.js";
import { entityDb } from "#lib/utils/entity-db.js";
import { ChatBridgeStore } from "./chat-bridge.svelte";
import { VaultEventBus } from "./vault/events.svelte";

const VALID_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x10, 0x00, 0x00, 0x00, 0x10, 0x08, 0x06,
  0x00, 0x00, 0x00, 0x1f, 0xf3, 0xff, 0x61,
]);

const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    key: () => null,
    get length() {
      return map.size;
    },
  };
}

function createRelayHarness() {
  const stored = new Map<string, unknown>();
  const sockets: Array<{
    readyState: number;
    meta?: unknown;
    send: (data: string) => void;
    close: (code?: number, reason?: string) => void;
    clientSocket?: BridgeSocket;
    closed: boolean;
  }> = [];

  const relay = new relayModule.Relay({
    storage: {
      get: async (key: string) => stored.get(key),
      put: async (key: string, value: unknown) => void stored.set(key, value),
      delete: async (key: string) => stored.delete(key),
      deleteAll: async () => stored.clear(),
      setAlarm: vi.fn(),
      deleteAlarm: vi.fn(),
    },
    getWebSockets: () => sockets.filter((s) => s.readyState === 1),
    acceptWebSocket: (ws: (typeof sockets)[number]) => {
      if (!sockets.includes(ws)) sockets.push(ws);
    },
  });

  const broadcastPeers = new Set<TabHandoffChannel>();
  const openChannel = (): TabHandoffChannel => {
    const channel: TabHandoffChannel = {
      onmessage: null,
      postMessage(data: unknown) {
        for (const other of broadcastPeers) {
          if (other !== channel) {
            other.onmessage?.({ data } as MessageEvent);
          }
        }
      },
      close() {
        broadcastPeers.delete(channel);
      },
    };
    broadcastPeers.add(channel);
    return channel;
  };

  async function pair(vaultId: string) {
    await relaySession.open(relay, { browser: "browser-key", code: "pair-1" });
    await relaySession.claim(relay, {
      secret: "pair-1",
      client: { id: vaultId, name: "ChatGPT", canWrite: true },
    });
    return {
      key: "browser-key",
      grant: { vaultId, expiresAt: Date.now() + 120_000 },
      pairingCode: "",
      codeExpiresAt: 0,
      client: "ChatGPT",
    } satisfies SavedShare;
  }

  function createSocketForRelay(url: string): BridgeSocket {
    const parsed = new URL(url);
    const clientMeta = Object.fromEntries(parsed.searchParams.entries());
    const clientSocket: BridgeSocket = {
      onmessage: null,
      onclose: null,
      send(data: string) {
        void relay.webSocketMessage(serverWs, data);
      },
      close() {
        if (serverWs.closed) return;
        serverWs.closed = true;
        serverWs.readyState = 3;
        void relay.webSocketClose(serverWs);
      },
    };
    const serverWs: (typeof sockets)[number] = {
      readyState: 1,
      closed: false,
      clientSocket,
      send(data: string) {
        queueMicrotask(() => clientSocket.onmessage?.({ data }));
      },
      close() {
        if (serverWs.closed) return;
        serverWs.closed = true;
        serverWs.readyState = 3;
        queueMicrotask(() => clientSocket.onclose?.());
      },
    };
    void relaySession.live(relay).then((session) => {
      if (!session || serverWs.closed) return;
      relay.adopt(serverWs, session, clientMeta);
    });
    return clientSocket;
  }

  return {
    relay,
    sockets,
    openChannel,
    pair,
    createSocketForRelay,
    triggerLateServerClose: async (ws: (typeof sockets)[number]) => {
      ws.readyState = 3;
      ws.closed = true;
      await relay.webSocketClose(ws);
    },
  };
}

function createTabStore(
  harness: ReturnType<typeof createRelayHarness>,
  options: {
    activeVaultId: () => string | null;
    tabVisible?: () => boolean;
    allowed?: () => boolean;
    deviceStorage?: ReturnType<typeof memoryStorage>;
    tabStorage?: ReturnType<typeof memoryStorage>;
  },
) {
  const deviceStorage = options.deviceStorage ?? memoryStorage();
  const tabStorage = options.tabStorage ?? memoryStorage();
  const notify = vi.fn();

  const background = new ChatBridgeBackground({
    table: entityDb.appSettings as never,
    openChannel: harness.openChannel,
    notifications: {
      permission: "granted",
      requestPermission: async () => "granted",
    },
    worker: async () =>
      ({
        pushManager: {
          subscribe: async () => ({ endpoint: "https://push.test/1" }),
        },
      }) as never,
    fetch: async () => new Response("key", { status: 204 }),
  });

  const tabBus = new VaultEventBus();

  const store = new ChatBridgeStore({
    background,
    deviceStorage,
    tabStorage,
    isAllowed: options.allowed ?? (() => true),
    isTabVisible: options.tabVisible ?? (() => true),
    notify,
    notifyEdit: vi.fn(),
    onVaultOpening: (listener) =>
      tabBus.subscribe((event) => {
        if (event.type === "VAULT_OPENING" || event.type === "VAULT_SWITCHED")
          listener(event.vaultId);
      }),
    onVaultLoaded: (listener) =>
      tabBus.subscribe((event) => {
        if (event.type === "VAULT_SWITCHED" || event.type === "SYNC_COMPLETE")
          listener(event.vaultId);
      }),
    onVaultDeleted: (listener) =>
      tabBus.subscribe((event) => {
        if (event.type === "VAULT_DELETED") listener(event.vaultId);
      }),
    source: {
      activeVaultId: options.activeVaultId,
      findNotes: async () => ["e1"],
      connectionsOf: () => [],
      readNote: async (id) => ({
        id,
        title: "Harbour",
        type: "note",
        aliases: [],
        labels: [],
        content: "A misty dock",
        lore: "GM secret",
        hidden: false,
      }),
    },
    readEntityImageForExport: async (entityId, imageId) => ({
      ok: true,
      asset: {
        entityId,
        imageId: imageId ?? "img-1",
        role: "exterior",
        bytes: VALID_PNG,
        mimeType: "image/png",
        width: 16,
        height: 16,
        hiddenFromPlayers: false,
      },
    }),
    encodePreviewImage: async (bytes) => ({
      ok: true,
      preview: {
        bytes,
        mimeType: "image/webp",
        width: 16,
        height: 16,
      },
    }),
    createBridge: (deps) =>
      new ChatBridgeConnection({
        ...deps,
        createSocket: (url) => harness.createSocketForRelay(url),
        send: async (url) => {
          if (url.endsWith("/revoke"))
            return new Response(null, { status: 204 });
          return new Response(null, { status: 204 });
        },
      }),
    whenVaultReady: (listener) => {
      listener();
      return () => {};
    },
  });

  return { store, background, deviceStorage, tabStorage, notify, bus: tabBus };
}

describe("cross-layer vault reopen, tab handoff, and outbound image recovery", () => {
  afterEach(async () => {
    await Promise.all(entityDb.tables.map((t) => t.clear()));
    vi.restoreAllMocks();
  });

  it("reclaims from a paused tab, unpauses on SYNC_COMPLETE, preserves exports across late old-socket close, and serves background previews", async () => {
    const harness = createRelayHarness();
    const share = await harness.pair("vault-a");
    const deviceStorage = memoryStorage({
      [CHAT_BRIDGE_ACCEPTED_KEY]: share.key,
    });

    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_BACKGROUND_KEY,
      value: {
        key: share.key,
        grant: share.grant,
        relayUrl: "https://relay.test",
        defaultVisibility: "hidden",
      },
      updatedAt: Date.now(),
    });
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: false,
      updatedAt: Date.now(),
    });

    // Tab A holds Vault A initially, then switches to Vault B (paused).
    let tabAVault: string | null = "vault-a";
    const tabA = createTabStore(harness, {
      activeVaultId: () => tabAVault,
      deviceStorage,
      tabStorage: memoryStorage({ [CHAT_BRIDGE_ACCEPTED_KEY]: share.key }),
    });
    tabA.tabStorage.setItem("codex-chat-bridge-share", JSON.stringify(share));
    const stopA = tabA.store.resume();
    await vi.waitFor(() => expect(tabA.store.state.status).toBe("paired"));
    const oldSocket = harness.sockets[0];

    tabAVault = "vault-b";
    tabA.bus.emit({ type: "VAULT_OPENING", vaultId: "vault-b" });
    expect(tabA.store.state.paused).toBe(true);

    // Tab B opens in a fresh tab (no sessionStorage share), initially loading before Vault A finishes.
    let tabBVault: string | null = null;
    const tabBVisible = false;
    let tabBAllowed = true;
    const tabB = createTabStore(harness, {
      activeVaultId: () => tabBVault,
      tabVisible: () => tabBVisible,
      allowed: () => tabBAllowed,
      deviceStorage,
    });
    const stopB = tabB.store.resume();

    await vi.waitFor(() => expect(tabB.store.state.status).toBe("paired"));
    expect(tabB.store.state.paused).toBe(true);
    const newSocket = harness.sockets.at(-1)!;
    expect(newSocket).not.toBe(oldSocket);

    // Reserve a pending export upload on the new socket, then simulate late close of old socket S1.
    harness.relay.outbound.reservePendingUpload({
      exportId: "exp_keep",
      uploadTokenHash: new Uint8Array([1, 2, 3]),
      downloadTokenHash: new Uint8Array([4, 5, 6]),
      mode: "url",
      ws: newSocket,
      vaultId: "vault-a",
    });
    expect(harness.relay.outbound.pendingExportUploads.has("exp_keep")).toBe(
      true,
    );
    await harness.triggerLateServerClose(oldSocket);
    expect(harness.relay.outbound.pendingExportUploads.has("exp_keep")).toBe(
      true,
    );
    harness.relay.outbound.purgePendingUpload("exp_keep");

    // Vault A finishes loading via SYNC_COMPLETE (without VAULT_SWITCHED).
    tabBVault = "vault-a";
    tabB.bus.emit({ type: "SYNC_COMPLETE", vaultId: "vault-a" });
    expect(Boolean(tabB.store.state.paused)).toBe(false);

    // Even with tabB in the background (isTabVisible = false), outbound preview succeeds.
    const previewRes = await relayOutboundPage.outboundPreview(harness.relay, {
      client: "vault-a",
      command: {
        name: "get_entity_image_preview",
        value: JSON.stringify({ entityId: "e1", imageId: "img-1" }),
      },
    });
    expect(previewRes.status).toBe(200);
    const previewJson = await previewRes.json();
    expect(previewJson).toMatchObject({
      entityId: "e1",
      imageId: "img-1",
      mimeType: "image/webp",
    });

    // Disabling consent/AI fails closed immediately with 403 consent_required.
    tabBAllowed = false;
    const deniedRes = await relayOutboundPage.outboundPreview(harness.relay, {
      client: "vault-a",
      command: {
        name: "get_entity_image_preview",
        value: JSON.stringify({ entityId: "e1", imageId: "img-1" }),
      },
    });
    expect(deniedRes.status).toBe(403);
    expect(await deniedRes.json()).toMatchObject({
      status: "unavailable",
      errorCode: "consent_required",
      reason: "consent_required",
    });

    // Re-enabling consent and switching to wrong vault returns 409 vault_paused.
    tabBAllowed = true;
    tabBVault = "vault-c";
    tabB.bus.emit({ type: "VAULT_OPENING", vaultId: "vault-c" });
    await tick();
    const pausedRes = await relayOutboundPage.outboundPreview(harness.relay, {
      client: "vault-a",
      command: {
        name: "get_entity_image_preview",
        value: JSON.stringify({ entityId: "e1", imageId: "img-1" }),
      },
    });
    expect(pausedRes.status).toBe(409);
    expect(await pausedRes.json()).toMatchObject({
      status: "unavailable",
      errorCode: "vault_paused",
    });

    // Returning to vault-a via SYNC_COMPLETE restores readiness and preview succeeds again.
    tabBVault = "vault-a";
    tabB.bus.emit({ type: "SYNC_COMPLETE", vaultId: "vault-a" });
    const recoveredRes = await relayOutboundPage.outboundPreview(
      harness.relay,
      {
        client: "vault-a",
        command: {
          name: "get_entity_image_preview",
          value: JSON.stringify({ entityId: "e1", imageId: "img-1" }),
        },
      },
    );
    expect(recoveredRes.status).toBe(200);

    // Simulate older-capability client rejected with newer_client_active: surfaces reload message.
    const legacySocket = {
      readyState: 1,
      send: vi.fn((payload: string) => {
        const parsed = JSON.parse(payload);
        if (parsed.type === "ended") {
          expect(parsed.detail).toBe("newer_client_active");
        }
      }),
      close: vi.fn(),
    };
    const liveSession = await relaySession.live(harness.relay);
    harness.relay.adopt(legacySocket, liveSession, { protocolVersion: 1 });
    expect(legacySocket.close).toHaveBeenCalledWith(4001, "Replaced");
    // Newer tab remains healthy and connected.
    expect(tabB.store.state.status).toBe("paired");

    stopA();
    stopB();
    await tick(15);
  });
});
