import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InMemoryTransferSessionStore,
  type BridgeState,
  type SavedShare,
  type TransferSessionRecord,
  type ValidatedImageMeta,
} from "chat-bridge-engine";
import { CHAT_BRIDGE_ACCEPTED_KEY } from "#lib/config/chat-bridge.js";
import { convertToWebP } from "#lib/utils/image-processing.js";
import { createChatBridgeDefaults } from "./chat-bridge-defaults.svelte";
import {
  createChatBridgeVaultAccess,
  getAuthorisedVaultIds,
} from "./chat-bridge-access";
import { ChatBridgeBackgroundSharing } from "./chat-bridge-background-sharing.svelte";
import { createChatBridgeCommits } from "./chat-bridge-commits";
import { ChatBridgeConsent } from "./chat-bridge-consent";
import {
  defaultVerifyPreparedImage,
  runSerializedVerify,
} from "./chat-bridge-image-preparation";
import { endMessage } from "./chat-bridge-messages";
import { createVaultNoteSource } from "./chat-bridge-note-source";
import { ChatBridgeTransfers } from "./chat-bridge-transfers";
import type { ChatBridgeStoreDependencies } from "./chat-bridge-types";
import { entityEditingRegistry } from "./entity-editing-registry";
import { vault } from "./vault.svelte";

vi.mock("#lib/utils/image-processing.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#lib/utils/image-processing.js")>()),
  convertToWebP: vi.fn(),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const share: SavedShare = {
  key: "connection.secret",
  grant: { vaultId: "a", expiresAt: 100 },
  pairingCode: "code",
  codeExpiresAt: 100,
};
const off: BridgeState = {
  status: "off",
  grant: null,
  pairingCode: null,
  codeExpiresAt: null,
  client: null,
  endReason: null,
};
function memory() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
    key: () => null,
    get length() {
      return values.size;
    },
  };
}
function dependencies(
  overrides: Partial<ChatBridgeStoreDependencies> = {},
): ChatBridgeStoreDependencies {
  return {
    ...createChatBridgeDefaults(),
    deviceStorage: memory(),
    tabStorage: memory(),
    isAllowed: () => true,
    source: {
      activeVaultId: () => "a",
      findNotes: async () => [],
      readNote: async () => null,
      connectionsOf: () => [],
    },
    notify: vi.fn(),
    notifyEdit: vi.fn(),
    ...overrides,
  };
}

describe("browser defaults and connection messages", () => {
  it("wakes only for visible transitions or persisted pageshow and removes all wake listeners", () => {
    const deps = dependencies();
    const wake = vi.fn();
    const stop = deps.onWake(wake);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    const nonPersisted = new Event("pageshow");
    Object.defineProperty(nonPersisted, "persisted", { value: false });
    window.dispatchEvent(nonPersisted);
    expect(wake).not.toHaveBeenCalled();

    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("resume"));
    const persisted = new Event("pageshow");
    Object.defineProperty(persisted, "persisted", { value: true });
    window.dispatchEvent(persisted);
    expect(wake).toHaveBeenCalledTimes(4);

    stop();
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("resume"));
    window.dispatchEvent(persisted);
    expect(wake).toHaveBeenCalledTimes(4);
  });
  it("calls hide listeners only while hidden and releases them", () => {
    const hide = vi.fn();
    const stop = dependencies().onHide(hide);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(hide).not.toHaveBeenCalled();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(hide).toHaveBeenCalledOnce();
    stop();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(hide).toHaveBeenCalledOnce();
  });
  it("notifies onVaultLoaded for both VAULT_SWITCHED and SYNC_COMPLETE", async () => {
    const { vaultEventBus } = await import("./vault/events.svelte");
    const loaded = vi.fn();
    const stop = dependencies().onVaultLoaded(loaded);
    vaultEventBus.emit({ type: "SYNC_COMPLETE", vaultId: "a" });
    vaultEventBus.emit({ type: "VAULT_SWITCHED", vaultId: "b" });
    expect(loaded.mock.calls).toEqual([["a"], ["b"]]);
    stop();
    vaultEventBus.reset(false);
  });
  it("formats client-specific endings and surfaces newer_client_active reload guidance", () => {
    expect(endMessage("expired", "Claude")).toBe(
      "Claude was disconnected because the connection was not used.",
    );
    expect(endMessage("unverified", "Claude")).toContain(
      "Allow challenges.cloudflare.com",
    );
    expect(endMessage("opened-elsewhere", "ChatGPT")).toBe(
      "Another tab took over the ChatGPT connection.",
    );
    expect(
      endMessage("opened-elsewhere", "ChatGPT", "newer_client_active"),
    ).toBe(
      "Another tab with a newer version of Codex Cryptica took over the ChatGPT connection. Reload this tab to update it; you do not need to connect again.",
    );
  });
});

describe("consent history", () => {
  it("keeps ten recent unique shares and removes the key when empty", () => {
    const deps = dependencies();
    const consent = new ChatBridgeConsent(deps);
    for (let i = 0; i < 11; i++) consent.accept(`key${i}`);
    expect(consent.includes("key0")).toBe(false);
    consent.accept("key1");
    expect(
      deps.deviceStorage.getItem(CHAT_BRIDGE_ACCEPTED_KEY)?.split(" "),
    ).toHaveLength(10);
    for (let i = 1; i < 11; i++) consent.forget(`key${i}`);
    expect(deps.deviceStorage.getItem(CHAT_BRIDGE_ACCEPTED_KEY)).toBeNull();
  });
  it("records scoped consent and tolerates a failed grant write", async () => {
    const record = vi.fn().mockRejectedValue(new Error("storage unavailable"));
    const deps = dependencies();
    deps.grantsStore = { ...deps.grantsStore!, recordPairedConnection: record };
    new ChatBridgeConsent(deps).record(share, null, {
      scope: "read",
      clientName: "Claude",
      consentVersion: 2,
    });
    await Promise.resolve();
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionKey: share.key,
        vaultId: "a",
        clientName: "Claude",
        scope: "read",
        imagesConsented: true,
        consentVersion: 2,
      }),
    );
  });
});

describe("vault access", () => {
  it("keeps an explicit provider and falls back to the paired vault without query support", () => {
    const provider = { getAvailability: vi.fn(), openScopedSource: vi.fn() };
    const deps = dependencies({
      vaultAccess: provider,
      grantsStore: undefined,
      isMultiVaultEnabled: () => true,
    });
    expect(createChatBridgeVaultAccess(deps, () => share)).toBe(provider);
    expect(getAuthorisedVaultIds(deps, share)).toEqual(["a"]);
    expect(getAuthorisedVaultIds(deps, null)).toEqual([]);
  });
  it("filters inactive grants and refuses a corrupt query-capable registry", () => {
    const deps = dependencies({ isMultiVaultEnabled: () => true });
    const grantsForConnection = vi
      .fn()
      .mockReturnValue([{ vaultId: "a" }, { vaultId: "b" }]);
    deps.grantsStore = {
      ...deps.grantsStore!,
      registry: { connections: { connection: {} } } as NonNullable<
        NonNullable<ChatBridgeStoreDependencies["grantsStore"]>["registry"]
      >,
      grantsForConnection,
      isGrantActive: (grant) => grant.vaultId === "b",
      corrupt: false,
    };
    expect(getAuthorisedVaultIds(deps, share)).toEqual(["b"]);
    deps.grantsStore.corrupt = true;
    expect(getAuthorisedVaultIds(deps, share)).toEqual([]);
  });
  it("uses active-only access without opening an inactive vault", async () => {
    const access = createChatBridgeVaultAccess(
      dependencies({ isMultiVaultEnabled: () => false }),
      () => share,
    );
    expect(await access.getAvailability("b")).toMatchObject({
      availability: "unavailable",
    });
  });
});

describe("write callbacks", () => {
  it("captures the writing client across a save and checks permission at commit time", async () => {
    let client = "Claude";
    let allowed = true;
    let finish!: (value: "saved") => void;
    const write = vi.fn((_before, _edit, current) => {
      expect(current()).toBe(true);
      return new Promise<"saved">((resolve) => {
        finish = resolve;
      });
    });
    const deps = dependencies({ write, isAllowed: () => allowed });
    const commits = createChatBridgeCommits(deps, () => client);
    const before = { title: "Harbour" } as Parameters<
      NonNullable<typeof commits.commitNote>
    >[0];
    const edit = {} as Parameters<NonNullable<typeof commits.commitNote>>[1];
    const result = commits.commitNote!(before, edit, () => true);
    client = "ChatGPT";
    allowed = false;
    expect(write.mock.calls[0][2]()).toBe(false);
    finish("saved");
    await result;
    expect(deps.notifyEdit).toHaveBeenCalledWith(
      "Claude saved changes to Harbour.",
    );
  });
  it("stops a relationship change when permission ends during it", async () => {
    let allowed = true;
    const writeRelationship = vi.fn(async (_command, current) => {
      expect(current()).toBe(true);
      allowed = false;
      return { status: current() ? "saved" : "unavailable" } as never;
    });
    const deps = dependencies({ writeRelationship, isAllowed: () => allowed });
    const commits = createChatBridgeCommits(deps, () => "Claude");
    expect(await commits.commitRelationship!({} as never, () => true)).toEqual({
      status: "unavailable",
    });
    expect(deps.notifyEdit).not.toHaveBeenCalled();
  });
  it("leaves an entry alone that is open in an editor", async () => {
    vi.spyOn(vault, "activeVaultId", "get").mockReturnValue("a");
    vi.spyOn(vault, "isInitialized", "get").mockReturnValue(true);
    vi.spyOn(vault, "isGuest", "get").mockReturnValue(false);
    vi.spyOn(vault, "entities", "get").mockReturnValue({ king: {} } as never);
    const release = entityEditingRegistry.begin("king");
    const command = { sourceId: "king", targetId: "duke" } as never;
    const { writeRelationship } = createChatBridgeDefaults();
    expect(await writeRelationship(command, () => true)).toEqual({
      status: "editing",
    });
    release();
  });
  it("announces a relationship change only once it is saved", async () => {
    const writeRelationship = vi
      .fn()
      .mockResolvedValueOnce({ status: "conflict" })
      .mockResolvedValue({ status: "saved" });
    const deps = dependencies({ writeRelationship });
    const commits = createChatBridgeCommits(deps, () => "Claude");
    const send = (name: string) =>
      commits.commitRelationship!(
        { name } as Parameters<
          NonNullable<typeof commits.commitRelationship>
        >[0],
        () => true,
      );
    await send("update_relationship");
    expect(deps.notifyEdit).not.toHaveBeenCalled();
    await send("update_relationship");
    await send("delete_relationship");
    expect(vi.mocked(deps.notifyEdit).mock.calls).toEqual([
      ["Claude changed a relationship."],
      ["Claude removed a relationship."],
    ]);
  });
  it("does not announce rejected writes or unchanged moves", async () => {
    const deps = dependencies({
      writeLabels: vi.fn().mockResolvedValue({ status: "conflict" }),
      writeMove: vi.fn().mockResolvedValue({
        status: "saved",
        oldParentId: "a",
        newParentId: "a",
      }),
    });
    const commits = createChatBridgeCommits(deps, () => "Claude");
    const before = { title: "Harbour" } as Parameters<
      NonNullable<typeof commits.commitLabels>
    >[0];
    await commits.commitLabels!(
      before,
      {} as Parameters<NonNullable<typeof commits.commitLabels>>[1],
      () => true,
    );
    await commits.commitMove!(
      before,
      {} as Parameters<NonNullable<typeof commits.commitMove>>[1],
      () => true,
    );
    expect(deps.notifyEdit).not.toHaveBeenCalled();
  });
});

describe("background sharing", () => {
  function setup() {
    const deps = dependencies();
    deps.background = {
      ...deps.background,
      isSupported: true,
      isAllowed: true,
      load: vi.fn().mockResolvedValue(null),
      turnOn: vi.fn().mockResolvedValue(null),
      renew: vi.fn().mockResolvedValue(undefined),
      refreshAddress: vi.fn().mockResolvedValue(undefined),
    };
    let current: SavedShare | null = share;
    const manager = new ChatBridgeBackgroundSharing(deps, {
      share: () => current,
      isAccepted: () => true,
      asked: async () => {},
      bridgeState: () => ({ ...off, paused: true, canWrite: false }),
    });
    return {
      deps,
      manager,
      changeShare: (next: SavedShare | null) => {
        current = next;
      },
    };
  }
  it("restores the matching share with pause and write state", async () => {
    const { deps, manager } = setup();
    vi.mocked(deps.background.load).mockResolvedValue(share);
    await manager.restoreBackground(share, false);
    expect(manager.background.isOn).toBe(true);
    expect(deps.background.turnOn).not.toHaveBeenCalled();
    expect(deps.background.renew).toHaveBeenCalledWith(
      expect.objectContaining({ paused: true, canWrite: false }),
      expect.any(String),
    );
    expect(deps.background.refreshAddress).toHaveBeenCalledWith(share.key);
  });
  it("does not resume a stale share after loading background state", async () => {
    const { deps, manager, changeShare } = setup();
    let resolve!: (value: null) => void;
    vi.mocked(deps.background.load).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const pending = manager.restoreBackground(share, true);
    changeShare(null);
    resolve(null);
    await pending;
    expect(manager.background.isOn).toBe(false);
    expect(deps.background.turnOn).not.toHaveBeenCalled();
  });
  it("reports permission failures without turning background sharing on", async () => {
    const { deps, manager } = setup();
    vi.mocked(deps.background.turnOn).mockRejectedValue(new Error("blocked"));
    await manager.turnOnBackground();
    expect(manager.background).toMatchObject({
      isOn: false,
      isBusy: false,
      failure: "unavailable",
    });
  });
});

describe("image transfers", () => {
  it("opens scoped transfers, cancels them, and refuses a later upload", async () => {
    const deps = dependencies({
      openTransferDialog: vi.fn(),
      closeTransferDialog: vi.fn(),
    });
    const sessions = new InMemoryTransferSessionStore();
    const setPending = vi.fn();
    const manager = new ChatBridgeTransfers(deps, sessions, {
      share: () => share,
      clientName: () => "Claude",
      allowsDirectImages: () => true,
      openImageTransfer: deps.openTransferDialog,
      setPending,
    });
    const transfer = {
      transferId: "transfer",
      requestId: "request",
      sessionKey: share.key,
      vaultId: "a",
      entityId: "note",
      entityTitle: "Harbour",
      state: "awaiting_upload",
      createdAt: Date.now(),
      expiresAt: Date.now() + 60000,
    } as TransferSessionRecord;
    expect(sessions.adopt(transfer, Date.now())).toBeTruthy();
    manager.handleTransferRequested(transfer);
    expect(setPending).toHaveBeenLastCalledWith([
      expect.objectContaining({ transferId: "transfer" }),
    ]);
    expect(deps.openTransferDialog).toHaveBeenCalledWith("transfer");
    manager.cancelImageTransfer("transfer");
    expect(deps.closeTransferDialog).toHaveBeenCalled();
    expect(
      await manager.submitImageTransferFile("transfer", new Blob(["bytes"])),
    ).toMatchObject({ ok: false, errorCode: "unavailable" });
  });
  it("rejects missing uploads and ignores blank handoffs", async () => {
    const deps = dependencies({ openTransferDialog: vi.fn() });
    const manager = new ChatBridgeTransfers(
      deps,
      new InMemoryTransferSessionStore(),
      {
        share: () => null,
        clientName: () => "Claude",
        allowsDirectImages: () => false,
        openImageTransfer: deps.openTransferDialog,
        setPending: vi.fn(),
      },
    );
    manager.handleHandoffParam(" ");
    expect(deps.openTransferDialog).not.toHaveBeenCalled();
    expect(
      await manager.submitImageTransferFile("missing", new Blob(["bytes"])),
    ).toMatchObject({ ok: false, errorCode: "unavailable" });
  });
});

describe("foreground note source", () => {
  it("retains loaded descriptions without bodies and refuses reads with AI disabled", async () => {
    let disabled = false;
    const entry = {
      id: "note",
      title: "Harbour",
      type: "note",
      labels: [],
      aliases: [],
      contentLoaded: true,
      content: "Description",
      lore: "GM lore",
      image: "images/a.webp",
      connections: [],
    };
    const notes = {
      activeVaultId: "a",
      allEntities: [entry],
      defaultVisibility: "visible",
      entities: { note: entry },
      isGuest: false,
      readFullEntity: vi.fn().mockResolvedValue(entry),
    } as unknown as Parameters<typeof createVaultNoteSource>[0];
    const source = createVaultNoteSource(notes, () => disabled);
    expect(await source.listNotes!({ includeBodies: false })).toEqual([
      expect.objectContaining({
        hasDescription: true,
        textLoaded: true,
        image: "images/a.webp",
      }),
    ]);
    expect(
      (await source.listNotes!({ includeBodies: false }))[0],
    ).not.toHaveProperty("lore");
    disabled = true;
    expect(await source.readNote("note")).toBeNull();
    expect(notes.readFullEntity).not.toHaveBeenCalled();
  });
});

describe("image preparation", () => {
  const meta = { mimeType: "image/png" } as ValidatedImageMeta;
  it("serialises verification and recovers the queue after failure", async () => {
    let release!: () => void;
    const order: string[] = [];
    const first = runSerializedVerify(async () => {
      order.push("first");
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      throw new Error("decode");
    });
    const rejected = expect(first).rejects.toThrow("decode");
    const second = runSerializedVerify(async () => {
      order.push("second");
      return 2;
    });
    await Promise.resolve();
    expect(order).toEqual(["first"]);
    release();
    await rejected;
    expect(await second).toBe(2);
  });
  it("converts bytes and normalises an unexpected output MIME type", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn());
    const bytes = new Uint8Array([1, 2, 3]);
    vi.mocked(convertToWebP).mockResolvedValue({
      size: 3,
      type: "image/other",
      arrayBuffer: async () => bytes.buffer,
    } as Blob);
    expect(await defaultVerifyPreparedImage(bytes, meta)).toEqual({
      ok: true,
      prepared: { bytes, mimeType: "image/webp" },
    });
  });
  it("reports decode and converted-size failures", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn());
    vi.mocked(convertToWebP).mockRejectedValue(new Error("decode"));
    expect(
      await defaultVerifyPreparedImage(new Uint8Array([1]), meta),
    ).toMatchObject({ ok: false, errorCode: "decode_failed" });
    vi.mocked(convertToWebP).mockResolvedValue({
      size: 6 * 1024 * 1024,
    } as Blob);
    expect(
      await defaultVerifyPreparedImage(new Uint8Array([1]), meta),
    ).toMatchObject({ ok: false, errorCode: "converted_exceeds_backup_limit" });
  });
});
