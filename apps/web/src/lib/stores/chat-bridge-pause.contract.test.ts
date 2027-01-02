import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatBridgeStore } from "./chat-bridge.svelte";
import { vaultEventBus } from "./vault/events.svelte";

// The app's own vault events, the real store and the real bridge (#6645).
function memory() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    key: () => null,
    get length() {
      return items.size;
    },
  };
}
const read = { type: "read", id: "1", name: "get_entity", value: "king" };
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

function setup(
  tabStorage = memory(),
  openVault = "a",
  extraDeps: Record<string, unknown> = {},
) {
  let open = openVault;
  const sockets: {
    sent: Record<string, unknown>[];
    onmessage: ((event: { data: unknown }) => void) | null;
  }[] = [];
  const posts: string[] = [];
  const notify = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      posts.push(new URL(url).pathname);
      return Response.json({
        browserKey: "key",
        pairingCode: "code",
        codeExpiresAt: Date.now() + 60_000,
        expiresAt: Date.now() + 60_000,
      });
    }),
  );
  vi.stubGlobal(
    "WebSocket",
    class {
      sent: Record<string, unknown>[] = [];
      onmessage = null;
      onclose = null;
      constructor() {
        sockets.push(this);
      }
      send = (data: string) => {
        if (data !== "ping") this.sent.push(JSON.parse(data));
      };
      close = () => {};
    },
  );
  const store = new ChatBridgeStore({
    source: {
      activeVaultId: () => open,
      findNotes: async () => [],
      connectionsOf: () => [],
      readNote: async (id) => ({
        id,
        title: "From vault " + open,
        type: "note",
        aliases: [],
        content: "",
        lore: "",
        hidden: false,
      }),
    },
    background: {
      askPermission: async () => {},
      isSupported: false,
      isAllowed: false,
      load: async () => null,
      findAbandoned: async () => null,
      forget: async () => {},
      vaultDeleted: async () => {},
      hold: () => () => {},
    } as never,
    changes: { start: () => {} },
    whenVaultReady: (listener) => {
      listener();
      return () => {};
    },
    isAllowed: () => true,
    notify,
    tabStorage,
    deviceStorage: memory(),
    prove: async () => ({ turnstile: "token" }),
    ...extraDeps,
  });
  const receive = async (message: object) => {
    sockets.at(-1)!.onmessage!({ data: JSON.stringify(message) });
    await tick();
  };
  return {
    store,
    posts,
    sockets,
    notify,
    tabStorage,
    receive,
    setOpenVault: (id: string) => {
      open = id;
    },
    connect: () => receive({ type: "state", client: "ChatGPT" }),
    ask: async () => {
      await receive(read);
      return sockets
        .at(-1)!
        .sent.filter(({ id }) => id)
        .at(-1);
    },
    // In the order that VaultLifecycleManager.switchVault uses.
    startSwitch: (id: string) => {
      open = id;
      vaultEventBus.emit({ type: "VAULT_OPENING", vaultId: id });
    },
    finishSwitch: (id: string) =>
      vaultEventBus.emit({ type: "VAULT_SWITCHED", vaultId: id }),
  };
}
const paused = { id: "1", refused: true, paused: true };

describe("switching vaults while ChatGPT is connected", () => {
  afterEach(() => {
    vaultEventBus.reset(false);
    vi.unstubAllGlobals();
  });

  it("pauses at once, and goes on only when the vault has loaded", async () => {
    const s = setup();
    await s.store.start();
    await s.connect();
    expect(await s.ask()).toMatchObject({
      text: expect.stringContaining("From vault a"),
    });

    s.startSwitch("b");
    expect(await s.ask()).toEqual(paused);
    s.finishSwitch("b");
    expect(await s.ask()).toEqual(paused);

    s.startSwitch("a");
    expect(await s.ask()).toEqual(paused);
    s.finishSwitch("a");
    expect(await s.ask()).toMatchObject({
      text: expect.stringContaining("From vault a"),
    });
    expect(s.posts).toEqual(["/pair"]);
    s.store.disconnect();
  });

  it("lifts paused state when cold-boot loadFiles emits SYNC_COMPLETE for the paired vault only", async () => {
    const before = setup();
    await before.store.start();
    await before.connect();
    vaultEventBus.reset(false);

    // Reopen while activeVaultId is initially another vault / null, so bridge starts paused.
    const after = setup(before.tabStorage, "b");
    after.store.resume();
    await after.connect();
    expect(after.store.state.paused).toBe(true);

    // SYNC_COMPLETE for another vault keeps it paused.
    vaultEventBus.emit({ type: "SYNC_COMPLETE", vaultId: "b" });
    expect(after.store.state.paused).toBe(true);

    // Reopening paired vault via loadFiles() emits VAULT_OPENING then SYNC_COMPLETE (no VAULT_SWITCHED).
    after.setOpenVault("a");
    vaultEventBus.emit({ type: "VAULT_OPENING", vaultId: "a" });
    expect(after.store.state.paused).toBe(true);
    vaultEventBus.emit({ type: "SYNC_COMPLETE", vaultId: "a" });
    expect(Boolean(after.store.state.paused)).toBe(false);
    expect(await after.ask()).toMatchObject({
      text: expect.stringContaining("From vault a"),
    });
    after.store.disconnect();
  });

  it("survives a reload in the other vault", async () => {
    const before = setup();
    await before.store.start();
    await before.connect();
    before.startSwitch("b");
    before.finishSwitch("b");
    vaultEventBus.reset(false);

    const after = setup(before.tabStorage, "b");
    after.store.resume();
    await after.connect();
    expect(after.store.state.paused).toBe(true);
    expect(await after.ask()).toEqual(paused);
    after.startSwitch("a");
    after.finishSwitch("a");
    expect(await after.ask()).toMatchObject({
      text: expect.stringContaining("From vault a"),
    });
    expect(after.posts).toEqual([]);
    after.store.disconnect();
  });

  it("retries abandoned-share pickup and reconnects on persisted pageshow", async () => {
    const share = {
      key: "k-wake",
      grant: { vaultId: "a", expiresAt: Date.now() + 60_000 },
      pairingCode: "",
      codeExpiresAt: 0,
    };
    const findAbandoned = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(share);
    const s = setup(memory(), "a", {
      background: {
        askPermission: async () => {},
        isSupported: false,
        isAllowed: false,
        load: async () => null,
        findAbandoned,
        forget: async () => {},
        vaultDeleted: async () => {},
        hold: () => () => {},
      },
    });
    const stopResume = s.store.resume();
    await tick();
    expect(s.store.isActive).toBe(false);

    // Non-persisted pageshow does not trigger pickup.
    const initialLoad = new Event("pageshow");
    Object.defineProperty(initialLoad, "persisted", { value: false });
    window.dispatchEvent(initialLoad);
    await tick();
    expect(s.store.isActive).toBe(false);

    // Persisted bfcache restore retries pickup and connects.
    const bfcacheRestore = new Event("pageshow");
    Object.defineProperty(bfcacheRestore, "persisted", { value: true });
    window.dispatchEvent(bfcacheRestore);
    await tick();
    expect(findAbandoned).toHaveBeenCalledTimes(2);
    expect(s.store.isActive).toBe(true);

    const socketsBeforeWake = s.sockets.length;
    s.sockets.at(-1)!.onclose?.();
    await tick();
    window.dispatchEvent(bfcacheRestore);
    expect(s.sockets.length).toBeGreaterThan(socketsBeforeWake);
    stopResume();
    s.store.disconnect();
  });

  it("surfaces reload guidance when ended with newer_client_active", async () => {
    const s = setup();
    await s.store.start();
    await s.connect();
    await s.receive({
      type: "ended",
      reason: "Replaced",
      detail: "newer_client_active",
    });
    expect(s.store.state.endReason).toBe("opened-elsewhere");
    expect(s.store.state.endDetail).toBe("newer_client_active");
    expect(s.notify).toHaveBeenLastCalledWith(
      expect.stringContaining("Reload this tab to update it"),
      "error",
    );
  });

  it("ends when the vault is deleted, but not when another one is", async () => {
    const s = setup();
    await s.store.start();
    await s.connect();
    s.startSwitch("b");
    vaultEventBus.emit({ type: "VAULT_DELETED", vaultId: "c" });
    expect(s.store.isActive).toBe(true);
    vaultEventBus.emit({ type: "VAULT_DELETED", vaultId: "a" });
    expect(s.store.state.endReason).toBe("vault-deleted");
    expect(s.posts).toEqual(["/pair", "/revoke"]);
  });
});
