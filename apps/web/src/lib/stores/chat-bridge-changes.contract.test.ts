import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_CHANGES_PREFIX,
  CHAT_BRIDGE_GRANTS_KEY,
} from "../config/chat-bridge";
import { handleChatPush } from "../service-worker/chat-answers";
import { cacheService } from "../services/cache.svelte";
import { installFakeWebLocks } from "../../tests/mocks/web-locks";
import { entityDb } from "../utils/entity-db";
import { ChatBridgeChanges } from "./chat-bridge-changes.svelte";
import { vaultCreator } from "./chat-bridge-create";
import {
  vaultAliasWriter,
  vaultLabelWriter,
  vaultMover,
  vaultWriter,
} from "./chat-bridge-write";
import { createEntity } from "./vault/entities";

// The real worker stores the changes, and the page's own code saves them. Only
// the relay and the vault's files are made up.
type Entry = ReturnType<typeof createEntity>;

const get = (id: string) => ({ name: "get_entity", value: id });
const send = (name: string, args: object) => ({
  name,
  value: JSON.stringify(args),
});
const queen = send("create_entity", {
  requestId: "c1",
  title: "Queen",
  content: "Rules now.",
  hidden: true,
});
const link = send("create_relationship", {
  requestId: "l1",
  sourceId: "queen",
  targetId: "king",
  relation: "enemy",
});

async function fromChatGPT(
  changes: { name: string; value: string }[],
  reads: { name: string; value: string }[] = [],
) {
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

const readKing = async () => (await fromChatGPT([], [get("king")]))[0];
async function changeKing(body: string, requestId = "e1") {
  const { revision } = await readKing();
  const edit = { id: "king", revision, requestId, field: "content", body };
  const [answer] = await fromChatGPT([send("update_entity", edit)]);
  expect(answer.status).toBe("stored");
}
const waiting = async () =>
  (await entityDb.appSettings.get(CHAT_BRIDGE_CHANGES_PREFIX + "a"))?.value ??
  [];

function openPage() {
  const entities: Record<string, Entry> = {
    king: createEntity("King", "character", { content: "Old.", lore: "S" }, {}),
  };
  const editing = new Set<string>();
  const notes = {
    entities,
    activeVaultId: "a" as string | null,
    isInitialized: true,
    isGuest: false,
    status: "idle" as "idle" | "loading" | "saving" | "error",
    loadEntityContent: vi.fn(async () => {}),
    isContentVerified: () => true,
    confirmSaved: vi.fn(async (_id: string, _vaultId: string) => true),
    updateEntity: vi.fn(async (id: string, patch: Partial<Entry>) => {
      Object.assign(entities[id], patch);
      // As in the app, where this lasts a little longer than the save.
      notes.status = "saving";
      return true;
    }),
    entityStore: {
      entities,
      createEntity: vi.fn(async (type: string, title: string, data: any) => {
        const entry = createEntity(title, type, data, entities);
        entities[entry.id] = entry;
        notes.status = "saving";
        return entry.id;
      }),
    },
  };
  const notify = vi.fn();
  let tell = () => {};
  const stopped = vi.fn();
  const isEditing = (id: string) => editing.has(id);
  const write = vi.fn(vaultWriter(notes, isEditing));
  const writeLabels = vi.fn(vaultLabelWriter(notes, isEditing));
  const writeAliases = vi.fn(vaultAliasWriter(notes, isEditing));
  const writeMove = vi.fn(vaultMover(notes, isEditing));
  const page = new ChatBridgeChanges({
    notes,
    write,
    writeLabels,
    writeAliases,
    writeMove,
    create: vaultCreator(notes, isEditing),
    alone: (run) => run(),
    listen: (listener) => {
      tell = listener;
      return stopped;
    },
    notify,
  });
  return {
    page,
    notes,
    entities,
    editing,
    notify,
    write,
    writeLabels,
    writeAliases,
    stopped,
    tell: () => tell(),
  };
}

describe("changes from ChatGPT that waited for the page", () => {
  let restoreLocks: (() => void) | undefined;
  beforeEach(async () => {
    restoreLocks = installFakeWebLocks().restore;
    const king = createEntity(
      "King",
      "character",
      { content: "Old.", lore: "S" },
      {},
    );
    await cacheService.set("a:king.md", 1, king);
    // Saved with the share: without it, the service worker assumes AI is off.
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: false,
      updatedAt: 1,
    });
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_BACKGROUND_KEY,
      value: {
        key: "k1",
        relayUrl: "https://relay",
        grant: { vaultId: "a", expiresAt: Date.now() + 60_000 },
        defaultVisibility: "visible",
        canWrite: true,
      },
      updatedAt: 1,
    });
  });
  afterEach(async () => {
    restoreLocks?.();
    restoreLocks = undefined;
    vi.useRealTimers();
    await Promise.all(entityDb.tables.map((table) => table.clear()));
  });

  it("saves an edit, a new entry and a link to it, in order", async () => {
    await changeKing("New.");
    await changeKing("Newer.", "e2");
    await fromChatGPT([queen, link]);
    const { page, entities, notify } = openPage();
    await page.save();
    expect(entities.king).toMatchObject({ content: "Newer.", lore: "S" });
    expect(entities.queen).toMatchObject({
      title: "Queen",
      content: "Rules now.",
      visibility: "hidden",
      connections: [{ target: "king", type: "enemy" }],
    });
    expect(await waiting()).toEqual([]);
    expect(notify.mock.calls).toEqual([
      ["Added 4 changes from ChatGPT to your vault.", "info"],
    ]);
  });

  it("renames an entry, and asks when the user renamed it too", async () => {
    const rename = async (body: string, requestId: string) => {
      const { revision } = await readKing();
      const edit = { id: "king", revision, requestId, field: "title", body };
      const [answer] = await fromChatGPT([send("update_entity", edit)]);
      expect(answer.status).toBe("stored");
    };
    await rename("Agatha", "t1");
    // Builds on the new name, so the order matters.
    await changeKing("New.");
    const { page, entities } = openPage();
    const { connections, aliases, visibility } = entities.king;
    await page.save();
    expect(entities.king).toMatchObject({
      id: "king",
      title: "Agatha",
      content: "New.",
      lore: "S",
    });
    expect(entities.king).toMatchObject({ connections });
    expect([entities.king.aliases, entities.king.visibility]).toEqual([
      aliases,
      visibility,
    ]);
    expect(await waiting()).toEqual([]);

    await rename("Beatrice", "t2");
    const later = openPage();
    later.entities.king.title = "Mine";
    await later.page.save();
    expect(later.entities.king.title).toBe("Mine");
    expect(later.page.problems).toMatchObject([{ problem: "conflict" }]);
    await later.page.useTheirs(later.page.problems[0]);
    expect(later.entities.king.title).toBe("Beatrice");
    expect(later.page.problems).toEqual([]);
  });

  it("does nothing twice when the page closed right after a save", async () => {
    await changeKing("New.");
    await fromChatGPT([queen, link]);
    const row = await waiting();
    const { page, entities, notes } = openPage();
    await page.save();
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + "a",
      value: row,
      updatedAt: 1,
    });
    const { length } = notes.updateEntity.mock.calls;
    await page.save();
    expect(await waiting()).toEqual([]);
    expect(page.problems).toEqual([]);
    expect(notes.updateEntity).toHaveBeenCalledTimes(length);
    expect(Object.keys(entities)).toEqual(["king", "queen"]);
    expect(entities.queen.connections).toHaveLength(1);
  });

  it("keeps the user's text on a clash, until they choose", async () => {
    await changeKing("Theirs.");
    const { page, entities, notify } = openPage();
    entities.king.content = "Mine.";
    await page.save();
    expect(entities.king.content).toBe("Mine.");
    expect(page.problems).toMatchObject([{ problem: "conflict" }]);
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining("Settings"),
      "error",
    );
    // Told once, and ChatGPT no longer sees its own version as the text.
    await page.save();
    expect(notify).toHaveBeenCalledOnce();
    expect((await readKing()).text).toBe("Old.");

    await page.useTheirs(page.problems[0]);
    expect(entities.king).toMatchObject({ content: "Theirs.", lore: "S" });
    expect([page.problems, await waiting()]).toEqual([[], []]);
  });

  it("names no entry when the chosen version cannot be written", async () => {
    await changeKing("Theirs.");
    const { page, entities, notes, notify } = openPage();
    entities.king.content = "Mine.";
    await page.save();
    const [change] = page.problems;
    notify.mockClear();

    notes.updateEntity.mockResolvedValueOnce(false);
    await page.useTheirs(change);
    Reflect.deleteProperty(entities, "king");
    await page.useTheirs(change);

    const text =
      "Could not add a change. Close its entry if you are editing it, then try again.";
    expect(notify.mock.calls).toEqual([
      [text, "error"],
      [text, "error"],
    ]);
    expect(await waiting()).toHaveLength(1);
  });

  it("leaves everything as it is when the user discards a change", async () => {
    await changeKing("Theirs.");
    const { page, entities } = openPage();
    entities.king.content = "Mine.";
    await page.save();
    await page.discard(page.problems[0]);
    expect(entities.king.content).toBe("Mine.");
    expect([page.problems, await waiting()]).toEqual([[], []]);
  });

  it("does not take the user's own Queen for the one from ChatGPT", async () => {
    await fromChatGPT([queen]);
    const { page, entities } = openPage();
    entities.queen = createEntity(
      "Queen",
      "character",
      { content: "Mine" },
      {},
    );
    await page.save();
    expect(entities.queen.content).toBe("Mine");
    expect(page.problems).toMatchObject([{ problem: "conflict" }]);

    // Renaming keeps the ID, so it has to be out of the way altogether.
    delete entities.queen;
    await page.tryAgain(page.problems[0]);
    expect(entities.queen.content).toBe("Rules now.");
    expect(page.problems).toEqual([]);
  });

  it("reports changes to an entry that is gone", async () => {
    await changeKing("New.");
    await fromChatGPT([queen, link]);
    const { page, entities, write } = openPage();
    delete entities.king;
    await page.save();
    expect(page.problems.map(({ kind, problem }) => [kind, problem])).toEqual([
      ["edit", "missing"],
      ["link", "missing"],
    ]);
    expect(entities.queen).toBeDefined();
    expect(write).not.toHaveBeenCalled();
  });

  it("waits while the entry is being edited, and tries again", async () => {
    await changeKing("New.");
    await fromChatGPT([queen, link]);
    const { page, entities, editing, tell, stopped } = openPage();
    page.start();
    editing.add("king");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await page.save();
    expect(entities).toMatchObject({ king: { content: "Old." } });
    // The new entry is saved, but its link to the edited one has to wait.
    expect(entities.queen).toMatchObject({ connections: [] });
    expect(await waiting()).toMatchObject([{ kind: "edit" }, { kind: "link" }]);
    editing.clear();
    vi.advanceTimersByTime(15_000);
    vi.useRealTimers();
    await vi.waitFor(async () => expect(await waiting()).toEqual([]));
    expect(entities.king.content).toBe("New.");
    expect(entities.queen.connections).toHaveLength(1);

    // The worker says when there is more.
    await fromChatGPT([
      send("create_entity", { title: "Jack", requestId: "c2" }),
    ]);
    tell();
    await vi.waitFor(async () => expect(await waiting()).toEqual([]));
    page.stop();
    expect(stopped).toHaveBeenCalledOnce();
  });

  it("touches nothing in another vault, as a guest or while loading", async () => {
    await changeKing("New.");
    const { page, notes, entities } = openPage();
    for (const patch of [
      { activeVaultId: "b" },
      { activeVaultId: null },
      { isGuest: true },
      { isInitialized: false },
      { status: "loading" as const },
      { status: "error" as const },
    ]) {
      const before = { ...notes };
      Object.assign(notes, patch);
      await page.save();
      Object.assign(notes, before);
    }
    expect(entities.king.content).toBe("Old.");
    expect(await waiting()).toHaveLength(1);
  });

  it("stops when the user opens another vault halfway", async () => {
    await changeKing("New.");
    const { page, notes, entities } = openPage();
    notes.loadEntityContent.mockImplementationOnce(async () => {
      notes.activeVaultId = "b";
    });
    await page.save();
    expect(entities.king.content).toBe("Old.");
    expect(await waiting()).toMatchObject([{ kind: "edit" }]);
    expect((await waiting())[0].problem).toBeUndefined();
  });

  it("creates a labelled entry in background, reflects labels on readback, reconciles, and stays idempotent on close-after-save", async () => {
    const labelled = send("create_entity", {
      requestId: "c-lbl",
      title: "Smuggler Cove",
      content: "Hidden bay.",
      labels: ["  Publishing ", "publishing", "hidden"],
    });
    const [stored] = await fromChatGPT([labelled]);
    expect(stored).toMatchObject({ status: "stored", id: "smuggler-cove" });

    const readAnswers = await fromChatGPT(
      [],
      [get("smuggler-cove"), { name: "list_labels", value: "{}" }],
    );
    const note = readAnswers.find((item) => item.id === "smuggler-cove");
    const listed = readAnswers.find((item) => !item.id);
    expect(note).toMatchObject({
      id: "smuggler-cove",
      labels: ["publishing", "hidden"],
      hiddenFromPlayers: true,
    });
    expect(listed.labels).toEqual([
      { label: "hidden", count: 1, hiddenCount: 1 },
      { label: "publishing", count: 1, hiddenCount: 1 },
    ]);

    const row = await waiting();
    const { page, entities, notes } = openPage();
    await page.save();
    expect(entities["smuggler-cove"]).toMatchObject({
      title: "Smuggler Cove",
      content: "Hidden bay.",
      labels: ["publishing", "hidden"],
    });
    expect(await waiting()).toEqual([]);

    // Simulate page closing right after save before deleting the waiting row.
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + "a",
      value: row,
      updatedAt: 1,
    });
    const createdCalls = notes.entityStore.createEntity.mock.calls.length;
    await page.save();
    expect(await waiting()).toEqual([]);
    expect(page.problems).toEqual([]);
    expect(notes.entityStore.createEntity).toHaveBeenCalledTimes(createdCalls);

    // If an entry with the same title already exists with different labels, surface a conflict.
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + "a",
      value: row,
      updatedAt: 2,
    });
    entities["smuggler-cove"].labels = ["different"];
    await page.save();
    expect(page.problems).toMatchObject([
      { kind: "entry", id: "smuggler-cove", problem: "conflict" },
    ]);
  });

  it("reconciles background update_entity_labels, chains with edits, merges conflicts additively, and stays idempotent on close-after-save", async () => {
    const initial = await readKing();
    const labelCmd = send("update_entity_labels", {
      id: "king",
      revision: initial.revision,
      requestId: "lbl-bg-1",
      add: ["  Royalty ", "hidden"],
    });
    const [storedLabels] = await fromChatGPT([labelCmd]);
    expect(storedLabels).toMatchObject({
      status: "stored",
      id: "king",
      labels: ["royalty", "hidden"],
    });

    const readAnswers = await fromChatGPT(
      [],
      [
        get("king"),
        { name: "list_labels", value: "{}" },
        send("search_entities", { labels: ["royalty"] }),
      ],
    );
    const kingAfterLabels = readAnswers.find((item) => item.id === "king");
    const listed = readAnswers.find((item) => Array.isArray(item.labels));
    const searched = readAnswers.find((item) => Array.isArray(item.results));
    expect(kingAfterLabels).toMatchObject({
      id: "king",
      labels: ["royalty", "hidden"],
      hiddenFromPlayers: true,
    });
    expect(listed.labels).toEqual([
      { label: "hidden", count: 1, hiddenCount: 1 },
      { label: "royalty", count: 1, hiddenCount: 1 },
    ]);
    expect(searched.results).toEqual([
      expect.objectContaining({
        id: "king",
        hiddenFromPlayers: true,
        labels: ["royalty", "hidden"],
      }),
    ]);

    // Chain an update_entity after the label change using the updated revision.
    const [storedEdit] = await fromChatGPT([
      send("update_entity", {
        id: "king",
        revision: kingAfterLabels.revision,
        requestId: "edit-after-lbl",
        field: "content",
        body: "Updated content.",
      }),
    ]);
    expect(storedEdit).toMatchObject({ status: "stored", id: "king" });

    const waitingRow = await waiting();
    const firstPage = openPage();
    const initialVisibility = firstPage.entities.king.visibility;
    await firstPage.page.save();
    expect(firstPage.entities.king).toMatchObject({
      content: "Updated content.",
      lore: "S",
      labels: ["royalty", "hidden"],
    });
    expect(firstPage.entities.king.visibility).toBe(initialVisibility);
    expect(await waiting()).toEqual([]);

    // Close-after-save idempotency: re-putting the saved row completes without rewriting.
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + "a",
      value: waitingRow,
      updatedAt: 2,
    });
    const updateCount = firstPage.notes.updateEntity.mock.calls.length;
    await firstPage.page.save();
    expect(await waiting()).toEqual([]);
    expect(firstPage.page.problems).toEqual([]);
    expect(firstPage.notes.updateEntity).toHaveBeenCalledTimes(updateCount);

    // Conflict + additive useTheirs: user added "canon" and edited content offline.
    const nextRead = await readKing();
    const [storedSecond] = await fromChatGPT([
      send("update_entity_labels", {
        id: "king",
        revision: nextRead.revision,
        requestId: "lbl-bg-2",
        add: ["publishing"],
      }),
    ]);
    expect(storedSecond.status).toBe("stored");

    const secondPage = openPage();
    secondPage.entities.king.labels = ["canon"];
    secondPage.entities.king.content = "User offline edit.";
    await secondPage.page.save();
    expect(secondPage.page.problems).toMatchObject([
      { kind: "labels", problem: "conflict" },
    ]);

    await secondPage.page.useTheirs(secondPage.page.problems[0]);
    expect(secondPage.entities.king.labels).toEqual(["canon", "publishing"]);
    expect(secondPage.entities.king.content).toBe("User offline edit.");
    expect([secondPage.page.problems, await waiting()]).toEqual([[], []]);

    // Discard leaves labels unchanged.
    await fromChatGPT([
      send("update_entity_labels", {
        id: "king",
        revision: (await readKing()).revision,
        requestId: "lbl-bg-3",
        add: ["discarded"],
      }),
    ]);
    const thirdPage = openPage();
    thirdPage.entities.king.labels = ["mine"];
    await thirdPage.page.save();
    expect(thirdPage.page.problems).toMatchObject([
      { kind: "labels", problem: "conflict" },
    ]);
    await thirdPage.page.discard(thirdPage.page.problems[0]);
    expect(thirdPage.entities.king.labels).toEqual(["mine"]);
    expect([thirdPage.page.problems, await waiting()]).toEqual([[], []]);

    // Missing entity surfaces problem: "missing" without calling writeLabels.
    await fromChatGPT([
      send("update_entity_labels", {
        id: "king",
        revision: (await readKing()).revision,
        requestId: "lbl-bg-4",
        add: ["ghost"],
      }),
    ]);
    const fourthPage = openPage();
    delete fourthPage.entities.king;
    await fourthPage.page.save();
    expect(fourthPage.page.problems).toMatchObject([
      { kind: "labels", problem: "missing" },
    ]);
    expect(fourthPage.writeLabels).not.toHaveBeenCalled();

    // visibility: "hidden" precedence over removing "hidden" / adding "revealed".
    const secret = createEntity(
      "Secret",
      "note",
      { content: "Vault secret.", visibility: "hidden", labels: ["hidden"] },
      {},
    );
    await cacheService.set("a:secret.md", 1, secret);
    const [secretRead] = await fromChatGPT([], [get("secret")]);
    const [secretStored] = await fromChatGPT([
      send("update_entity_labels", {
        id: "secret",
        revision: secretRead.revision,
        requestId: "lbl-secret-1",
        add: ["revealed"],
        remove: ["hidden"],
      }),
    ]);
    expect(secretStored).toMatchObject({
      status: "stored",
      id: "secret",
      labels: ["revealed"],
    });
    const [secretAfter] = await fromChatGPT([], [get("secret")]);
    expect(secretAfter).toMatchObject({
      id: "secret",
      labels: ["revealed"],
      hiddenFromPlayers: true,
    });
  });

  it("keeps an image-transfer change queued until the share handler adopts it", async () => {
    const [stored] = await fromChatGPT([
      send("request_image_transfer", {
        requestId: "img-bg-1",
        entityId: "king",
        intent: "add",
      }),
    ]);
    expect(stored.status).toBe("stored");
    expect((await waiting()).length).toBe(1);

    let ready = false;
    const adopted: string[] = [];
    const { notes, write, writeLabels, writeAliases } = openPage();
    const page = new ChatBridgeChanges({
      notes,
      write,
      writeLabels,
      writeAliases,
      writeMove: vi.fn(vaultMover(notes, () => false)),
      create: vaultCreator(notes, () => false),
      alone: (run) => run(),
      listen: () => () => {},
      notify: vi.fn(),
      onImageTransfer: (change) => {
        if (!ready) return false;
        adopted.push(change.transferId);
        return true;
      },
    });

    await page.save();
    expect(adopted).toEqual([]);
    expect((await waiting()).length).toBe(1);

    ready = true;
    await page.save();
    expect(adopted).toEqual([stored.transferId]);
    expect(await waiting()).toEqual([]);
  });

  it("holds queued writes without applying if grant is revoked, expired, downgraded to read, or vaultId mismatches (#6701, #6746)", async () => {
    const now = Date.now();
    const makeRegistry = (grantPatch: Record<string, unknown> = {}) => ({
      schemaVersion: 1,
      migratedFromLegacy: false,
      syncVersion: 1,
      connections: {
        k1: {
          connectionId: "k1",
          sessionKey: "k1",
          clientId: "client-1",
          clientName: "ChatGPT",
          oauthScopeCeiling: "read_write",
          createdAt: now - 1000,
          expiresAt: now + 60_000,
          version: 1,
        },
      },
      grants: {
        "g-a": {
          grantId: "g-a",
          connectionId: "k1",
          vaultId: "a",
          scope: "read_write",
          createdAt: now - 1000,
          updatedAt: now - 1000,
          expiresAt: now + 60_000,
          consentVersion: 1,
          imagesConsented: true,
          version: 1,
          ...grantPatch,
        },
      },
    });

    await changeKing("ShouldNotApply-Revoked", "e-rev");
    const queuedRev = await waiting();
    expect(queuedRev).toHaveLength(1);
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + "a",
      value: [{ ...queuedRev[0], vaultId: "a", grantId: "g-a" }],
      updatedAt: now,
    });
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry({
        revokedAt: now - 100,
        revokedReason: "user_revoked",
      }),
      updatedAt: now,
    });
    const p1 = openPage();
    await p1.page.save();
    expect(p1.entities.king.content).toBe("Old.");
    expect(p1.write).not.toHaveBeenCalled();
    expect(await waiting()).toMatchObject([
      { requestId: "e-rev", problem: "ended" },
    ]);
    await entityDb.appSettings.delete(CHAT_BRIDGE_CHANGES_PREFIX + "a");

    // Downgraded to read -> held without applying
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry(),
      updatedAt: now,
    });
    await changeKing("ShouldNotApply-ReadOnly", "e-ro");
    const queuedRo = await waiting();
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + "a",
      value: [{ ...queuedRo[0], vaultId: "a", grantId: "g-a" }],
      updatedAt: now,
    });
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry({ scope: "read" }),
      updatedAt: now,
    });
    const p2 = openPage();
    await p2.page.save();
    expect(p2.entities.king.content).toBe("Old.");
    expect(p2.write).not.toHaveBeenCalled();
    expect(await waiting()).toMatchObject([
      { requestId: "e-ro", problem: "ended" },
    ]);
    await entityDb.appSettings.delete(CHAT_BRIDGE_CHANGES_PREFIX + "a");

    // Expired grant -> held without applying
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry(),
      updatedAt: now,
    });
    await changeKing("ShouldNotApply-Expired", "e-exp");
    const queuedExp = await waiting();
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + "a",
      value: [{ ...queuedExp[0], vaultId: "a", grantId: "g-a" }],
      updatedAt: now,
    });
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry({ expiresAt: now - 1 }),
      updatedAt: now,
    });
    const p3 = openPage();
    await p3.page.save();
    expect(p3.entities.king.content).toBe("Old.");
    expect(p3.write).not.toHaveBeenCalled();
    expect(await waiting()).toMatchObject([
      { requestId: "e-exp", problem: "ended" },
    ]);
    await entityDb.appSettings.delete(CHAT_BRIDGE_CHANGES_PREFIX + "a");

    // Mismatched vaultId on queued change -> held without applying and useTheirs also blocks
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry(),
      updatedAt: now,
    });
    const p4 = openPage();
    const wrongVaultChange = {
      ...queuedExp[0],
      vaultId: "vault-b",
      grantId: "g-a",
    };
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + "a",
      value: [wrongVaultChange],
      updatedAt: now,
    });
    await p4.page.save();
    expect(p4.entities.king.content).toBe("Old.");
    expect(p4.write).not.toHaveBeenCalled();
    await p4.page.useTheirs(wrongVaultChange);
    await p4.page.add([wrongVaultChange]);
    expect(p4.entities.king.content).toBe("Old.");
    expect(p4.write).not.toHaveBeenCalled();
    expect(await waiting()).toMatchObject([{ problem: "other-vault" }]);
  });
});
