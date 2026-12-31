import {
  InMemoryTransferSessionStore,
  type BridgeDependencies,
  type BridgeState,
  type SavedShare,
} from "chat-bridge-engine";
import { describe, expect, it, vi } from "vitest";
import {
  CHAT_BRIDGE_ACCEPTED_KEY,
  CHAT_BRIDGE_BACKGROUND_CHOICE_KEY as CHOICE,
  CHAT_BRIDGE_DIRECT_IMAGE_CHOICE_KEY as DIRECT_IMAGE_CHOICE,
  CHAT_BRIDGE_OLD_PASSWORD_KEY as OLD_PASSWORD,
  CHAT_BRIDGE_SHARE_KEY as SHARE,
} from "#lib/config/chat-bridge.js";
import { ChatBridgeBackground } from "#lib/services/chat-bridge-background.js";
import { computeImageRevision, VaultGraphAnalysisLimitError } from "schema";
import { ChatBridgeStore, createVaultNoteSource } from "./chat-bridge.svelte";

const OFF: BridgeState = {
  status: "off",
  grant: null,
  pairingCode: null,
  codeExpiresAt: null,
  client: null,
  endReason: null,
};
const grant = { vaultId: "a", expiresAt: 1 };

function memory(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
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
const share = {
  key: "k",
  grant: { vaultId: "a", expiresAt: 1 },
  pairingCode: "c",
  codeExpiresAt: 1,
};

function setup({
  tabStorage = memory(),
  deviceStorage = memory(),
  allowed = true,
  tabVisible = true,
  background: answers = {} as object,
} = {}) {
  let hide = () => {};
  const fake = {
    isSupported: true,
    isAllowed: true,
    turnOn: vi.fn(async (): Promise<"blocked" | "unavailable" | null> => null),
    askPermission: vi.fn(async () => {}),
    renew: vi.fn(async () => {}),
    load: vi.fn(async () => null),
    forget: vi.fn(async () => {}),
    refreshAddress: vi.fn(async () => {}),
    findAbandoned: vi.fn(async () => null),
    hold: vi.fn(() => unsubscribe),
    vaultDeleted: vi.fn(async () => {}),
    ...answers,
  };
  // A real service is used as it is.
  const background =
    answers instanceof ChatBridgeBackground
      ? (answers as unknown as typeof fake)
      : fake;
  const changes = { start: vi.fn(), settle: vi.fn(async () => {}) };
  let remember = (_: SavedShare | null) => {};
  let wake = () => {};
  let ready = () => {};
  let connectElsewhere = () => {};
  let change = (_: BridgeState) => {};
  let opening = (_: string) => {};
  let loaded = () => {};
  let deleted = (_: string) => {};
  const unsubscribe = vi.fn();
  const notify = vi.fn();
  const notifyEdit = vi.fn();
  const writeLabels = vi.fn();
  const writeAliases = vi.fn();
  const writeMove = vi.fn();
  const write = vi.fn();
  const create = vi.fn();
  let commits: BridgeDependencies;
  const bridge = {
    state: OFF,
    start: vi.fn(async () => {}),
    disconnect: vi.fn(),
    checkVault: vi.fn(),
    vaultReady: vi.fn(),
    vaultDeleted: vi.fn(),
    resume: vi.fn(),
    reconnect: vi.fn(),
    revokeDirectImageTransfer: vi.fn(),
    revokeOutboundImageExport: vi.fn(),
  };
  const store = new ChatBridgeStore({
    source: {
      activeVaultId: () => "a",
      findNotes: async () => [],
      connectionsOf: () => [],
      readNote: async () => null,
    },
    createBridge: (deps: BridgeDependencies) => {
      change = deps.onChange!;
      remember = deps.remember!;
      commits = deps;
      return bridge;
    },
    onVaultOpening: (listener) => {
      opening = listener;
      return unsubscribe;
    },
    onVaultLoaded: (listener) => {
      loaded = listener;
      return unsubscribe;
    },
    onVaultDeleted: (listener) => {
      deleted = listener;
      return () => {};
    },
    onWake: (listener) => {
      wake = listener;
      return unsubscribe;
    },
    whenVaultReady: (listener) => {
      ready = listener;
      return unsubscribe;
    },
    onHide: (listener) => {
      hide = listener;
      return unsubscribe;
    },
    onConnectedElsewhere: (listener) => {
      connectElsewhere = listener;
      return unsubscribe;
    },
    background,
    changes,
    defaultVisibility: () => "hidden",
    isTabVisible: () => tabVisible,
    isAllowed: () => allowed,
    notify,
    notifyEdit,
    writeLabels,
    writeAliases,
    writeMove,
    write,
    create,
    tabStorage,
    deviceStorage,
    prove: async () => ({ turnstile: "token" }),
  });
  const become = (next: Partial<BridgeState>) => change({ ...OFF, ...next });
  return {
    store,
    bridge,
    notify,
    notifyEdit,
    writeLabels,
    writeAliases,
    writeMove,
    write,
    create,
    commits: commits!,
    unsubscribe,
    become,
    tabStorage,
    deviceStorage,
    remember: (saved: SavedShare | null) => remember(saved),
    background,
    changes,
    hide: () => hide(),
    wake: () => wake(),
    vaultReady: () => ready(),
    connectElsewhere: () => connectElsewhere(),
    open: (id: string) => opening(id),
    loaded: () => loaded(),
    deleted: (id: string) => deleted(id),
  };
}

describe("ChatBridgeStore", () => {
  it("says who can read the vault once a client pairs, and only once", async () => {
    const { store, become, notify } = setup();
    await store.start();
    become({ status: "waiting-for-client", grant });
    expect(notify).not.toHaveBeenCalled();
    become({ status: "paired", grant, client: "ChatGPT" });
    become({ status: "paired", grant, client: "ChatGPT" });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      "ChatGPT can now read this vault.",
      "info",
    );
    expect(store.isActive).toBe(true);
  });

  it("saves what waits before the chat app gets an answer", async () => {
    const { commits, changes } = setup();
    expect(changes.settle).not.toHaveBeenCalled();
    await commits.beforeReply!();
    expect(changes.settle).toHaveBeenCalledOnce();
  });

  it("reports saved edits apart from notices that must always show", async () => {
    const {
      notify,
      notifyEdit,
      writeLabels,
      writeMove,
      write,
      create,
      commits,
    } = setup();
    const before = { title: "Harbour" } as never;
    writeLabels.mockResolvedValueOnce({ status: "conflict" });
    await commits.commitLabels!(before, {} as never, () => true);
    writeMove.mockResolvedValueOnce({
      status: "saved",
      id: "harbour",
      oldParentId: "ashford",
      newParentId: "ashford",
    });
    await commits.commitMove!(before, {} as never, () => true);
    expect(notifyEdit).not.toHaveBeenCalled();

    writeLabels.mockResolvedValueOnce({ status: "saved" });
    await commits.commitLabels!(before, {} as never, () => true);
    writeMove.mockResolvedValueOnce({
      status: "saved",
      id: "harbour",
      oldParentId: "ashford",
      newParentId: "winebridge",
    });
    await commits.commitMove!(before, {} as never, () => true);
    write.mockResolvedValueOnce("saved");
    await commits.commitNote!(before, {} as never, () => true);
    create.mockResolvedValueOnce({ status: "saved" });
    await commits.createRecord!(
      { name: "create_entity", title: "Pier" } as never,
      () => true,
    );
    expect(notifyEdit.mock.calls).toEqual([
      ["ChatGPT updated labels on Harbour."],
      ["ChatGPT moved Harbour."],
      ["ChatGPT saved changes to Harbour."],
      ["ChatGPT created Pier."],
    ]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("names the chat app that is connected, also after it has ended", async () => {
    const s = setup();
    await s.store.start();
    s.remember(share);
    s.become({ status: "paired", grant, client: "Claude" });
    s.write.mockResolvedValueOnce("saved");
    await s.commits.commitNote!(
      { title: "Harbour" } as never,
      {} as never,
      () => true,
    );
    expect(s.notifyEdit).toHaveBeenCalledWith(
      "Claude saved changes to Harbour.",
    );
    s.become({ status: "ended", endReason: "expired" });
    expect(s.notify).toHaveBeenLastCalledWith(
      "Claude was disconnected because the connection was not used.",
      "error",
    );
  });

  it("credits a save to the app that asked, when another connects meanwhile", async () => {
    const s = setup();
    await s.store.start();
    s.become({ status: "paired", grant, client: "ChatGPT" });
    const before = { title: "Harbour" } as never;
    let finish = (_: string) => {};
    s.write.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const saving = s.commits.commitNote!(before, {} as never, () => true);
    s.become({ status: "paired", grant, client: "Claude" });
    finish("saved");
    await saving;
    expect(s.notifyEdit).toHaveBeenCalledWith(
      "ChatGPT saved changes to Harbour.",
    );
  });

  it("knows the name after a reload, before the relay answers", () => {
    const s = setup();
    s.remember({ ...share, client: "Claude" });
    expect(s.store.clientName).toBe("Claude");
  });

  it("gives way to a newer connection in another tab", async () => {
    const s = setup();
    await s.store.start();
    s.connectElsewhere();
    expect(s.bridge.disconnect).not.toHaveBeenCalled();
    s.become({ status: "paired", grant, client: "ChatGPT" });
    s.connectElsewhere();
    expect(s.bridge.disconnect).toHaveBeenCalledOnce();
    expect(s.notify).toHaveBeenLastCalledWith(
      expect.stringContaining("ChatGPT was disconnected here"),
      "info",
    );
  });

  it("starts saving stored changes along with a share", async () => {
    const { store, changes } = setup();
    expect(changes.start).not.toHaveBeenCalled();
    await store.start();
    expect(changes.start).toHaveBeenCalledOnce();
  });

  it("passes on vault changes, and says when they pause ChatGPT", async () => {
    const s = setup();
    await s.store.start();
    s.remember(share);
    s.open("b");
    expect(s.bridge.checkVault).toHaveBeenCalledWith("b");
    const paired = { status: "paired", grant, client: "ChatGPT" } as const;
    s.become(paired);
    s.notify.mockClear();
    s.become({ ...paired, paused: true });
    s.become({ ...paired, paused: true });
    expect(s.notify).toHaveBeenCalledOnce();
    expect(s.notify.mock.calls[0][0]).toMatch(/paused while another vault/);
    expect(s.store.isActive).toBe(true);
    expect(s.unsubscribe).not.toHaveBeenCalled();

    s.loaded();
    expect(s.bridge.vaultReady).toHaveBeenCalledOnce();
    s.become(paired);
    expect(s.notify).toHaveBeenLastCalledWith(
      "ChatGPT can use this vault again.",
      "info",
    );
  });

  it("does not say that ChatGPT can read a vault while paused", async () => {
    const { store, become, notify } = setup();
    await store.start();
    // Nobody has connected yet, so a pause is no news either.
    become({ status: "waiting-for-client", grant });
    become({ status: "waiting-for-client", grant, paused: true });
    // A reload in another vault: paused from the first moment.
    become({ status: "reconnecting", grant, paused: true });
    become({ status: "paired", grant, client: "ChatGPT", paused: true });
    expect(notify).not.toHaveBeenCalled();
  });

  it("tells the service worker about a pause", async () => {
    const s = setup({ background: { load: vi.fn(async () => share) } });
    await s.store.start();
    s.remember(share);
    await vi.waitFor(() => expect(s.store.background.isOn).toBe(true));
    s.become({ status: "paired", grant, client: "ChatGPT" });
    s.background.renew.mockClear();
    s.become({ status: "paired", grant, client: "ChatGPT", paused: true });
    expect(s.background.renew).toHaveBeenLastCalledWith(
      expect.objectContaining({ key: share.key, paused: true }),
      "hidden",
    );
    s.become({ status: "paired", grant, client: "ChatGPT" });
    expect(s.background.renew).toHaveBeenLastCalledWith(share, "hidden");
  });

  it("ends a share when its vault is deleted, even one this tab never held", () => {
    const { store, bridge, background, deleted } = setup();
    store.resume();
    deleted("a");
    expect(bridge.vaultDeleted).toHaveBeenCalledWith("a");
    expect(background.vaultDeleted).toHaveBeenCalledWith("a");
  });

  it("does not announce the same client again after a drop", async () => {
    const { store, bridge, become, notify, wake } = setup();
    await store.start();
    become({ status: "paired", grant, client: "ChatGPT" });
    become({ status: "reconnecting", grant, client: "ChatGPT" });
    expect(store.isActive).toBe(true);
    wake();
    expect(bridge.reconnect).toHaveBeenCalled();
    become({ status: "paired", grant, client: "ChatGPT" });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("proves itself to the relay, and forgets the old trial password", async () => {
    const deviceStorage = memory({ [OLD_PASSWORD]: "secret" });
    const { store, bridge } = setup({ deviceStorage });
    expect(deviceStorage.getItem(OLD_PASSWORD)).toBeNull();
    await store.start();
    const [prove] = bridge.start.mock.calls[0] as unknown as [
      () => Promise<unknown>,
    ];
    expect(await prove()).toEqual({ turnstile: "token" });
  });

  it("resumes this tab's share once the vault is ready", () => {
    const first = setup();
    first.remember(share);
    const { store, bridge, vaultReady } = setup(first);
    store.resume();
    expect(bridge.resume).not.toHaveBeenCalled();
    vaultReady();
    expect(bridge.resume).toHaveBeenCalledWith(share);
    expect(bridge.disconnect).not.toHaveBeenCalled();

    first.remember(null);
    expect(first.tabStorage.getItem(SHARE)).toBeNull();
  });

  it("resumes nothing without a valid share, and ends one that is not allowed", () => {
    for (const saved of ["{", "null", '{"key":"k"}']) {
      const { store, bridge, vaultReady } = setup({
        tabStorage: memory({ [SHARE]: saved }),
      });
      store.resume();
      vaultReady();
      expect(bridge.resume).not.toHaveBeenCalled();
    }
    const off = setup({
      tabStorage: memory({ [SHARE]: JSON.stringify(share) }),
      allowed: false,
    });
    off.store.resume();
    off.vaultReady();
    expect(off.bridge.disconnect).toHaveBeenCalled();
  });

  it("stays quiet when the user disconnects or the start fails", async () => {
    const { store, become, notify } = setup();
    await store.start();
    become({ status: "connecting" });
    become({ status: "ended", endReason: "refused" });
    become({ status: "waiting-for-client", grant });
    become({ status: "ended", endReason: "disconnected" });
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("background answers", () => {
  const settled = () => new Promise((resolve) => setTimeout(resolve));
  const running = async (options = {}) => {
    const all = setup(options);
    await all.store.start();
    all.remember(share);
    all.become({ status: "paired", grant, client: "ChatGPT" });
    await settled();
    return all;
  };

  it("turns on by itself after Allow, once the user has answered", async () => {
    let answer = () => {};
    const askPermission = vi.fn(
      () => new Promise<void>((resolve) => (answer = resolve)),
    );
    const { store, bridge, background } = await running({
      background: { askPermission },
    });
    // While the click still counts, so before anything else.
    expect(askPermission.mock.invocationCallOrder[0]).toBeLessThan(
      bridge.start.mock.invocationCallOrder[0],
    );
    expect(background.turnOn).not.toHaveBeenCalled();
    answer();
    await settled();
    expect(background.turnOn).toHaveBeenCalledExactlyOnceWith(
      share,
      "hidden",
      expect.any(Function),
    );
    expect(store.background).toMatchObject({ isOn: true, isBusy: false });
  });

  it("does not turn on when the share ended while the browser asked", async () => {
    let answer = () => {};
    const { background, become } = await running({
      background: {
        askPermission: () => new Promise<void>((done) => (answer = done)),
      },
    });
    become({ status: "ended", endReason: "disconnected" });
    answer();
    await settled();
    expect(background.turnOn).not.toHaveBeenCalled();
  });

  it("connects without it when the user refuses notifications", async () => {
    const { store, bridge, background } = await running({
      background: {
        isAllowed: false,
        askPermission: async () => {
          throw new Error("refused");
        },
      },
    });
    expect(bridge.start).toHaveBeenCalledOnce();
    expect(background.turnOn).not.toHaveBeenCalled();
    expect(store.background).toMatchObject({ isOn: false, isBusy: false });
  });

  it("says why it could not turn on, and stays off", async () => {
    const { store, deviceStorage } = await running({
      background: { turnOn: async () => "blocked" },
    });
    await store.turnOnBackground();
    expect(store.background).toMatchObject({ isOn: false, failure: "blocked" });
    expect(deviceStorage.getItem(CHOICE)).toBeNull();
  });

  it("does nothing without a running share", async () => {
    const { store, background } = setup();
    await store.turnOnBackground();
    expect(background.turnOn).not.toHaveBeenCalled();
  });

  it("repeats the choice for a new share, but never asks unprompted", async () => {
    const chosen = () => memory({ [CHOICE]: "on" });
    const again = await running({ deviceStorage: chosen() });
    expect(again.store.background.isOn).toBe(true);
    const revoked = await running({
      deviceStorage: chosen(),
      background: { isAllowed: false },
    });
    expect(revoked.background.turnOn).not.toHaveBeenCalled();
    expect(revoked.store.background.isOn).toBe(false);
  });

  it("registers for wake-ups again on load and on waking, only while on", async () => {
    const off = await running({
      background: { isAllowed: false },
    });
    off.wake();
    expect(off.background.refreshAddress).not.toHaveBeenCalled();

    const refreshAddress = vi.fn(async () => {
      throw new Error("offline");
    });
    const on = await running({
      background: { load: async () => share, refreshAddress },
    });
    expect(refreshAddress).toHaveBeenCalledExactlyOnceWith("k");
    on.wake();
    expect(refreshAddress).toHaveBeenCalledTimes(2);
    expect(on.store.background.isOn).toBe(true);
  });

  it("stores the share again when the page is hidden, only while on", async () => {
    const { store, background, hide } = await running({
      background: { isAllowed: false },
    });
    hide();
    expect(background.renew).not.toHaveBeenCalled();
    await store.turnOnBackground();
    hide();
    expect(background.renew).toHaveBeenCalledWith(share, "hidden");
  });

  it("keeps a renewed share, here and for the worker, without starting over", async () => {
    const renewed = { ...share, grant: { ...grant, expiresAt: 2 } };
    const { store, background, remember, tabStorage } = await running({
      background: { isAllowed: false },
    });
    remember(renewed);
    expect(JSON.parse(tabStorage.getItem(SHARE)!)).toEqual(renewed);
    expect(background.renew).not.toHaveBeenCalled();
    await store.turnOnBackground();
    remember(renewed);
    expect(store.background.isOn).toBe(true);
    expect(background.renew).toHaveBeenCalledWith(renewed, "hidden");
  });

  it("forgets the share when it ends, but not when another tab has it", async () => {
    const ended = await running({ background: { load: async () => share } });
    expect(ended.store.background.isOn).toBe(true);
    ended.become({ status: "ended", endReason: "disconnected" });
    expect(ended.background.forget).toHaveBeenCalledWith("k");
    expect(ended.store.background.isOn).toBe(false);

    const moved = await running();
    moved.become({ status: "ended", endReason: "opened-elsewhere" });
    expect(moved.background.forget).not.toHaveBeenCalled();
  });

  describe("one background connection per browser", () => {
    const other = { ...share, key: "other" };
    const chosen = () => memory({ [CHOICE]: "on" });
    /** A tab that comes back with the share it held before. */
    const resumed = async (load: () => Promise<typeof share | null>) => {
      const all = setup({
        deviceStorage: chosen(),
        background: { load: vi.fn(load) },
      });
      all.store.resume();
      all.vaultReady();
      all.remember(share);
      await settled();
      return all;
    };

    it("leaves the slot to a newer share when an older tab is resumed", async () => {
      const { store, background } = await resumed(async () => other);
      expect(background.turnOn).not.toHaveBeenCalled();
      expect(store.background.isOn).toBe(false);
      await store.turnOnBackground();
      expect(background.turnOn).toHaveBeenCalledOnce();
      expect(store.background.isOn).toBe(true);
    });

    it("stays off for a resumed share when the slot cannot be read", async () => {
      const { store, background } = await resumed(async () => {
        throw new Error("no database");
      });
      expect(background.turnOn).not.toHaveBeenCalled();
      expect(store.background.isOn).toBe(false);
    });

    it("turns on again for a resumed share when the slot is empty", async () => {
      const { store } = await resumed(async () => null);
      expect(store.background.isOn).toBe(true);
    });

    it("turns on again only for the share that Allow covered", async () => {
      const deviceStorage = memory();
      const first = setup({ deviceStorage });
      first.remember(share);
      first.store.acceptAll();
      for (const [saved, isOn] of [
        [share, true],
        [other, false],
      ] as const) {
        const tab = setup({ deviceStorage });
        tab.remember(saved);
        await settled();
        expect(tab.store.background.isOn).toBe(isOn);
      }
    });

    it("lets a newly started share take the slot", async () => {
      const { store, background } = await running({
        deviceStorage: chosen(),
        background: { load: async () => other },
      });
      expect(background.turnOn).toHaveBeenCalledOnce();
      expect(store.background.isOn).toBe(true);
    });

    it("never takes the slot back by hiding or renewing an older tab", async () => {
      const rows = new Map<string, any>();
      const real = new ChatBridgeBackground({
        table: {
          get: async (key: string) => rows.get(key),
          put: async (row: any) => void rows.set(row.key, row),
          delete: async (key: string) => void rows.delete(key),
          update: async (key: string, change: (row: any) => unknown) => {
            const row = structuredClone(rows.get(key));
            if (row && change(row) !== false) rows.set(key, row);
            return row ? 1 : 0;
          },
        } as never,
        fetch: async () => new Response("key"),
        notifications: {
          permission: "granted",
          requestPermission: async () => "granted",
        },
        worker: async () =>
          ({
            pushManager: { subscribe: async () => ({ endpoint: "x" }) },
          }) as never,
        openChannel: () => ({
          onmessage: null,
          postMessage: () => {},
          close: () => {},
        }),
      });
      const { store, hide, remember } = await running({ background: real });
      await store.turnOnBackground();
      await real.turnOn(other, "visible", () => true);

      hide();
      remember({ ...share, grant: { ...grant, expiresAt: 2 } });
      await settled();
      expect((await real.load())?.key).toBe("other");
    });

    it("says that the connection was ended from elsewhere", async () => {
      const { background, become, notify } = await running();
      become({ status: "ended", endReason: "ended-elsewhere" });
      expect(notify).toHaveBeenLastCalledWith(
        "ChatGPT was disconnected from another tab or a notification.",
        "error",
      );
      // Removes its own share only, so a newer one stays.
      expect(background.forget).toHaveBeenCalledExactlyOnceWith("k");
    });
  });

  it("leaves the key that a new tab starts from, until the share ends", async () => {
    const deviceStorage = memory();
    const { store, remember, become } = setup({ deviceStorage });
    remember(share);
    expect(deviceStorage.getItem(CHAT_BRIDGE_ACCEPTED_KEY)).toBeNull();
    store.acceptAll();
    // initializeGlobalListeners() resumes only when it finds this one.
    expect(deviceStorage.getItem(CHAT_BRIDGE_ACCEPTED_KEY)).toBe(share.key);
    become({ status: "ended", endReason: "disconnected" });
    expect(deviceStorage.getItem(CHAT_BRIDGE_ACCEPTED_KEY)).toBeNull();
  });

  it("picks up a share that outlived its page", async () => {
    const found = { background: { findAbandoned: async () => share } };
    const { store, bridge, vaultReady } = setup(found);
    store.resume();
    vaultReady();
    await settled();
    expect(bridge.resume).toHaveBeenCalledWith(share);

    const off = setup({ ...found, allowed: false });
    off.store.resume();
    off.vaultReady();
    await settled();
    expect(off.bridge.disconnect).toHaveBeenCalled();

    const left = setup(found);
    left.store.resume()();
    left.vaultReady();
    await settled();
    expect(left.bridge.resume).not.toHaveBeenCalled();
  });

  it("does not enable or renew background answers when sharing is not allowed", async () => {
    const off = await running({
      allowed: false,
      deviceStorage: memory({ [CHOICE]: "on" }),
      background: { load: async () => share },
    });
    expect(off.background.turnOn).not.toHaveBeenCalled();
    expect(off.background.refreshAddress).not.toHaveBeenCalled();
    await off.store.turnOnBackground();
    expect(off.background.turnOn).not.toHaveBeenCalled();
    off.hide();
    expect(off.background.renew).not.toHaveBeenCalled();
  });
});

describe("createVaultNoteSource", () => {
  const entity = {
    id: "1",
    title: "Voice",
    type: "note",
    content: "Body",
    lore: "GM secret",
  };
  const other = (id: string, extra = {}) => ({
    id,
    title: id.toUpperCase(),
    type: "character",
    ...extra,
  });
  const entities = {
    "1": {
      ...entity,
      parent: "book",
      connections: [
        { target: "friend", type: "friendly", label: "Editor" },
        { target: "friend", type: "enemy", hidden: true },
        { target: "deleted", type: "neutral" },
      ],
    },
    book: other("book"),
    friend: other("friend"),
    spy: other("spy", {
      labels: ["hidden"],
      connections: [{ target: "1", type: "neutral" }],
    }),
    page: other("page", { parent: "1" }),
  };
  const notes = (isGuest = false) => ({
    activeVaultId: "a",
    isGuest,
    defaultVisibility: "visible" as const,
    entities: entities as never,
    allEntities: Object.values(entities) as never,
    readFullEntity: vi.fn(async (id: string) =>
      id === "1" ? (entity as never) : null,
    ),
  });

  it("returns the entry with its GM lore, or null when it is gone", async () => {
    const source = createVaultNoteSource(notes(), () => false);
    expect(await source.readNote("1")).toEqual({
      id: "1",
      title: "Voice",
      type: "note",
      aliases: [],
      labels: [],
      parentId: null,
      content: "Body",
      lore: "GM secret",
      hidden: false,
      hasImage: false,
      imageCount: 0,
    });
    expect(await source.readNote("2")).toBeNull();

    const childVault = notes();
    childVault.readFullEntity = vi.fn(async (id: string) =>
      id === "1" ? ({ ...entity, parent: "Ashford" } as never) : null,
    );
    expect(
      (await createVaultNoteSource(childVault, () => false).readNote("1"))
        ?.parentId,
    ).toBe("ashford");
  });

  it("normalises mixed-case duplicate labels in readNote and aggregates listLabels", async () => {
    const vault = notes();
    const tagged = {
      ...entity,
      labels: ["  Publishing ", "publishing", "World-Building"],
    };
    vault.readFullEntity = vi.fn(async (id: string) =>
      id === "1" ? (tagged as never) : null,
    );
    vault.allEntities = [
      { id: "1", labels: ["  Publishing ", "publishing", "World-Building"] },
      { id: "2", labels: ["publishing", "hidden"] },
      { id: "3", labels: ["Draft-Only"], status: "draft" },
    ] as never;

    const source = createVaultNoteSource(vault, () => false);
    expect((await source.readNote("1"))?.labels).toEqual([
      "publishing",
      "world-building",
    ]);
    expect(await source.listLabels?.()).toEqual([
      { label: "publishing", count: 2, hiddenCount: 1 },
      { label: "draft-only", count: 1, hiddenCount: 1 },
      { label: "hidden", count: 1, hiddenCount: 1 },
      { label: "world-building", count: 1, hiddenCount: 0 },
    ]);

    const hiddenVault = { ...vault, defaultVisibility: "hidden" as const };
    expect(
      await createVaultNoteSource(hiddenVault, () => false).listLabels?.(),
    ).toEqual([
      { label: "publishing", count: 2, hiddenCount: 2 },
      { label: "draft-only", count: 1, hiddenCount: 1 },
      { label: "hidden", count: 1, hiddenCount: 1 },
      { label: "world-building", count: 1, hiddenCount: 1 },
    ]);
  });

  it("lists links both ways, nesting included, and skips deleted entries", () => {
    const source = createVaultNoteSource(notes(), () => false);
    const seen = source
      .connectionsOf("1")
      .map((link) => [
        link.direction,
        link.relation,
        link.title,
        link.label,
        link.hidden,
      ]);
    expect(seen).toEqual([
      ["to", "is inside", "BOOK", undefined, false],
      ["to", "friendly", "FRIEND", "Editor", false],
      ["to", "enemy", "FRIEND", undefined, true],
      ["from", "neutral", "SPY", undefined, true],
      ["from", "is inside", "PAGE", undefined, false],
    ]);
    expect(source.connectionsOf("unknown")).toEqual([]);
  });

  it("marks entries as secret when the vault hides them by default", async () => {
    const vault = { ...notes(), defaultVisibility: "hidden" as const };
    const source = createVaultNoteSource(vault, () => false);
    expect((await source.readNote("1"))?.hidden).toBe(true);
    expect(source.connectionsOf("1").every((link) => link.hidden)).toBe(true);
  });

  it("searches the vault's index, drafts included", async () => {
    const search = { search: vi.fn(async () => [{ id: "1" }] as never) };
    const source = createVaultNoteSource(notes(), () => false, search);
    expect(await source.findNotes("voice", 30)).toEqual(["1"]);
    expect(search.search).toHaveBeenCalledWith("voice", {
      limit: 30,
      includeDrafts: true,
    });
  });

  it("returns normalised metadata and hidden flags from listNotes without OPFS reads", async () => {
    const vault = notes();
    vault.allEntities = [
      {
        id: "1",
        title: "Voice",
        type: "note",
        labels: ["  Publishing ", "publishing", "World-Building"],
      },
      {
        id: "2",
        title: "Spy",
        type: "character",
        labels: ["hidden", "Royalty"],
      },
      {
        id: "3",
        title: "Secret Draft",
        type: "location",
        labels: ["Draft-Only"],
        status: "draft",
      },
    ] as never;

    const source = createVaultNoteSource(vault, () => false);
    expect(await source.listNotes?.()).toEqual([
      {
        id: "1",
        title: "Voice",
        type: "note",
        labels: ["publishing", "world-building"],
        aliases: [],
        hidden: false,
        textLoaded: false,
      },
      {
        id: "2",
        title: "Spy",
        type: "character",
        labels: ["hidden", "royalty"],
        aliases: [],
        hidden: true,
        textLoaded: false,
      },
      {
        id: "3",
        title: "Secret Draft",
        type: "location",
        labels: ["draft-only"],
        aliases: [],
        hidden: true,
        status: "draft",
        textLoaded: false,
      },
    ]);
    expect(vault.readFullEntity).not.toHaveBeenCalled();

    vault.allEntities = [
      {
        id: "warm-lore",
        title: "Warm Lore",
        type: "location",
        labels: [],
        tags: ["legacy"],
        summary: "",
        contentPreview: "Secret lore leaked into preview",
        content: "Secret lore leaked into preview",
        lore: undefined,
        contentLoaded: false,
        image: "silhouette:tower",
        parent: "citadel",
        connections: [{ target: "citadel", type: "part_of" }],
      },
      {
        id: "hydrated",
        title: "Hydrated Note",
        type: "note",
        labels: ["ready"],
        content: "Public body",
        lore: "GM lore",
        contentLoaded: true,
      },
    ] as never;

    expect(await source.listNotes?.()).toEqual([
      {
        id: "warm-lore",
        title: "Warm Lore",
        type: "location",
        labels: [],
        aliases: [],
        hidden: false,
        tags: ["legacy"],
        summary: "",
        contentPreview: "Secret lore leaked into preview",
        textLoaded: false,
        image: "silhouette:tower",
        parent: "citadel",
        connections: [{ target: "citadel", type: "part_of" }],
      },
      {
        id: "hydrated",
        title: "Hydrated Note",
        type: "note",
        labels: ["ready"],
        aliases: [],
        hidden: false,
        content: "Public body",
        lore: "GM lore",
        textLoaded: true,
      },
    ]);
    expect(vault.readFullEntity).not.toHaveBeenCalled();

    const bodyless = await source.listNotes?.({ includeBodies: false });
    expect(bodyless).toEqual([
      {
        id: "warm-lore",
        title: "Warm Lore",
        type: "location",
        labels: [],
        aliases: [],
        hidden: false,
        tags: ["legacy"],
        summary: "",
        contentPreview: "Secret lore leaked into preview",
        textLoaded: false,
        image: "silhouette:tower",
        parent: "citadel",
        connections: [{ target: "citadel", type: "part_of" }],
      },
      {
        id: "hydrated",
        title: "Hydrated Note",
        type: "note",
        labels: ["ready"],
        aliases: [],
        hidden: false,
        hasDescription: true,
        textLoaded: true,
      },
    ]);
    for (const s of bodyless ?? []) {
      expect(Object.hasOwn(s, "content")).toBe(false);
      expect(Object.hasOwn(s, "lore")).toBe(false);
    }

    const hiddenVault = { ...vault, defaultVisibility: "hidden" as const };
    expect(
      (
        await createVaultNoteSource(hiddenVault, () => false).listNotes?.()
      )?.every((item) => item.hidden),
    ).toBe(true);
  });

  it("offers nothing to guests or while AI is turned off", async () => {
    const guestSource = createVaultNoteSource(notes(true), () => false);
    expect(guestSource.activeVaultId()).toBeNull();
    expect(await guestSource.listLabels?.()).toEqual([]);
    expect(await guestSource.listNotes?.()).toEqual([]);
    const vault = notes();
    const search = { search: vi.fn() };
    const off = createVaultNoteSource(vault, () => true, search);
    expect(await off.readNote("1")).toBeNull();
    expect(await off.findNotes("voice", 5)).toEqual([]);
    expect(off.connectionsOf("1")).toEqual([]);
    expect(await off.listLabels?.()).toEqual([]);
    expect(await off.listNotes?.()).toEqual([]);
    expect(await off.readEntityImages?.("1")).toBeNull();
    expect(search.search).not.toHaveBeenCalled();
    expect(vault.readFullEntity).not.toHaveBeenCalled();
  });

  it("stops listNotes early when maxExamined is exceeded without reading past-limit entries", async () => {
    const rawEntities: Array<Record<string, unknown>> = [
      { id: "1", title: "One", type: "note" },
      { id: "2", title: "Two", type: "note" },
      { id: "3", title: "Three", type: "note" },
    ];
    let trapAccessed = false;
    rawEntities.length += 1;
    Object.defineProperty(rawEntities, 3, {
      enumerable: true,
      get() {
        trapAccessed = true;
        return { id: "4", title: "Trap", type: "note" };
      },
    });

    const vault = notes();
    vault.allEntities = rawEntities as never;
    const source = createVaultNoteSource(vault, () => false);

    await expect(source.listNotes?.({ maxExamined: 3 })).rejects.toMatchObject({
      name: "VaultGraphAnalysisLimitError",
      errorCode: "vault_too_large",
      resource: "entities",
      actual: 4,
      limit: 3,
    });
    try {
      await source.listNotes?.({ maxExamined: 3 });
      expect.unreachable("Should have thrown VaultGraphAnalysisLimitError");
    } catch (err) {
      expect(err).toBeInstanceOf(VaultGraphAnalysisLimitError);
    }
    expect(trapAccessed).toBe(false);

    // Exact boundary succeeds when count <= maxExamined
    vault.allEntities = rawEntities.slice(0, 3) as never;
    const summaries = await source.listNotes?.({ maxExamined: 3 });
    expect(summaries?.map((s) => s.id)).toEqual(["1", "2", "3"]);
  });

  it("exposes image counts in readNote and safe image discovery source via readEntityImages", async () => {
    const vault = notes();
    const tavern = {
      id: "tavern",
      title: "The Crooked Copper",
      type: "location",
      content: "A rainy dockside tavern.",
      lore: "",
      image: "images/tavern_ext.webp",
      images: [
        {
          id: "img_ext",
          image: "images/tavern_ext.webp",
          role: "exterior",
          visibility: "visible",
          createdAt: 10,
          updatedAt: 20,
        },
        {
          id: "img_cellar",
          image: "images/tavern_cellar.webp",
          role: "floorplan",
          visibility: "hidden",
          createdAt: 11,
          updatedAt: 21,
        },
      ],
    };
    vault.readFullEntity = vi.fn(async (id: string) =>
      id === "tavern" ? (tavern as never) : null,
    );

    const source = createVaultNoteSource(vault, () => false);
    const note = await source.readNote("tavern");
    expect(note).toMatchObject({
      hasImage: true,
      imageCount: 2,
      hiddenImageCount: 1,
    });

    const imgSource = await source.readEntityImages?.("tavern");
    expect(imgSource).toMatchObject({
      id: "tavern",
      type: "location",
      image: "images/tavern_ext.webp",
      hidden: false,
    });
    expect(await computeImageRevision(imgSource!)).toBe(
      await computeImageRevision(tavern as never),
    );
    expect(await source.readEntityImages?.("missing")).toBeNull();
    expect(
      await createVaultNoteSource(notes(true), () => false).readEntityImages?.(
        "tavern",
      ),
    ).toBeNull();
  });

  it("enforces options.maxBytes on createVaultNoteSource.readNote for cached and loaded entities", async () => {
    const vault = notes();
    vault.entities = {
      ...vault.entities,
      cachedBig: {
        id: "cachedBig",
        title: "Cached Big",
        type: "note",
        content: "a".repeat(200),
        lore: "",
        contentLoaded: true,
      },
      warmBig: {
        id: "warmBig",
        title: "Warm Big",
        type: "note",
        contentLoaded: false,
      },
    } as never;
    vault.readFullEntity = vi.fn(async (id: string) =>
      id === "warmBig"
        ? ({
            id: "warmBig",
            title: "Warm Big",
            type: "note",
            content: "b".repeat(120),
            lore: "c".repeat(30),
            contentLoaded: true,
          } as never)
        : null,
    );

    const source = createVaultNoteSource(vault, () => false);
    await expect(
      source.readNote("cachedBig", { maxBytes: 100 }),
    ).rejects.toBeInstanceOf(VaultGraphAnalysisLimitError);
    expect(vault.readFullEntity).not.toHaveBeenCalled();

    await expect(
      source.readNote("warmBig", { maxBytes: 100 }),
    ).rejects.toMatchObject({
      name: "VaultGraphAnalysisLimitError",
      errorCode: "vault_too_large",
      resource: "entities",
      actual: 150,
      limit: 100,
    });
    expect(vault.readFullEntity).toHaveBeenCalledWith("warmBig", {
      maxBytes: 100,
    });

    const preReadError = new VaultGraphAnalysisLimitError("entities", 512, 100);
    vault.readFullEntity = vi.fn(async () => {
      throw preReadError;
    });
    await expect(source.readNote("warmBig", { maxBytes: 100 })).rejects.toBe(
      preReadError,
    );
    expect(vault.readFullEntity).toHaveBeenCalledWith("warmBig", {
      maxBytes: 100,
    });

    // Multi-byte UTF-8: 30 emoji -> UTF-16 .length=60 (<= 100), UTF-8 byteLength=120 (> 100).
    const utf8Vault = notes();
    utf8Vault.entities = {
      ...utf8Vault.entities,
      emojiCached: {
        id: "emojiCached",
        title: "Emoji Cached",
        type: "note",
        content: "😀".repeat(30),
        lore: "",
        contentLoaded: true,
      },
    } as never;
    const utf8Source = createVaultNoteSource(utf8Vault, () => false);
    await expect(
      utf8Source.readNote("emojiCached", { maxBytes: 100 }),
    ).rejects.toMatchObject({
      name: "VaultGraphAnalysisLimitError",
      actual: 120,
      limit: 100,
    });
  });
});

describe("ChatBridgeStore image transfers (#6593)", () => {
  function makeValidPng(width = 640, height = 480): Blob {
    const buf = new Uint8Array(32);
    buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const view = new DataView(buf.buffer);
    view.setUint32(8, 13, false);
    buf.set([0x49, 0x48, 0x44, 0x52], 12);
    view.setUint32(16, width, false);
    view.setUint32(20, height, false);
    return new Blob([buf], { type: "image/png" });
  }

  it("opens handoff UI on request, validates locally, cancels, and purges on vault switch", async () => {
    const openTransferDialog = vi.fn();
    const closeTransferDialog = vi.fn();
    const notify = vi.fn();
    const transfers = new InMemoryTransferSessionStore();
    let bridgeDeps: BridgeDependencies | undefined;
    let onVaultOpening = (_id: string) => {};
    let onBridgeChange = (_state: BridgeState) => {};
    let remember = (_s: SavedShare | null) => {};

    const store = new ChatBridgeStore({
      source: {
        activeVaultId: () => "a",
        findNotes: async () => [],
        connectionsOf: () => [],
        readNote: async () => null,
      },
      transfers,
      appOrigin: "https://staging.codexcryptica.com",
      openTransferDialog,
      closeTransferDialog,
      notify,
      verifyPreparedImage: async () => ({ ok: true }),
      createBridge: (deps) => {
        bridgeDeps = deps;
        onBridgeChange = deps.onChange!;
        remember = deps.remember!;
        return {
          state: OFF,
          start: vi.fn(async () => {}),
          resume: vi.fn(),
          reconnect: vi.fn(),
          disconnect: vi.fn(),
          checkVault: vi.fn(),
          vaultReady: vi.fn(),
          vaultDeleted: vi.fn(),
          revokeDirectImageTransfer: vi.fn(),
          revokeOutboundImageExport: vi.fn(),
        };
      },
      onVaultOpening: (listener) => {
        onVaultOpening = listener;
        return () => {};
      },
      onWake: () => () => {},
      onHide: () => () => {},
      whenVaultReady: () => () => {},
      background: {
        isSupported: false,
        isAllowed: false,
        turnOn: vi.fn(async () => null),
        askPermission: vi.fn(async () => {}),
        renew: vi.fn(async () => {}),
        load: vi.fn(async () => null),
        refreshAddress: vi.fn(async () => {}),
        forget: vi.fn(async () => {}),
        findAbandoned: vi.fn(async () => null),
        hold: vi.fn(() => () => {}),
      },
      changes: { start: vi.fn() },
      defaultVisibility: () => "hidden",
      isAllowed: () => true,
      notifyEdit: vi.fn(),
      write: vi.fn(),
      writeLabels: vi.fn(),
      writeAliases: vi.fn(),
      create: vi.fn(),
      tabStorage: memory(),
      deviceStorage: memory(),
    });

    await store.start();
    remember(share);
    onBridgeChange({ ...OFF, status: "paired", grant, client: "ChatGPT" });

    const created = transfers.create(
      {
        sessionKey: share.key,
        vaultId: "a",
        entityId: "crooked-copper",
        entityTitle: "The Crooked Copper",
        intent: "add",
      },
      Date.now(),
    )!;
    bridgeDeps!.onTransferRequested?.(created);

    expect(openTransferDialog).toHaveBeenCalledWith(created.transferId);
    expect(store.pendingImageTransfers).toHaveLength(1);
    expect(notify).toHaveBeenCalledWith(
      "ChatGPT wants an image for The Crooked Copper.",
      "info",
      expect.objectContaining({ label: "Choose image" }),
    );

    const submitted = await store.submitImageTransferFile(
      created.transferId,
      makeValidPng(1024, 768),
    );
    expect(submitted.ok).toBe(true);
    expect(store.getImageTransfer(created.transferId)?.state).toBe("ready");

    // Switching to another vault purges staged bytes & closes dialog
    onVaultOpening("b");
    expect(store.pendingImageTransfers).toEqual([]);
    expect(closeTransferDialog).toHaveBeenCalled();
    expect(store.getImageTransfer(created.transferId)?.state).toBe("cancelled");
    expect(store.getImageTransfer(created.transferId)?.hasStagedBytes).toBe(
      false,
    );
  });

  it("rejects files whose converted WebP exceeds 5 MiB backup cap", async () => {
    const transfers = new InMemoryTransferSessionStore();
    const store = new ChatBridgeStore({
      source: {
        activeVaultId: () => "a",
        findNotes: async () => [],
        connectionsOf: () => [],
        readNote: async () => null,
      },
      transfers,
      openTransferDialog: vi.fn(),
      closeTransferDialog: vi.fn(),
      notify: vi.fn(),
      verifyPreparedImage: async () => ({
        ok: false,
        errorCode: "converted_exceeds_backup_limit",
        message: "Converted image exceeds the 5 MiB vault backup limit.",
      }),
      createBridge: () => ({
        state: OFF,
        start: vi.fn(async () => {}),
        resume: vi.fn(),
        reconnect: vi.fn(),
        disconnect: vi.fn(),
        checkVault: vi.fn(),
        vaultReady: vi.fn(),
        vaultDeleted: vi.fn(),
        revokeDirectImageTransfer: vi.fn(),
        revokeOutboundImageExport: vi.fn(),
      }),
      onVaultOpening: () => () => {},
      onWake: () => () => {},
      onHide: () => () => {},
      whenVaultReady: () => () => {},
      background: {
        isSupported: false,
        isAllowed: false,
        turnOn: vi.fn(async () => null),
        askPermission: vi.fn(async () => {}),
        renew: vi.fn(async () => {}),
        load: vi.fn(async () => null),
        refreshAddress: vi.fn(async () => {}),
        forget: vi.fn(async () => {}),
        findAbandoned: vi.fn(async () => null),
        hold: vi.fn(() => () => {}),
      },
      changes: { start: vi.fn() },
      defaultVisibility: () => "hidden",
      isAllowed: () => true,
      notifyEdit: vi.fn(),
      write: vi.fn(),
      writeLabels: vi.fn(),
      writeAliases: vi.fn(),
      create: vi.fn(),
      tabStorage: memory(),
      deviceStorage: memory(),
    });

    const created = transfers.create(
      {
        sessionKey: share.key,
        vaultId: "a",
        entityId: "crooked-copper",
        intent: "add",
      },
      Date.now(),
    )!;

    const result = await store.submitImageTransferFile(
      created.transferId,
      makeValidPng(2000, 2000),
    );
    expect(result).toEqual({
      ok: false,
      errorCode: "converted_exceeds_backup_limit",
      message: "Converted image exceeds the 5 MiB vault backup limit.",
    });
    expect(store.getImageTransfer(created.transferId)?.state).toBe("failed");
  });

  it("rejects oversized files before reading bytes into memory and defers adoption until share is ready", async () => {
    const transfers = new InMemoryTransferSessionStore();
    const saveChanges = vi.fn(async () => {});
    let remember = (_s: SavedShare | null) => {};
    let activeVerify = 0;
    let maxConcurrentVerify = 0;

    const store = new ChatBridgeStore({
      source: {
        activeVaultId: () => "a",
        findNotes: async () => [],
        connectionsOf: () => [],
        readNote: async () => null,
      },
      transfers,
      openTransferDialog: vi.fn(),
      closeTransferDialog: vi.fn(),
      notify: vi.fn(),
      verifyPreparedImage: async () => {
        activeVerify += 1;
        maxConcurrentVerify = Math.max(maxConcurrentVerify, activeVerify);
        await new Promise((r) => setTimeout(r, 15));
        activeVerify -= 1;
        return { ok: true };
      },
      createBridge: (deps) => {
        remember = deps.remember!;
        return {
          state: OFF,
          start: vi.fn(async () => {}),
          resume: vi.fn(),
          reconnect: vi.fn(),
          disconnect: vi.fn(),
          checkVault: vi.fn(),
          vaultReady: vi.fn(),
          vaultDeleted: vi.fn(),
          revokeDirectImageTransfer: vi.fn(),
          revokeOutboundImageExport: vi.fn(),
        };
      },
      onVaultOpening: () => () => {},
      onWake: () => () => {},
      onHide: () => () => {},
      whenVaultReady: () => () => {},
      background: {
        isSupported: false,
        isAllowed: false,
        turnOn: vi.fn(async () => null),
        askPermission: vi.fn(async () => {}),
        renew: vi.fn(async () => {}),
        load: vi.fn(async () => null),
        refreshAddress: vi.fn(async () => {}),
        forget: vi.fn(async () => {}),
        findAbandoned: vi.fn(async () => null),
        hold: vi.fn(() => () => {}),
      },
      changes: { start: vi.fn(), save: saveChanges },
      defaultVisibility: () => "hidden",
      isAllowed: () => true,
      notifyEdit: vi.fn(),
      write: vi.fn(),
      writeLabels: vi.fn(),
      writeAliases: vi.fn(),
      create: vi.fn(),
      tabStorage: memory(),
      deviceStorage: memory(),
    });

    const pendingChange = {
      kind: "image-transfer" as const,
      requestId: "req-adopt-1",
      payload: JSON.stringify({
        entityId: "crooked-copper",
        intent: "add",
        requestId: "req-adopt-1",
      }),
      title: "The Crooked Copper",
      transferId: "tr_bg_1",
      expiresAt: Date.now() + 60_000,
      command: {
        name: "request_image_transfer" as const,
        requestId: "req-adopt-1",
        entityId: "crooked-copper",
        intent: "add" as const,
      },
    };

    // Before share is established, adoptPendingTransfer returns false so StoredChange stays queued
    expect(store.adoptPendingTransfer(pendingChange)).toBe(false);

    // Establishing share triggers immediate save() retry and allows adoption
    remember(share);
    expect(saveChanges).toHaveBeenCalledTimes(1);
    expect(store.adoptPendingTransfer(pendingChange)).toBe(true);
    expect(store.getImageTransfer("tr_bg_1")?.state).toBe("awaiting_upload");

    // Oversized Blob is rejected without calling arrayBuffer()
    const oversizedBlob = {
      size: 11 * 1024 * 1024,
      arrayBuffer: vi.fn(async () => new ArrayBuffer(0)),
    } as unknown as Blob;
    const oversizedRes = await store.submitImageTransferFile(
      "tr_bg_1",
      oversizedBlob,
    );
    expect(oversizedRes).toMatchObject({
      ok: false,
      errorCode: "too_large",
    });
    expect(oversizedBlob.arrayBuffer).not.toHaveBeenCalled();

    // Concurrent verifyPreparedImage calls are serialized
    const t2 = transfers.create(
      {
        sessionKey: share.key,
        vaultId: "a",
        entityId: "crooked-copper",
        intent: "add",
      },
      Date.now(),
    )!;
    const t3 = transfers.create(
      {
        sessionKey: share.key,
        vaultId: "a",
        entityId: "crooked-copper",
        intent: "add",
      },
      Date.now(),
    )!;
    await Promise.all([
      store.submitImageTransferFile(t2.transferId, makeValidPng(64, 64)),
      store.submitImageTransferFile(t3.transferId, makeValidPng(64, 64)),
    ]);
    expect(maxConcurrentVerify).toBe(1);
  });

  it("includes no images until the user agreed, and remembers that they did", () => {
    const deviceStorage = memory();
    const { store, commits, notify, remember, become } = setup({
      deviceStorage,
    });
    remember(share);
    const allowed = () => [
      (commits.allowDirectImageTransfer as () => boolean)(),
      (commits.allowOutboundImageExport as () => boolean)(),
    ];
    expect(store.includesImages).toBe(false);
    expect(allowed()).toEqual([false, false]);
    commits.onTransferReady?.({
      transferId: "tr_late",
      sessionKey: "k",
      vaultId: "a",
      entityId: "crooked-copper",
      entityTitle: "The Crooked Copper",
      intent: "add",
      state: "ready",
      createdAt: 0,
      expiresAt: 1000,
      hasStagedBytes: true,
    });
    expect(notify).not.toHaveBeenCalled();

    store.acceptAll();
    expect(store.includesImages).toBe(true);
    expect(allowed()).toEqual([true, true]);
    const reloaded = (saved: SavedShare) => {
      const tab = setup({ deviceStorage, background: { isAllowed: false } });
      tab.remember(saved);
      return tab.store.includesImages;
    };
    expect(reloaded(share)).toBe(true);
    // An older share in another tab was never allowed to use images.
    expect(reloaded({ ...share, key: "older" })).toBe(false);
    become({ status: "ended", endReason: "disconnected" });
    expect(allowed()).toEqual([false, false]);
    expect(reloaded(share)).toBe(false);

    // Somebody who had agreed to one way only has not agreed to the other.
    const restored = setup({
      deviceStorage: memory({ [DIRECT_IMAGE_CHOICE]: "on" }),
      tabVisible: false,
    });
    expect(restored.store.includesImages).toBe(false);
    expect((restored.commits.allowDirectImageTransfer as () => boolean)()).toBe(
      true,
    );
    expect((restored.commits.allowOutboundImageExport as () => boolean)()).toBe(
      false,
    );
    expect(restored.commits.isForeground?.()).toBe(false);
  });

  it("stops images while AI is off, and when the user disconnects", () => {
    const deviceStorage = memory();
    let allowed = true;
    const all = setup({ deviceStorage });
    const allowStore = (() => {
      let open = (_id: string) => {};
      let remember = (_s: SavedShare | null) => {};
      let commits!: BridgeDependencies;
      const bridge = {
        state: OFF,
        start: vi.fn(async () => {}),
        disconnect: vi.fn(),
        checkVault: vi.fn(),
        vaultReady: vi.fn(),
        vaultDeleted: vi.fn(),
        resume: vi.fn(),
        reconnect: vi.fn(),
        revokeDirectImageTransfer: vi.fn(),
        revokeOutboundImageExport: vi.fn(),
      };
      const store = new ChatBridgeStore({
        source: {
          activeVaultId: () => "a",
          findNotes: async () => [],
          connectionsOf: () => [],
          readNote: async () => null,
        },
        createBridge: (deps) => {
          commits = deps;
          remember = deps.remember!;
          return bridge;
        },
        onVaultOpening: (listener) => {
          open = listener;
          return () => {};
        },
        onWake: () => () => {},
        onHide: () => () => {},
        whenVaultReady: () => () => {},
        background: all.background,
        changes: { start: vi.fn() },
        defaultVisibility: () => "hidden",
        isAllowed: () => allowed,
        notify: vi.fn(),
        notifyEdit: vi.fn(),
        openTransferDialog: vi.fn(),
        closeTransferDialog: vi.fn(),
        write: vi.fn(),
        writeLabels: vi.fn(),
        writeAliases: vi.fn(),
        create: vi.fn(),
        tabStorage: memory(),
        deviceStorage,
      });
      return {
        store,
        bridge,
        commits,
        open: (id: string) => open(id),
        remember,
      };
    })();

    expect(allowStore.commits.readEntityImageForExport).toBeTypeOf("function");
    expect(allowStore.commits.encodePreviewImage).toBeTypeOf("function");
    allowStore.remember(share);
    allowStore.store.acceptAll();
    expect(
      (allowStore.commits.allowOutboundImageExport as () => boolean)(),
    ).toBe(true);

    allowed = false;
    expect(
      (allowStore.commits.allowOutboundImageExport as () => boolean)(),
    ).toBe(false);
    allowed = true;
    expect(
      (allowStore.commits.allowOutboundImageExport as () => boolean)(),
    ).toBe(true);

    // On a vault switch the bridge does this itself, as part of the pause
    void allowStore.store.start();
    allowStore.remember(share);
    allowStore.open("b");
    expect(allowStore.bridge.checkVault).toHaveBeenCalledWith("b");

    // Disconnect revokes outbound export
    allowStore.store.disconnect();
    expect(allowStore.bridge.revokeOutboundImageExport).toHaveBeenCalledTimes(
      1,
    );
    expect(allowStore.bridge.disconnect).toHaveBeenCalledTimes(1);
  });

  it("exposes selectedVaultId and selects InactiveVaultAccessProvider vs active-only stub based on multi-vault flag", async () => {
    let multiVault = false;
    let commits!: BridgeDependencies;
    let onChange!: (state: BridgeState) => void;
    const store = new ChatBridgeStore({
      source: {
        activeVaultId: () => "vault-a",
        findNotes: async () => [],
        connectionsOf: () => [],
        readNote: async () => null,
      },
      createBridge: (deps) => {
        commits = deps;
        onChange = deps.onChange!;
        return {
          state: OFF,
          start: vi.fn(async () => {}),
          disconnect: vi.fn(),
          checkVault: vi.fn(),
          vaultReady: vi.fn(),
          vaultDeleted: vi.fn(),
          resume: vi.fn(),
          reconnect: vi.fn(),
          revokeDirectImageTransfer: vi.fn(),
          revokeOutboundImageExport: vi.fn(),
        };
      },
      onVaultOpening: () => () => {},
      onVaultLoaded: () => () => {},
      onVaultDeleted: () => () => {},
      onWake: () => () => {},
      onHide: () => () => {},
      whenVaultReady: () => () => {},
      background: {
        isSupported: true,
        isAllowed: true,
        turnOn: vi.fn(async () => null),
        askPermission: vi.fn(async () => {}),
        renew: vi.fn(async () => {}),
        load: vi.fn(async () => null),
        forget: vi.fn(async () => {}),
        refreshAddress: vi.fn(async () => {}),
        findAbandoned: vi.fn(async () => null),
        hold: vi.fn(() => () => {}),
        vaultDeleted: vi.fn(async () => {}),
      },
      changes: { start: vi.fn() },
      defaultVisibility: () => "hidden",
      isAllowed: () => true,
      isMultiVaultEnabled: () => multiVault,
      notify: vi.fn(),
      notifyEdit: vi.fn(),
      openTransferDialog: vi.fn(),
      closeTransferDialog: vi.fn(),
      write: vi.fn(),
      writeLabels: vi.fn(),
      writeAliases: vi.fn(),
      writeMove: vi.fn(),
      writeEntityImage: () => ({
        prepareEntity: vi.fn(),
        commitAdd: vi.fn(),
      }),
      undoEntityImage: vi.fn(),
      create: vi.fn(),
      tabStorage: memory(),
      deviceStorage: memory(),
      prove: async () => ({ turnstile: "token" }),
    });

    expect(store.selectedVaultId).toBeUndefined();
    onChange({ ...OFF, status: "paired", selectedVaultId: "vault-b" });
    expect(store.selectedVaultId).toBe("vault-b");

    // When multi-vault is off, falls back to createActiveOnlyVaultAccessProvider.
    expect(await commits.vaultAccess!.getAvailability("vault-b")).toEqual({
      vaultId: "vault-b",
      displayName: null,
      availability: "unavailable",
      reason: "inactive_vault_access_disabled",
    });

    // When multi-vault is on, delegates to InactiveVaultAccessProvider.
    multiVault = true;
    expect(await store.getVaultAvailability("vault-b")).toEqual({
      vaultId: "vault-b",
      displayName: null,
      availability: "unavailable",
      reason: "No active grant for this vault.",
    });
  });

  it("says when a map image was set, and offers Undo for a replaced one", async () => {
    let bridgeDeps: any;
    const notifyEdit = vi.fn();
    const undoMapImage = vi.fn(async () => true);
    const undo = { mapId: "m" };
    const saved = { entityTitle: "Mill", undo: null as object | null };
    let allowed = true;
    new ChatBridgeStore({
      source: { activeVaultId: () => "vault-a" },
      createBridge: (deps: unknown) => {
        bridgeDeps = deps;
        return { state: OFF };
      },
      onVaultOpening: vi.fn(),
      onVaultLoaded: vi.fn(),
      isAllowed: () => allowed,
      notifyEdit,
      undoMapImage,
      writeMapImage:
        (onSaved: (info: unknown) => void) =>
        async (_edit: unknown, current: () => boolean) => {
          if (!current()) return { ok: false };
          onSaved(saved);
          return { ok: true };
        },
      writeEntityImage: () => ({ prepareEntity: vi.fn(), commitAdd: vi.fn() }),
      changes: {},
      tabStorage: memory(),
      deviceStorage: memory(),
    } as never);
    const commit = () =>
      bridgeDeps.commitEntityImage.commitMapImage({}, () => true, vi.fn());

    await commit();
    expect(notifyEdit.mock.calls[0][0]).toContain("added a map for Mill.");
    expect(notifyEdit.mock.calls[0][1]).toBeUndefined();

    saved.undo = undo;
    await commit();
    expect(notifyEdit.mock.calls[1][0]).toContain(
      "replaced the map image for Mill.",
    );
    expect(notifyEdit.mock.calls[1][1].label).toBe("Undo");
    notifyEdit.mock.calls[1][1].run();
    expect(undoMapImage).toHaveBeenCalledWith(undo);

    allowed = false;
    expect(await commit()).toEqual({ ok: false });
    expect(notifyEdit).toHaveBeenCalledTimes(2);
  });
});
