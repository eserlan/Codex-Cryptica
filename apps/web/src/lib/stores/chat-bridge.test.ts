import type { BridgeDependencies, BridgeState } from "chat-bridge-engine";
import { describe, expect, it, vi } from "vitest";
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

function setup() {
  let change = (_: BridgeState) => {};
  let opening = (_: string) => {};
  const unsubscribe = vi.fn();
  const notify = vi.fn();
  const bridge = {
    state: OFF,
    start: vi.fn(async () => {}),
    disconnect: vi.fn(),
    checkVault: vi.fn(),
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
      return bridge;
    },
    onVaultOpening: (listener) => {
      opening = listener;
      return unsubscribe;
    },
    notify,
  });
  const become = (next: Partial<BridgeState>) => change({ ...OFF, ...next });
  return {
    store,
    bridge,
    notify,
    unsubscribe,
    become,
    open: (id: string) => opening(id),
  };
}

describe("ChatBridgeStore", () => {
  it("says who can read the vault once a client pairs, and only once", async () => {
    const { store, become, notify } = setup();
    await store.start("password");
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

  it("passes on vault changes while sharing, and warns when they end it", async () => {
    const { store, bridge, become, open, notify, unsubscribe } = setup();
    await store.start("password");
    open("b");
    expect(bridge.checkVault).toHaveBeenCalledWith("b");
    become({ status: "waiting-for-client", grant });
    become({ status: "ended", endReason: "vault-changed" });
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining("changed vault"),
      "error",
    );
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(store.isActive).toBe(false);
  });

  it("stays quiet when the user disconnects or the start fails", async () => {
    const { store, become, notify } = setup();
    await store.start("wrong");
    become({ status: "connecting" });
    become({ status: "ended", endReason: "refused" });
    become({ status: "waiting-for-client", grant });
    become({ status: "ended", endReason: "disconnected" });
    expect(notify).not.toHaveBeenCalled();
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
      content: "Body",
      lore: "GM secret",
      hidden: false,
    });
    expect(await source.readNote("2")).toBeNull();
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

  it("offers nothing to guests or while AI is turned off", async () => {
    expect(
      createVaultNoteSource(notes(true), () => false).activeVaultId(),
    ).toBeNull();
    const vault = notes();
    const search = { search: vi.fn() };
    const off = createVaultNoteSource(vault, () => true, search);
    expect(await off.readNote("1")).toBeNull();
    expect(await off.findNotes("voice", 5)).toEqual([]);
    expect(off.connectionsOf("1")).toEqual([]);
    expect(search.search).not.toHaveBeenCalled();
    expect(vault.readFullEntity).not.toHaveBeenCalled();
  });
});
