import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_CHANGES_PREFIX,
  CHAT_BRIDGE_GRANTS_KEY,
  CHAT_BRIDGE_RECEIPTS_PREFIX,
} from "../config/chat-bridge";
import { handleChatPush } from "../service-worker/chat-answers";
import { cacheService } from "../services/cache.svelte";
import { installFakeWebLocks } from "../../tests/mocks/web-locks";
import { entityDb } from "../utils/entity-db";
import {
  changeIdentityKey,
  revisionOfScoped,
  type StoredChange,
} from "chat-bridge-engine";
import { ChatBridgeChanges } from "./chat-bridge-changes.svelte";
import { vaultCreator } from "./chat-bridge-create";
import { ChatBridgeGrantsStore } from "./chat-bridge-grants.svelte";
import { vaultLabelWriter, vaultMover, vaultWriter } from "./chat-bridge-write";
import { createEntity } from "./vault/entities";

// #6746: the real worker, database, grant store, page and writers. Only the
// relay and the vault's files are made up.
type Entry = ReturnType<typeof createEntity>;

const BATCH = 22;
const STORED = 20;
const KEY = "conn-1.secret";
const TITLES = Array.from({ length: BATCH }, (_, i) => `Person ${i + 1}`);
const memory = (values: Record<string, string> = {}) => ({
  getItem: (key: string) => values[key] ?? null,
  setItem: (key: string, value: string) => void (values[key] = value),
  removeItem: (key: string) => void delete values[key],
});

const people = () => {
  const entities: Record<string, Entry> = {};
  for (const title of TITLES) {
    const entry = createEntity(
      title,
      "character",
      { content: "Old.", lore: "Secret.", labels: ["dwarf", "hidden"] },
      entities,
    );
    entities[entry.id] = entry;
  }
  return entities;
};
const IDS = Object.keys(people());

const put = (key: string, value: unknown) =>
  entityDb.appSettings.put({ key, value, updatedAt: 1 });
const waiting = async (vaultId = "a") =>
  (await entityDb.appSettings.get(CHAT_BRIDGE_CHANGES_PREFIX + vaultId))
    ?.value ?? [];

/** What the service worker answers while the page is asleep. */
async function inBackground(
  changes: { name: string; value: string }[],
  reads: { name: string; value: string }[] = [],
): Promise<any[]> {
  const answers: any[] = [];
  let given = false;
  const id = (command: object, i: number) => ({ id: `${i}`, ...command });
  await handleChatPush({
    showNotification: async () => {},
    fetch: async (url, init) => {
      if (url.endsWith("/take")) {
        const work = given
          ? { reads: [], changes: [] }
          : { reads: reads.map(id), changes: changes.map(id) };
        given = true;
        return Response.json({ ...work, writes: 0 });
      }
      const { text } = Object.fromEntries(init.body as URLSearchParams) as any;
      answers.push(text && JSON.parse(text));
      return new Response(null, { status: 204 });
    },
  });
  return answers;
}

async function storeLabel(id: string, label = "smith") {
  const [{ revision }] = await inBackground(
    [],
    [{ name: "get_entity", value: id }],
  );
  const value = JSON.stringify({
    id,
    revision,
    requestId: `${label}-${id}`,
    add: [label],
  });
  const [answer] = await inBackground([
    { name: "update_entity_labels", value },
  ]);
  expect(answer).toMatchObject({ status: "stored" });
}
const storeBatch = async () => {
  for (const id of IDS.slice(0, STORED)) await storeLabel(id);
};

function openPage(alone = (run: () => Promise<void>) => run()) {
  const entities = people();
  const editing = new Set<string>();
  /** Entries whose file cannot be written. */
  const brokenFiles = new Set<string>();
  const disk: Record<string, Entry> = {};
  const notes = {
    entities,
    activeVaultId: "a" as string | null,
    isInitialized: true,
    isGuest: false,
    status: "idle" as const,
    loadEntityContent: vi.fn(async () => {}),
    isContentVerified: () => true,
    confirmSaved: vi.fn(async (id: string, vaultId: string) => {
      if (brokenFiles.has(id) || notes.activeVaultId !== vaultId) return false;
      disk[id] = structuredClone(entities[id]);
      return true;
    }),
    updateEntity: vi.fn(async (id: string, patch: Partial<Entry>) => {
      Object.assign(entities[id], patch);
      return true;
    }),
    entityStore: { entities, createEntity: vi.fn() },
  };
  const notify = vi.fn();
  const isEditing = (id: string) => editing.has(id);
  const writeLabels = vaultLabelWriter(notes, isEditing);
  const page = new ChatBridgeChanges({
    notes,
    write: vaultWriter(notes, isEditing),
    writeLabels,
    writeMove: vaultMover(notes, isEditing),
    create: vaultCreator(notes, isEditing),
    alone,
    listen: () => () => {},
    notify,
  });
  return {
    page,
    notes,
    entities,
    editing,
    brokenFiles,
    disk,
    notify,
    writeLabels,
  };
}

const smiths = (entities: Record<string, Entry>) =>
  IDS.filter((id) => entities[id]?.labels?.includes("smith"));

const grantStores: ChatBridgeGrantsStore[] = [];
function openGrants() {
  const store = new ChatBridgeGrantsStore({
    tabStorage: memory(),
    deviceStorage: memory(),
    isMultiVaultEnabled: () => false,
    fetch: vi.fn(async () => new Response(null, { status: 204 })),
    subscribeToRegistryChanges: () => () => {},
    notifyRegistryChanged: () => {},
  });
  grantStores.push(store);
  return store;
}
const pair = (
  store: ChatBridgeGrantsStore,
  sessionKey: string,
  scope: "read" | "read_write" = "read_write",
  expiresAt = Date.now() + 60_000,
) =>
  store.recordPairedConnection({
    sessionKey,
    clientId: null,
    clientName: "ChatGPT",
    oauthScopeCeiling: scope,
    expiresAt,
    vaultId: "a",
    scope,
    consentVersion: 1,
    imagesConsented: true,
  });

const share = (canWrite?: boolean) => ({
  key: KEY,
  relayUrl: "https://relay",
  grant: { vaultId: "a", expiresAt: Date.now() + 60_000 },
  defaultVisibility: "visible",
  ...(canWrite === undefined ? {} : { canWrite }),
});

describe("changes answered with stored are never lost (#6746)", () => {
  let restoreLocks: (() => void) | undefined;
  beforeEach(async () => {
    restoreLocks = installFakeWebLocks().restore;
    for (const entry of Object.values(people()))
      await cacheService.set(`a:${entry.id}.md`, 1, entry);
    await put(CHAT_BRIDGE_AI_DISABLED_KEY, false);
    await put(CHAT_BRIDGE_BACKGROUND_KEY, share(true));
  });
  afterEach(async () => {
    restoreLocks?.();
    restoreLocks = undefined;
    for (const store of grantStores.splice(0)) store.dispose();
    await Promise.all(entityDb.tables.map((table) => table.clear()));
  });

  it("saves a batch of 22, of which 20 waited and 2 were live", async () => {
    await pair(openGrants(), KEY);
    await storeBatch();
    const { page, entities, writeLabels, notify } = openPage();
    await page.save();
    for (const id of IDS.slice(STORED)) {
      const { title, content, lore, labels } = entities[id];
      const result = await writeLabels(
        {
          id,
          title,
          content: content ?? "",
          gmOnlyLore: lore ?? "",
          labels: labels ?? [],
          parentId: null,
        },
        { id, revision: "live", requestId: `live-${id}`, add: ["smith"] },
        () => true,
      );
      expect(result.status).toBe("saved");
    }
    expect(smiths(entities)).toEqual(IDS);
    for (const id of IDS) {
      expect(entities[id].labels).toEqual(["dwarf", "hidden", "smith"]);
      expect(entities[id]).toMatchObject({ content: "Old.", lore: "Secret." });
    }
    expect(await waiting()).toEqual([]);
    expect(notify).toHaveBeenCalledOnce();
  });

  it("keeps a change whose file could not be written, on later attempts too", async () => {
    await pair(openGrants(), KEY);
    await storeBatch();
    const { page, brokenFiles, disk, notes, notify } = openPage();
    const last = IDS[STORED - 1];
    brokenFiles.add(last);
    await page.save();
    expect(smiths(notes.entities)).toContain(last);
    expect(Object.keys(disk)).toHaveLength(STORED - 1);
    expect(notify).toHaveBeenCalledWith(
      "Added 19 changes from ChatGPT to your vault.",
      "info",
    );
    // The vault in memory has the label now, which must not count as saved.
    await page.save();
    expect(await waiting()).toMatchObject([{ requestId: `smith-${last}` }]);
    expect((await waiting())[0].problem).toBeUndefined();

    brokenFiles.clear();
    await page.save();
    expect(smiths(disk)).toEqual(IDS.slice(0, STORED));
    expect(await waiting()).toEqual([]);
  });

  it("saves the other entries while one is being edited, then that one in order", async () => {
    await pair(openGrants(), KEY);
    await storeLabel(IDS[0], "smith");
    await storeLabel(IDS[0], "elder");
    await storeLabel(IDS[1]);
    const { page, entities, editing, notes } = openPage();
    editing.add(IDS[0]);
    await page.save();
    expect(smiths(entities)).toEqual([IDS[1]]);
    expect(page.waiting).toBe(2);
    expect(page.problems).toEqual([]);
    expect(page.pending).toHaveLength(2);
    expect(page.pending.every((c) => !c.problem)).toBe(true);

    editing.clear();
    notes.updateEntity.mockClear();
    await page.save();
    expect(entities[IDS[0]].labels).toEqual([
      "dwarf",
      "hidden",
      "smith",
      "elder",
    ]);
    expect(notes.updateEntity).toHaveBeenCalledTimes(2);
    expect([page.waiting, page.pending, await waiting()]).toEqual([0, [], []]);
  });

  it("tries again when another tab was saving", async () => {
    await pair(openGrants(), KEY);
    await storeLabel(IDS[0]);
    let isFree = false;
    const { page, entities } = openPage(async (run) => {
      if (isFree) await run();
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      page.start();
      await page.save();
      expect([smiths(entities), page.waiting]).toEqual([[], 1]);
      isFree = true;
      vi.advanceTimersByTime(15_000);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(smiths(entities)).toEqual([IDS[0]]));
    page.stop();
  });

  describe("before the chat app gets an answer", () => {
    it("saves what waits, also when a run is already under way", async () => {
      await pair(openGrants(), KEY);
      await storeLabel(IDS[0]);
      const { page, entities } = openPage();
      void page.save();
      expect(await page.settle()).toEqual({
        drained: true,
        known: true,
        pendingEntityIds: new Set(),
      });
      expect(smiths(entities)).toEqual([IDS[0]]);
      await storeLabel(IDS[1]);
      expect(await page.settle()).toEqual({
        drained: true,
        known: true,
        pendingEntityIds: new Set(),
      });
      expect(smiths(entities)).toEqual([IDS[0], IDS[1]]);
    });

    it("does not take the lock when nothing waits", async () => {
      const alone = vi.fn(async (run: () => Promise<void>) => run());
      expect(await openPage(alone).page.settle()).toEqual({
        drained: true,
        known: true,
        pendingEntityIds: new Set(),
      });
      expect(alone).not.toHaveBeenCalled();
    });

    it("gives up after a moment, and leaves the change in the queue", async () => {
      await pair(openGrants(), KEY);
      await storeLabel(IDS[0]);
      const { page, entities, notes } = openPage();
      let finish = () => {};
      notes.loadEntityContent.mockReturnValueOnce(
        new Promise<void>((resolve) => (finish = resolve)),
      );
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      let settledResult;
      try {
        const settled = page.settle();
        await vi.waitFor(() =>
          expect(notes.loadEntityContent).toHaveBeenCalled(),
        );
        vi.advanceTimersByTime(2_000);
        settledResult = await settled;
      } finally {
        vi.useRealTimers();
      }
      expect(settledResult).toEqual({
        drained: false,
        known: true,
        pendingEntityIds: new Set([IDS[0]]),
      });
      expect([smiths(entities), await waiting()]).toMatchObject([
        [],
        [{ requestId: `smith-${IDS[0]}` }],
      ]);
      finish();
      await page.save();
      expect(smiths(entities)).toEqual([IDS[0]]);
    });

    it("reports drained: false when another tab holds the lock and drained: true when only held changes remain", async () => {
      await pair(openGrants(), KEY);
      await storeLabel(IDS[0]);
      const { page: busyPage } = openPage(async () => {});
      expect(await busyPage.settle()).toEqual({
        drained: false,
        known: true,
        pendingEntityIds: new Set([IDS[0]]),
      });

      await put(CHAT_BRIDGE_AI_DISABLED_KEY, true);
      const { page: heldPage } = openPage();
      await heldPage.save();
      expect(heldPage.problems).toHaveLength(1);
      expect(await heldPage.settle()).toEqual({
        drained: true,
        known: true,
        pendingEntityIds: new Set([IDS[0]]),
      });
    });

    it("returns known: false when targetVaultId mismatches, initial queue read rejects/times out, or active vault switches during settlement", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { page: mismatchPage } = openPage();
      expect(await mismatchPage.settle("other")).toEqual({
        drained: false,
        known: false,
      });

      const originalGet = entityDb.appSettings.get.bind(entityDb.appSettings);
      const getSpy = vi.spyOn(entityDb.appSettings, "get");
      try {
        // Initial queue read rejects.
        getSpy.mockRejectedValueOnce(new Error("idb read failed"));
        const { page: rejectPage } = openPage();
        expect(await rejectPage.settle("a")).toEqual({
          drained: false,
          known: false,
        });

        // Initial queue read times out before resolving.
        let releaseInitial!: (value: unknown) => void;
        let initialReadStarted = false;
        getSpy.mockImplementationOnce(() => {
          initialReadStarted = true;
          return new Promise((resolve) => {
            releaseInitial = resolve;
          }) as never;
        });
        const { page: timeoutPage } = openPage();
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        let timedOutResult;
        try {
          const settled = timeoutPage.settle("a");
          await vi.waitFor(() => expect(initialReadStarted).toBe(true));
          vi.advanceTimersByTime(2_000);
          timedOutResult = await settled;
        } finally {
          vi.useRealTimers();
        }
        releaseInitial(undefined);
        expect(timedOutResult).toEqual({
          drained: false,
          known: false,
        });

        // Active vault switches during initial queue read.
        let releaseSwitchRead!: (value: unknown) => void;
        let switchReadStarted = false;
        getSpy.mockImplementationOnce(() => {
          switchReadStarted = true;
          return new Promise((resolve) => {
            releaseSwitchRead = resolve;
          }) as never;
        });
        const { page: switchOnReadPage, notes: switchOnReadNotes } = openPage();
        const switchOnReadPromise = switchOnReadPage.settle("a");
        await vi.waitFor(() => expect(switchReadStarted).toBe(true));
        switchOnReadNotes.activeVaultId = "b";
        releaseSwitchRead(undefined);
        expect(await switchOnReadPromise).toEqual({
          drained: false,
          known: false,
        });

        // Active vault switches during save after authoritative initial read.
        getSpy.mockImplementation(originalGet);
        await pair(openGrants(), KEY);
        await storeLabel(IDS[0]);
        const { page: switchOnSavePage, notes: switchOnSaveNotes } = openPage();
        let releaseLoad!: () => void;
        switchOnSaveNotes.loadEntityContent.mockReturnValueOnce(
          new Promise<void>((resolve) => {
            releaseLoad = resolve;
          }),
        );
        const switchOnSavePromise = switchOnSavePage.settle("a");
        await vi.waitFor(() =>
          expect(switchOnSaveNotes.loadEntityContent).toHaveBeenCalled(),
        );
        switchOnSaveNotes.activeVaultId = "b";
        releaseLoad();
        expect(await switchOnSavePromise).toEqual({
          drained: false,
          known: false,
        });
      } finally {
        getSpy.mockRestore();
        warn.mockRestore();
      }
    });

    it("collects pendingEntityIds for move, entry, link, and image-transfer while skipping other-vault items", async () => {
      const queue: StoredChange[] = [
        {
          kind: "move",
          requestId: "mv-1",
          payload: "",
          title: "Moved",
          vaultId: "a",
          problem: "conflict",
          before: {
            id: "ent-move",
            title: "Moved",
            content: "",
            labels: [],
            aliases: [],
            parentId: null,
          },
          edit: {
            id: "ent-move",
            newParentId: "ent-parent",
            revision: "r",
            requestId: "mv-1",
          },
          oldParentId: null,
          newParentId: "ent-parent",
        },
        {
          kind: "entry",
          requestId: "en-1",
          payload: "",
          title: "Created",
          vaultId: "a",
          problem: "ended",
          id: "ent-new",
          command: {
            name: "create_entity",
            requestId: "en-1",
            title: "Created",
            parentId: "ent-folder",
          },
        },
        {
          kind: "link",
          requestId: "lk-1",
          payload: "",
          title: "Linked",
          vaultId: "a",
          problem: "ended",
          command: {
            name: "create_relationship",
            requestId: "lk-1",
            sourceId: "ent-src",
            targetId: "ent-dst",
            relation: "ally",
          },
        },
        {
          kind: "image-transfer",
          requestId: "im-1",
          payload: "",
          title: "Portrait",
          vaultId: "a",
          problem: "failed",
          transferId: "tx-1",
          expiresAt: Date.now() + 60_000,
          command: {
            requestId: "im-1",
            entityId: "ent-img",
            intent: "add",
          },
        },
        {
          kind: "edit",
          requestId: "ov-1",
          payload: "",
          title: "Other Vault",
          vaultId: "b",
          problem: "other-vault",
          before: {
            id: "ent-other",
            title: "Other Vault",
            content: "",
            labels: [],
            aliases: [],
            parentId: null,
          },
          edit: {
            id: "ent-other",
            revision: "r",
            requestId: "ov-1",
            field: "content",
            body: "No",
          },
        },
      ];
      await put(CHAT_BRIDGE_CHANGES_PREFIX + "a", queue);
      const { page } = openPage();
      const result = await page.settle();
      expect(result).toEqual({
        drained: true,
        known: true,
        pendingEntityIds: new Set([
          "ent-move",
          "ent-parent",
          "ent-new",
          "ent-folder",
          "ent-src",
          "ent-dst",
          "ent-img",
        ]),
      });
    });

    it("scopes pendingVaultId and clears synchronously on clearForVault without exposing stale GM-only loads", async () => {
      await storeLabel(IDS[0]);
      await put(CHAT_BRIDGE_AI_DISABLED_KEY, true);
      const { page } = openPage();
      await page.save();

      expect(page.pendingVaultId).toBe("a");
      expect(page.pending).toHaveLength(1);
      expect(page.problems).toHaveLength(1);

      // Clearing an unrelated vault leaves vault "a" intact.
      page.clearForVault("b");
      expect(page.pendingVaultId).toBe("a");
      expect(page.pending).toHaveLength(1);

      // Clearing vault "a" resets all pending state synchronously.
      page.clearForVault("a");
      expect([
        page.pendingVaultId,
        page.pending,
        page.problems,
        page.waiting,
      ]).toEqual([null, [], [], 0]);

      // An in-flight show("a") invalidated by clearForVault() must not repopulate pending.
      const originalGet = entityDb.appSettings.get.bind(entityDb.appSettings);
      let releaseRead!: (value: unknown) => void;
      const getSpy = vi
        .spyOn(entityDb.appSettings, "get")
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              releaseRead = resolve;
            }) as never,
        )
        .mockImplementation(originalGet);
      const showPromise = (
        page as unknown as { show: (v: string) => Promise<void> }
      ).show("a");
      page.clearForVault("a");
      releaseRead({
        key: CHAT_BRIDGE_CHANGES_PREFIX + "a",
        value: [{ requestId: "stale", problem: "ended" }],
      });
      await showPromise;
      getSpy.mockRestore();

      expect([
        page.pendingVaultId,
        page.pending,
        page.problems,
        page.waiting,
      ]).toEqual([null, [], [], 0]);
    });
  });

  it("holds the batch after a disconnect and a new pairing, then adds it when asked", async () => {
    const grants = openGrants();
    await pair(grants, KEY);
    await storeBatch();
    await grants.disconnectConnection("conn-1");
    await pair(grants, "conn-2.secret");

    const { page, entities, notify } = openPage();
    await page.save();
    await page.save();
    expect(smiths(entities)).toEqual([]);
    expect(await waiting()).toHaveLength(STORED);
    expect(page.problems.map(({ problem }) => problem)).toEqual(
      Array(STORED).fill("ended"),
    );
    // Once, and without anything from the vault in it.
    expect(notify).toHaveBeenCalledOnce();
    expect(notify.mock.calls[0][0]).toContain("20 changes from ChatGPT");
    expect(notify.mock.calls[0][0]).not.toMatch(/Person|smith|Secret/);

    await page.add(page.problems);
    expect(smiths(entities)).toEqual(IDS.slice(0, STORED));
    expect([page.problems, await waiting()]).toEqual([[], []]);
  });

  it("saves the batch of a writable share from before the grant registry", async () => {
    await storeBatch();
    await openGrants().ensureInitialized();
    const { page, entities } = openPage();
    await page.save();
    expect(smiths(entities)).toHaveLength(STORED);
    expect(await waiting()).toEqual([]);
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      "the old share did not say that it could write",
      async () => {
        await put(CHAT_BRIDGE_BACKGROUND_KEY, share());
        await openGrants().ensureInitialized();
      },
    ],
    ["AI is off", () => put(CHAT_BRIDGE_AI_DISABLED_KEY, true)],
    ["the registry is damaged", () => put(CHAT_BRIDGE_GRANTS_KEY, "broken")],
    ["the grant is read-only", () => pair(openGrants(), KEY, "read")],
    [
      "the grant has expired",
      async () => {
        await pair(openGrants(), KEY);
        const row = await entityDb.appSettings.get(CHAT_BRIDGE_GRANTS_KEY);
        const value = structuredClone(row!.value);
        for (const grant of Object.values<any>(value.grants))
          grant.expiresAt = grant.createdAt + 1;
        await put(CHAT_BRIDGE_GRANTS_KEY, value);
        await new Promise((resolve) => setTimeout(resolve, 5));
      },
    ],
  ])("holds everything when %s", async (_, endPermission) => {
    await storeLabel(IDS[0]);
    await storeLabel(IDS[1]);
    await endPermission();
    const { page, entities } = openPage();
    await page.save();
    expect(smiths(entities)).toEqual([]);
    expect(await waiting()).toMatchObject([
      { problem: "ended" },
      { problem: "ended" },
    ]);
    expect(page.problems).toHaveLength(2);
  });

  describe("adding a held change", () => {
    const hold = async (...ids: string[]) => {
      for (const id of ids) await storeLabel(id);
      await put(CHAT_BRIDGE_AI_DISABLED_KEY, true);
    };

    it("keeps a newer edit of the user, and asks", async () => {
      await hold(IDS[0]);
      const { page, entities } = openPage();
      entities[IDS[0]].content = "Mine.";
      await page.save();
      await page.add(page.problems);
      expect(entities[IDS[0]]).toMatchObject({
        content: "Mine.",
        labels: ["dwarf", "hidden"],
      });
      expect(page.problems).toMatchObject([{ problem: "conflict" }]);
      // The user decides again, still without a connection.
      await page.useTheirs(page.problems[0]);
      expect(entities[IDS[0]]).toMatchObject({ content: "Mine." });
      expect(smiths(entities)).toEqual([IDS[0]]);
      expect(await waiting()).toEqual([]);
    });

    it("ticks off a change that was repaired by hand", async () => {
      await hold(IDS[0]);
      const { page, entities, notes } = openPage();
      entities[IDS[0]].labels = ["dwarf", "hidden", "smith"];
      await page.save();
      await page.add(page.problems);
      expect(notes.updateEntity).not.toHaveBeenCalled();
      expect(await waiting()).toEqual([]);
    });

    it("adds changes that build on each other in their own order", async () => {
      await storeLabel(IDS[0], "smith");
      await storeLabel(IDS[0], "elder");
      await put(CHAT_BRIDGE_AI_DISABLED_KEY, true);
      const { page, entities } = openPage();
      await page.save();
      await page.add([...page.problems].reverse());
      expect(entities[IDS[0]].labels).toEqual([
        "dwarf",
        "hidden",
        "smith",
        "elder",
      ]);
      expect(await waiting()).toEqual([]);
    });

    it("stays held while the entry is being edited", async () => {
      await hold(IDS[0]);
      const { page, entities, editing, notify } = openPage();
      await page.save();
      editing.add(IDS[0]);
      await page.add(page.problems);
      expect(smiths(entities)).toEqual([]);
      expect(await waiting()).toMatchObject([{ problem: "ended" }]);
      expect(notify).toHaveBeenLastCalledWith(
        expect.stringContaining("if you are editing it"),
        "error",
      );
    });

    it("adds the others past one that is being edited", async () => {
      await hold(IDS[0], IDS[1], IDS[2]);
      const { page, entities, editing, notify } = openPage();
      await page.save();
      editing.add(IDS[0]);
      notify.mockClear();
      await page.add(page.problems);
      expect(smiths(entities)).toEqual([IDS[1], IDS[2]]);
      expect(await waiting()).toMatchObject([
        { requestId: `smith-${IDS[0]}`, problem: "ended" },
      ]);
      expect(notify.mock.calls).toEqual([
        ["Added 2 changes from ChatGPT to your vault.", "info"],
        [expect.stringContaining("Could not add a change."), "error"],
      ]);
    });

    it("marks the one that is being added, and only while it is", async () => {
      await hold(IDS[0], IDS[1]);
      const { page, notes } = openPage();
      await page.save();
      const seen: string[][] = [];
      notes.updateEntity.mockImplementation(async () => {
        seen.push([...page.saving]);
        return true;
      });
      await page.add(page.problems);
      expect(seen).toEqual([
        [changeIdentityKey(`smith-${IDS[0]}`)],
        [changeIdentityKey(`smith-${IDS[1]}`)],
      ]);
      expect(page.saving.size).toBe(0);
    });

    it("stops when another vault is opened, and touches nothing there", async () => {
      await hold(IDS[0], IDS[1]);
      const { page, notes, entities } = openPage();
      await page.save();
      const held = page.problems;
      notes.loadEntityContent.mockImplementationOnce(async () => {
        notes.activeVaultId = "b";
      });
      await page.add(held);
      await page.add(held);
      expect(smiths(entities)).toEqual([]);
      expect(await waiting()).toMatchObject([
        { problem: "ended" },
        { problem: "ended" },
      ]);
      expect(await waiting("b")).toEqual([]);
    });

    it("does not add one that the user discards meanwhile", async () => {
      await hold(IDS[0], IDS[1]);
      const { page, notes, entities } = openPage();
      await page.save();
      const [, second] = page.problems;
      notes.loadEntityContent.mockImplementationOnce(() =>
        page.discard(second),
      );
      await page.add(page.problems);
      expect(smiths(entities)).toEqual([IDS[0]]);
      expect(await waiting()).toEqual([]);
    });

    it("does not write the one that is discarded while it is being added", async () => {
      await hold(IDS[0], IDS[1], IDS[2]);
      const { page, notes, entities, notify } = openPage();
      await page.save();
      const [first] = page.problems;
      notify.mockClear();
      notes.loadEntityContent.mockImplementationOnce(() => page.discard(first));
      await page.add(page.problems);
      expect(smiths(entities)).toEqual([IDS[1], IDS[2]]);
      expect(await waiting()).toEqual([]);
      expect(notify.mock.calls).toEqual([
        ["Added 2 changes from ChatGPT to your vault.", "info"],
      ]);
    });

    it("does not write one discarded while the user's choice is applied", async () => {
      await hold(IDS[0]);
      const { page, notes, entities, notify } = openPage();
      entities[IDS[0]].content = "Mine.";
      await page.save();
      await page.add(page.problems);
      const [clash] = page.problems;
      notify.mockClear();
      notes.loadEntityContent
        .mockImplementationOnce(async () => {})
        .mockImplementationOnce(() => page.discard(clash));
      await page.useTheirs(clash);
      expect(smiths(entities)).toEqual([]);
      expect(await waiting()).toEqual([]);
      expect(notify).not.toHaveBeenCalled();
    });

    it("counts what it added, and names no entry", async () => {
      await hold(IDS[0]);
      const { page, notify } = openPage();
      await page.save();
      await page.add(page.problems);
      expect(notify).toHaveBeenLastCalledWith(
        "Added 1 change from ChatGPT to your vault.",
        "info",
      );
    });

    it("says so when another tab is saving", async () => {
      await hold(IDS[0]);
      const { page: first } = openPage();
      await first.save();
      const { page, entities, notify } = openPage(async () => {});
      await page.add(first.problems);
      expect(smiths(entities)).toEqual([]);
      expect(await waiting()).toHaveLength(1);
      expect(notify).toHaveBeenCalledWith(
        expect.stringContaining("Try again"),
        "error",
      );
    });
  });

  it("leaves everything in place while another vault is open", async () => {
    await storeLabel(IDS[0]);
    const { page, notes, entities } = openPage();
    notes.activeVaultId = "b";
    await page.save();
    expect(smiths(entities)).toEqual([]);
    expect(await waiting()).toHaveLength(1);
    expect((await waiting())[0].problem).toBeUndefined();
  });

  it("lets go of an image request, which cannot outlive its connection, without recording a discarded receipt", async () => {
    const imgCmd = {
      name: "request_image_transfer",
      value: JSON.stringify({
        requestId: "img",
        entityId: IDS[0],
        intent: "add",
      }),
    };
    const [answer] = await inBackground([imgCmd]);
    expect(answer.status).toBe("stored");
    await put(CHAT_BRIDGE_AI_DISABLED_KEY, true);
    const { page, notify } = openPage();
    await page.save();
    expect([page.problems, await waiting()]).toEqual([[], []]);
    expect(notify).not.toHaveBeenCalled();

    const receiptsRow = await entityDb.appSettings.get(
      CHAT_BRIDGE_RECEIPTS_PREFIX + "a",
    );
    expect(receiptsRow).toBeUndefined();

    // Re-enabling AI allows a same-scope replay to queue cleanly instead of reporting user-discarded.
    await put(CHAT_BRIDGE_AI_DISABLED_KEY, false);
    const [requeued] = await inBackground([imgCmd]);
    expect(requeued.status).toBe("stored");
  });

  it("replays 20 label ops after manual recovery with fresh revisions without overwriting newer edits", async () => {
    await pair(openGrants(), KEY);
    const { page, entities, notes } = openPage();
    const batchIds = IDS.slice(0, STORED);
    const recoveredIds = batchIds.slice(0, 12);
    const pendingIds = batchIds.slice(12, 17);
    const furtherEditedIds = batchIds.slice(17, 20);

    for (const id of batchIds) {
      entities[id].image = `vault/img/${id}.webp`;
      entities[id].visibility = "hidden";
      entities[id].lore = `GM secret ${id}`;
      entities[id].content = `Desc ${id}`;
    }
    for (const id of recoveredIds) {
      entities[id].labels = ["dwarf", "hidden", "canon-era", "smith"];
      entities[id].content = `Manually repaired ${id}`;
    }
    for (const entry of Object.values(entities)) {
      await cacheService.set(`a:${entry.id}.md`, 1, entry);
    }

    // Client reads fresh revisions for all 20 entries and queues the 20 label ops.
    for (const id of batchIds) {
      const [{ revision }] = await inBackground(
        [],
        [{ name: "get_entity", value: id }],
      );
      const [stored] = await inBackground([
        {
          name: "update_entity_labels",
          value: JSON.stringify({
            id,
            revision,
            requestId: `late-replay-${id}`,
            add: ["smith"],
          }),
        },
      ]);
      expect(stored).toMatchObject({ status: "stored", id });
    }

    // User further edits the last 3 entries before the page applies the queue.
    for (const id of furtherEditedIds) {
      entities[id].labels = ["dwarf", "hidden", "guild"];
      entities[id].content = `Newer local edit ${id}`;
      entities[id].lore = `Newer secret ${id}`;
      entities[id].image = `vault/img/newer-${id}.webp`;
      entities[id].visibility = "hidden";
    }

    notes.updateEntity.mockClear();
    await page.save();

    // Already-present labels were ticked off without calling updateEntity; only 5 missing ones wrote.
    expect(notes.updateEntity).toHaveBeenCalledTimes(pendingIds.length);
    for (const id of recoveredIds) {
      expect(entities[id].labels).toEqual([
        "dwarf",
        "hidden",
        "canon-era",
        "smith",
      ]);
      expect(entities[id]).toMatchObject({
        content: `Manually repaired ${id}`,
        lore: `GM secret ${id}`,
        image: `vault/img/${id}.webp`,
        visibility: "hidden",
      });
    }
    for (const id of pendingIds) {
      expect(entities[id].labels).toEqual(["dwarf", "hidden", "smith"]);
      expect(entities[id]).toMatchObject({
        content: `Desc ${id}`,
        lore: `GM secret ${id}`,
        image: `vault/img/${id}.webp`,
        visibility: "hidden",
      });
    }
    for (const id of furtherEditedIds) {
      expect(entities[id].labels).toEqual(["dwarf", "hidden", "guild"]);
      expect(entities[id]).toMatchObject({
        content: `Newer local edit ${id}`,
        lore: `Newer secret ${id}`,
        image: `vault/img/newer-${id}.webp`,
        visibility: "hidden",
      });
    }
    expect(page.problems.map((p) => [p.edit.id, p.problem])).toEqual(
      furtherEditedIds.map((id) => [id, "conflict"]),
    );
    const receiptsRow = await entityDb.appSettings.get(
      CHAT_BRIDGE_RECEIPTS_PREFIX + "a",
    );
    expect(receiptsRow?.value).toHaveLength(STORED);
    const outcomes = new Map<string, string>(
      receiptsRow!.value.map((r: { requestId: string; outcome: string }) => [
        r.requestId,
        r.outcome,
      ]),
    );
    for (const id of [...recoveredIds, ...pendingIds]) {
      expect(outcomes.get(`late-replay-${id}`)).toBe("applied");
    }
    for (const id of furtherEditedIds) {
      expect(outcomes.get(`late-replay-${id}`)).toBe("conflicted");
    }
  });

  it("keeps [A1, B, A2] ordered during Add all when A is being edited and B is idle", async () => {
    await pair(openGrants(), KEY);
    await storeLabel(IDS[0], "smith"); // A1
    await storeLabel(IDS[1], "smith"); // B
    await storeLabel(IDS[0], "elder"); // A2
    await put(CHAT_BRIDGE_AI_DISABLED_KEY, true);

    const { page, entities, editing } = openPage();
    await page.save();
    expect(page.problems).toHaveLength(3);

    editing.add(IDS[0]);
    await page.add(page.problems);

    expect(smiths(entities)).toEqual([IDS[1]]);
    expect(
      (await waiting()).map((c: { requestId: string; problem?: string }) => [
        c.requestId,
        c.problem,
      ]),
    ).toEqual([
      [`smith-${IDS[0]}`, "ended"],
      [`elder-${IDS[0]}`, "ended"],
    ]);

    editing.clear();
    await page.add(page.problems);
    expect(entities[IDS[0]].labels).toEqual([
      "dwarf",
      "hidden",
      "smith",
      "elder",
    ]);
    expect(await waiting()).toEqual([]);
  });

  it("refuses discard() once updateEntity begins committing while allowing pre-mutation loadEntityContent abort", async () => {
    await pair(openGrants(), KEY);
    await storeLabel(IDS[0], "smith");
    await storeLabel(IDS[1], "elder");

    const { page, notes, entities } = openPage();
    let releaseUpdate!: (ok: boolean) => void;
    let updateStarted!: () => void;
    const updateStartedPromise = new Promise<void>(
      (resolve) => (updateStarted = resolve),
    );
    const firstChange = (await waiting())[0];
    const secondChange = (await waiting())[1];

    notes.updateEntity.mockImplementationOnce(async (id, patch) => {
      updateStarted();
      const ok = await new Promise<boolean>(
        (resolve) => (releaseUpdate = resolve),
      );
      if (ok) Object.assign(entities[id], patch);
      return ok;
    });

    // Abort second item during pre-mutation loadEntityContent still succeeds.
    notes.loadEntityContent
      .mockImplementationOnce(async () => {})
      .mockImplementationOnce(async () => {
        expect(await page.discard(secondChange)).toBe(true);
      });

    const savePromise = page.save();
    await updateStartedPromise;

    // While updateEntity is in flight (committing), discard() MUST refuse.
    expect(await page.discard(firstChange)).toBe(false);
    expect(
      (await waiting()).map((c: { requestId: string }) => c.requestId),
    ).toEqual([firstChange.requestId, secondChange.requestId]);

    releaseUpdate(true);
    await savePromise;

    expect(smiths(entities)).toEqual([IDS[0]]);
    expect(entities[IDS[1]].labels).toEqual(["dwarf", "hidden"]);
    expect(await waiting()).toEqual([]);

    const receiptsRow = await entityDb.appSettings.get(
      CHAT_BRIDGE_RECEIPTS_PREFIX + "a",
    );
    const byId = Object.fromEntries(
      receiptsRow!.value.map((r: { requestId: string; outcome: string }) => [
        r.requestId,
        r.outcome,
      ]),
    );
    expect(byId).toEqual({
      [firstChange.requestId]: "applied",
      [secondChange.requestId]: "discarded",
    });

    // Also verify useTheirs() refuses discard() once updateEntity begins committing.
    await storeLabel(IDS[0], "archer");
    const clashPage = openPage();
    clashPage.entities[IDS[0]].content = "Mine.";
    await clashPage.page.save();
    const [clash] = clashPage.page.problems;
    let releaseClashUpdate!: (ok: boolean) => void;
    let clashStarted!: () => void;
    const clashStartedPromise = new Promise<void>(
      (resolve) => (clashStarted = resolve),
    );
    clashPage.notes.updateEntity.mockImplementationOnce(async (id, patch) => {
      clashStarted();
      const ok = await new Promise<boolean>(
        (resolve) => (releaseClashUpdate = resolve),
      );
      if (ok) Object.assign(clashPage.entities[id], patch);
      return ok;
    });
    const useTheirsPromise = clashPage.page.useTheirs(clash);
    await clashStartedPromise;
    expect(await clashPage.page.discard(clash)).toBe(false);
    releaseClashUpdate(true);
    await useTheirsPromise;
    expect(clashPage.entities[IDS[0]].labels).toContain("archer");
    expect(await waiting()).toEqual([]);
  });

  it("enforces cross-reload idempotency via durable receipts and survives corrupt receipt rows", async () => {
    await pair(openGrants(), KEY);
    const [{ revision }] = await inBackground(
      [],
      [{ name: "get_entity", value: IDS[0] }],
    );
    const payloadObj = {
      id: IDS[0],
      revision,
      requestId: "reload-idem-1",
      add: ["smith"],
    };
    const cmd = {
      name: "update_entity_labels",
      value: JSON.stringify(payloadObj),
    };
    const [stored] = await inBackground([cmd]);
    expect(stored).toMatchObject({ status: "stored", id: IDS[0] });

    // Corrupt receipt row does not break save() or drop the waiting queue.
    await put(CHAT_BRIDGE_RECEIPTS_PREFIX + "a", "not-an-array");
    const first = openPage();
    await first.page.save();
    expect(smiths(first.entities)).toEqual([IDS[0]]);
    expect(await waiting()).toEqual([]);

    // Simulate reload: fresh page & fresh service-worker push replaying same requestId.
    openPage();
    const [sameReplay] = await inBackground([cmd]);
    expect(sameReplay).toEqual({ status: "saved" });
    expect(await waiting()).toEqual([]);

    // Reusing the same requestId with different payload returns conflict and preserves receipt.
    const [mismatchReplay] = await inBackground([
      {
        name: "update_entity_labels",
        value: JSON.stringify({ ...payloadObj, add: ["archer"] }),
      },
    ]);
    expect(mismatchReplay).toMatchObject({ status: "conflict" });

    // Discarded change leaves a durable discarded receipt recognized on replay.
    const [{ revision: rev2 }] = await inBackground(
      [],
      [{ name: "get_entity", value: IDS[1] }],
    );
    const discardCmd = {
      name: "update_entity_labels",
      value: JSON.stringify({
        id: IDS[1],
        revision: rev2,
        requestId: "reload-discard-1",
        add: ["bard"],
      }),
    };
    await inBackground([discardCmd]);
    await put(CHAT_BRIDGE_AI_DISABLED_KEY, true);
    const second = openPage();
    await second.page.save();
    expect(await second.page.discard(second.page.problems[0])).toBe(true);
    await put(CHAT_BRIDGE_AI_DISABLED_KEY, false);

    const [discardReplay] = await inBackground([discardCmd]);
    expect(discardReplay).toMatchObject({
      status: "discarded",
      outcome: "discarded",
    });
  });

  it("refuses discard() while the post-write applied receipt transaction is in flight and returns false when already removed", async () => {
    await pair(openGrants(), KEY);
    await storeLabel(IDS[0], "smith");
    const { page, entities } = openPage();
    const [change] = await waiting();

    const origTransaction = entityDb.appSettings.db.transaction.bind(
      entityDb.appSettings.db,
    );
    let txStarted!: () => void;
    const txStartedPromise = new Promise<void>(
      (resolve) => (txStarted = resolve),
    );
    let releaseTx!: () => void;
    const releaseTxPromise = new Promise<void>(
      (resolve) => (releaseTx = resolve),
    );
    const txSpy = vi
      .spyOn(entityDb.appSettings.db, "transaction")
      .mockImplementationOnce(async (...args: unknown[]) => {
        txStarted();
        await releaseTxPromise;
        return (origTransaction as (...a: unknown[]) => Promise<unknown>)(
          ...args,
        );
      });

    try {
      const savePromise = page.save();
      await txStartedPromise;

      expect(smiths(entities)).toEqual([IDS[0]]);
      expect(page.isSaving(change)).toBe(true);
      expect(
        page.saving.has(changeIdentityKey(change.requestId, change.grantId)),
      ).toBe(true);
      expect(await page.discard(change)).toBe(false);

      releaseTx();
      await savePromise;
    } finally {
      txSpy.mockRestore();
    }

    expect(page.saving.size).toBe(0);
    expect(await waiting()).toEqual([]);
    const receiptsRow = await entityDb.appSettings.get(
      CHAT_BRIDGE_RECEIPTS_PREFIX + "a",
    );
    expect(receiptsRow?.value).toMatchObject([
      { requestId: change.requestId, outcome: "applied" },
    ]);

    // Discarding an already-removed change returns false and preserves the applied receipt.
    expect(await page.discard(change)).toBe(false);
    const receiptsAfter = await entityDb.appSettings.get(
      CHAT_BRIDGE_RECEIPTS_PREFIX + "a",
    );
    expect(receiptsAfter?.value).toMatchObject([
      { requestId: change.requestId, outcome: "applied" },
    ]);

    // Also verify useTheirs() keeps the request committing/saving across its deferred receipt transaction.
    await storeLabel(IDS[0], "archer");
    const clashPage = openPage();
    clashPage.entities[IDS[0]].content = "Mine.";
    await clashPage.page.save();
    const [clash] = clashPage.page.problems;

    let clashTxStarted!: () => void;
    const clashTxStartedPromise = new Promise<void>(
      (resolve) => (clashTxStarted = resolve),
    );
    let releaseClashTx!: () => void;
    const releaseClashTxPromise = new Promise<void>(
      (resolve) => (releaseClashTx = resolve),
    );
    const clashTxSpy = vi
      .spyOn(entityDb.appSettings.db, "transaction")
      .mockImplementationOnce(async (...args: unknown[]) => {
        clashTxStarted();
        await releaseClashTxPromise;
        return (origTransaction as (...a: unknown[]) => Promise<unknown>)(
          ...args,
        );
      });

    try {
      const useTheirsPromise = clashPage.page.useTheirs(clash);
      await clashTxStartedPromise;

      expect(clashPage.entities[IDS[0]].labels).toContain("archer");
      expect(clashPage.page.isSaving(clash)).toBe(true);
      expect(
        clashPage.page.saving.has(
          changeIdentityKey(clash.requestId, clash.grantId),
        ),
      ).toBe(true);
      expect(await clashPage.page.discard(clash)).toBe(false);

      releaseClashTx();
      await useTheirsPromise;
    } finally {
      clashTxSpy.mockRestore();
    }

    expect(clashPage.page.saving.size).toBe(0);
    expect(await waiting()).toEqual([]);
    const finalReceipts = await entityDb.appSettings.get(
      CHAT_BRIDGE_RECEIPTS_PREFIX + "a",
    );
    expect(finalReceipts?.value).toMatchObject([
      { requestId: change.requestId, outcome: "applied" },
      { requestId: clash.requestId, outcome: "applied" },
    ]);
  });

  it("isolates same-requestId queue rows and receipts across grants (g-a, g-b, legacy) through save, conflict/fail, and discard", async () => {
    const now = Date.now();
    const keyB = "conn-2.secret";
    await put(CHAT_BRIDGE_GRANTS_KEY, {
      schemaVersion: 1,
      migratedFromLegacy: false,
      syncVersion: 1,
      connections: {
        "conn-1": {
          connectionId: "conn-1",
          sessionKey: KEY,
          clientId: "client-1",
          clientName: "ChatGPT",
          oauthScopeCeiling: "read_write",
          createdAt: now - 1000,
          expiresAt: now + 60_000,
          version: 1,
        },
        "conn-2": {
          connectionId: "conn-2",
          sessionKey: keyB,
          clientId: "client-2",
          clientName: "Claude",
          oauthScopeCeiling: "read_write",
          createdAt: now - 1000,
          expiresAt: now + 60_000,
          version: 1,
        },
      },
      grants: {
        "g-a": {
          grantId: "g-a",
          connectionId: "conn-1",
          vaultId: "a",
          scope: "read_write",
          createdAt: now - 1000,
          updatedAt: now - 1000,
          expiresAt: now + 60_000,
          consentVersion: 1,
          imagesConsented: true,
          version: 1,
        },
        "g-b": {
          grantId: "g-b",
          connectionId: "conn-2",
          vaultId: "a",
          scope: "read_write",
          createdAt: now - 1000,
          updatedAt: now - 1000,
          expiresAt: now + 60_000,
          consentVersion: 1,
          imagesConsented: true,
          version: 1,
        },
      },
    });

    const envFor = (grantId: "g-a" | "g-b") => ({
      contractVersion: 2 as const,
      requestId: `relay-${grantId}`,
      connectionId: grantId === "g-a" ? "conn-1" : "conn-2",
      clientId: grantId === "g-a" ? "client-1" : "client-2",
      grantId,
      vaultId: "a",
      scope: "read_write" as const,
      grantVersion: 1,
      admittedAt: now - 500,
      expiresAt: now + 60_000,
    });

    const pushAs = async (
      grantId: "g-a" | "g-b" | "legacy",
      changes: { name: string; value: string; envelope?: unknown }[],
    ) => {
      await put(CHAT_BRIDGE_BACKGROUND_KEY, {
        ...share(true),
        key: grantId === "g-b" ? keyB : KEY,
      });
      return inBackground(changes);
    };

    const revFor = async (id: string) => {
      const [{ revision }] = await inBackground(
        [],
        [{ name: "get_entity", value: id }],
      );
      return revision as string;
    };

    const scopedRevFor = async (id: string, entries: Record<string, Entry>) => {
      const e = entries[id];
      return revisionOfScoped("a", {
        id: e.id,
        title: e.title,
        content: e.content ?? "",
        lore: e.lore ?? "",
        labels: e.labels ?? [],
        aliases: e.aliases ?? [],
        parentId: null,
      });
    };

    // 1. Save + conflict isolation: g-a succeeds, g-b conflicts with the same requestId.
    const { page, entities, notes } = openPage();
    const rev0 = await scopedRevFor(IDS[0], entities);
    const rev1 = await scopedRevFor(IDS[1], entities);
    const [ans1A] = await pushAs("g-a", [
      {
        name: "update_entity_labels",
        value: JSON.stringify({
          id: IDS[0],
          revision: rev0,
          requestId: "shared-1",
          expectedVaultId: "a",
          add: ["smith"],
        }),
        envelope: envFor("g-a"),
      },
    ]);
    const [ans1B] = await pushAs("g-b", [
      {
        name: "update_entity_labels",
        value: JSON.stringify({
          id: IDS[1],
          revision: rev1,
          requestId: "shared-1",
          expectedVaultId: "a",
          add: ["archer"],
        }),
        envelope: envFor("g-b"),
      },
    ]);
    expect(ans1A).toMatchObject({ status: "stored" });
    expect(ans1B).toMatchObject({ status: "stored" });

    entities[IDS[1]].content = "Local conflict edit.";
    await page.save();

    expect(entities[IDS[0]].labels).toContain("smith");
    expect(entities[IDS[1]].labels).not.toContain("archer");
    expect(await waiting()).toMatchObject([
      { requestId: "shared-1", grantId: "g-b", problem: "conflict" },
    ]);
    const receiptsAfterStep1 = (
      await entityDb.appSettings.get(CHAT_BRIDGE_RECEIPTS_PREFIX + "a")
    )?.value;
    expect(receiptsAfterStep1).toMatchObject([
      { requestId: "shared-1", grantId: "g-a", outcome: "applied" },
      { requestId: "shared-1", grantId: "g-b", outcome: "conflicted" },
    ]);

    // Resolving g-b via useTheirs clears only g-b and updates only g-b's receipt.
    await page.useTheirs(page.problems[0]);
    expect(entities[IDS[1]].labels).toContain("archer");
    expect(await waiting()).toEqual([]);

    // 2. Failure + legacy isolation: g-a fails (missing entity), g-b & legacy succeed with same requestId.
    const rev2 = await scopedRevFor(IDS[2], entities);
    const rev3 = await scopedRevFor(IDS[3], entities);
    const rev4 = await revFor(IDS[4]);
    await pushAs("g-a", [
      {
        name: "update_entity_labels",
        value: JSON.stringify({
          id: IDS[2],
          revision: rev2,
          requestId: "shared-2",
          expectedVaultId: "a",
          add: ["bard"],
        }),
        envelope: envFor("g-a"),
      },
    ]);
    await pushAs("g-b", [
      {
        name: "update_entity_labels",
        value: JSON.stringify({
          id: IDS[3],
          revision: rev3,
          requestId: "shared-2",
          expectedVaultId: "a",
          add: ["cleric"],
        }),
        envelope: envFor("g-b"),
      },
    ]);
    await pushAs("legacy", [
      {
        name: "update_entity_labels",
        value: JSON.stringify({
          id: IDS[4],
          revision: rev4,
          requestId: "shared-2",
          add: ["rogue"],
        }),
      },
    ]);
    delete entities[IDS[2]];
    await page.save();

    expect(entities[IDS[3]].labels).toContain("cleric");
    expect(entities[IDS[4]].labels).toContain("rogue");
    expect(await waiting()).toMatchObject([
      { requestId: "shared-2", grantId: "g-a", problem: "missing" },
    ]);
    const receiptsAfterStep2 = (
      await entityDb.appSettings.get(CHAT_BRIDGE_RECEIPTS_PREFIX + "a")
    )?.value;
    expect(receiptsAfterStep2).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          requestId: "shared-2",
          grantId: "g-a",
          outcome: "failed",
        }),
        expect.objectContaining({
          requestId: "shared-2",
          grantId: "g-b",
          outcome: "applied",
        }),
        expect.objectContaining({
          requestId: "shared-2",
          outcome: "applied",
        }),
      ]),
    );
    const legacyReceipt2 = receiptsAfterStep2.find(
      (r: { requestId: string; grantId?: string }) =>
        r.requestId === "shared-2" && r.grantId === undefined,
    );
    expect(legacyReceipt2?.outcome).toBe("applied");

    // 3. Held + saving + discard isolation: both g-a and g-b share requestId "shared-3".
    const rev5 = await scopedRevFor(IDS[5], entities);
    const rev6 = await scopedRevFor(IDS[6], entities);
    const cmd3A = {
      name: "update_entity_labels",
      value: JSON.stringify({
        id: IDS[5],
        revision: rev5,
        requestId: "shared-3",
        expectedVaultId: "a",
        add: ["mage"],
      }),
      envelope: envFor("g-a"),
    };
    const cmd3B = {
      name: "update_entity_labels",
      value: JSON.stringify({
        id: IDS[6],
        revision: rev6,
        requestId: "shared-3",
        expectedVaultId: "a",
        add: ["monk"],
      }),
      envelope: envFor("g-b"),
    };
    await pushAs("g-a", [cmd3A]);
    await pushAs("g-b", [cmd3B]);

    await put(CHAT_BRIDGE_AI_DISABLED_KEY, true);
    await page.save();
    const heldB = page.problems.find(
      (c: StoredChange) => c.requestId === "shared-3" && c.grantId === "g-b",
    )!;
    const heldA = page.problems.find(
      (c: StoredChange) => c.requestId === "shared-3" && c.grantId === "g-a",
    )!;
    expect(heldA).toBeDefined();
    expect(heldB).toBeDefined();

    // Discard g-a only -> g-b remains in queue and problems untouched.
    expect(await page.discard(heldA)).toBe(true);
    expect(await waiting()).toMatchObject([
      { requestId: "shared-2", grantId: "g-a", problem: "missing" },
      { requestId: "shared-3", grantId: "g-b", problem: "ended" },
    ]);

    // Add g-b only -> isSaving only marks g-b, never g-a; g-b applies and leaves independent receipt.
    let sawSavingA = false;
    let sawSavingB = false;
    notes.updateEntity.mockImplementationOnce(async (id, patch) => {
      sawSavingA = page.isSaving(heldA);
      sawSavingB = page.isSaving(heldB);
      Object.assign(entities[id], patch);
      return true;
    });
    await page.add([heldB]);
    expect([sawSavingA, sawSavingB]).toEqual([false, true]);
    expect(page.saving.size).toBe(0);
    expect(entities[IDS[6]].labels).toContain("monk");
    expect(entities[IDS[5]].labels).not.toContain("mage");

    // Replaying cmd3A vs cmd3B via service worker returns their independent outcomes.
    await put(CHAT_BRIDGE_AI_DISABLED_KEY, false);
    const [replay3A] = await pushAs("g-a", [cmd3A]);
    const [replay3B] = await pushAs("g-b", [cmd3B]);
    expect(replay3A).toMatchObject({
      status: "discarded",
      outcome: "discarded",
      vaultId: "a",
    });
    expect(replay3B).toEqual({ status: "saved", vaultId: "a" });
  });
});
