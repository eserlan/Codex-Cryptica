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

function setup(tabStorage = memory(), openVault = "a") {
  let open = openVault;
  const sockets: {
    sent: Record<string, unknown>[];
    onmessage: ((event: { data: unknown }) => void) | null;
  }[] = [];
  const posts: string[] = [];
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
    notify: vi.fn(),
    tabStorage,
    deviceStorage: memory(),
    prove: async () => ({ turnstile: "token" }),
  });
  const receive = async (message: object) => {
    sockets.at(-1)!.onmessage!({ data: JSON.stringify(message) });
    await tick();
  };
  return {
    store,
    posts,
    tabStorage,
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
