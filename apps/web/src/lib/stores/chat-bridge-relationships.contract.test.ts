import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  edgeRefsOf,
  edgeTokensOf,
  type EdgeLink,
} from "chat-bridge-engine/src/edges";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_CHANGES_PREFIX,
} from "../config/chat-bridge";
import { handleChatPush } from "../service-worker/chat-answers";
import { cacheService } from "../services/cache.svelte";
import {
  createMockOpfs,
  makeEnvelope,
} from "../services/chat-bridge-vault-test-helpers";
import { createInactiveVaultCommitRelationship } from "../services/chat-bridge-vault-relationships";
import { readInactiveVaultEntity } from "../services/chat-bridge-vault-read";
import type { InactiveVaultAccessDeps } from "../services/chat-bridge-vault-types";
import { installFakeWebLocks } from "../../tests/mocks/web-locks";
import { entityDb } from "../utils/entity-db";
import { stringifyEntity } from "../utils/markdown";
import { ChatBridgeChanges } from "./chat-bridge-changes.svelte";
import { vaultRelationshipWriter } from "./chat-bridge-relationship-write";
import { createEntity } from "./vault/entities";

// The same commands through all three ways into a vault, with the real
// writers. Only the relay and the vault's files are made up.
type Entry = ReturnType<typeof createEntity>;
type Command = Parameters<ReturnType<typeof vaultRelationshipWriter>>[0];

const LINKS = [
  { target: "duke", type: "enemy", label: "Rival", strength: 0.5 },
  { target: "duke", type: "enemy", label: "Cousin", strength: 1 },
  { target: "queen", type: "friendly", strength: 1 },
] as Entry["connections"];

const people = (): Record<string, Entry> => {
  const entities: Record<string, Entry> = {};
  for (const title of ["King", "Duke", "Queen"]) {
    const entry = createEntity(title, "character", { content: "Old." }, {});
    entities[entry.id] = { ...entry, _path: [`${entry.id}.md`] };
  }
  entities.king.connections = structuredClone(LINKS);
  return entities;
};
/** Without keys that have no value, which a file does not keep. */
const plain = (links: Entry["connections"]) =>
  JSON.parse(JSON.stringify(links));

const named = async (
  command: Record<string, unknown>,
  links: EdgeLink[] = LINKS,
  at = 0,
) =>
  ({
    requestId: "r1",
    sourceId: "king",
    targetId: links[at].target,
    ...(await edgeTokensOf(edgeRefsOf("king", links)[at].edge)),
    ...command,
  }) as Command;

async function ask(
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
const store = async ({ name, ...args }: Command) =>
  (await ask([{ name, value: JSON.stringify(args) }]))[0];
const waiting = async () =>
  (await entityDb.appSettings.get(CHAT_BRIDGE_CHANGES_PREFIX + "a"))?.value ??
  [];

function openVault() {
  const entities = people();
  const editing = new Set<string>();
  const notes = {
    entities,
    activeVaultId: "a" as string | null,
    isInitialized: true,
    isGuest: false,
    status: "idle" as const,
    loadEntityContent: vi.fn(async (_id: string) => {}),
    isContentVerified: () => true,
    confirmSaved: vi.fn(async (_id: string, _vaultId: string) => true),
    updateEntity: vi.fn(async (id: string, patch: Partial<Entry>) => {
      entities[id] = { ...entities[id], ...patch };
      return true;
    }),
  };
  const onRemoved = vi.fn();
  const write = vaultRelationshipWriter(
    notes as never,
    (id) => editing.has(id),
    onRemoved,
  );
  const page = new ChatBridgeChanges({
    notes: notes as never,
    writeRelationship: write,
    alone: (run) => run(),
    listen: () => () => {},
    notify: vi.fn(),
  });
  return { entities, editing, notes, onRemoved, write, page };
}

function closedVault() {
  const opfs = createMockOpfs();
  for (const entry of Object.values(people()))
    opfs.seedFile(
      ["vaults", "b", `${entry.id}.md`],
      stringifyEntity(entry),
      1000,
    );
  const deps: InactiveVaultAccessDeps = {
    getOpfsRoot: async () => opfs.rootHandle,
    getVaultRecord: async () => ({ id: "b" }) as never,
    isAiDisabled: async () => false,
    isGrantValid: async () => true,
    db: entityDb,
    getCodexDb: async () => {
      throw new Error("offline");
    },
    updateLastInternalChange: vi.fn().mockResolvedValue(undefined),
    notifyVaultUpdated: vi.fn(),
    now: () => 2000,
  };
  const envelope = makeEnvelope("b");
  return {
    deps,
    write: createInactiveVaultCommitRelationship(envelope, deps),
    links: async () => {
      const read = await readInactiveVaultEntity("b", "king", deps, envelope);
      if (!read.ok) throw new Error(read.errorCode);
      return plain((read.value as Entry).connections);
    },
  };
}

const always = () => true;
let locks: ReturnType<typeof installFakeWebLocks>;

beforeEach(async () => {
  locks = installFakeWebLocks();
  for (const entry of Object.values(people()))
    await cacheService.set(`a:${entry.id}.md`, 1, entry);
  await entityDb.appSettings.bulkPut([
    { key: CHAT_BRIDGE_AI_DISABLED_KEY, value: false, updatedAt: 1 },
    {
      key: CHAT_BRIDGE_BACKGROUND_KEY,
      value: {
        key: "k1",
        relayUrl: "https://relay",
        grant: { vaultId: "a", expiresAt: Date.now() + 60_000 },
        defaultVisibility: "visible",
        canWrite: true,
      },
      updatedAt: 1,
    },
  ]);
});
afterEach(async () => {
  locks.restore();
  await Promise.all(entityDb.tables.map((table) => table.clear()));
  vi.restoreAllMocks();
});

describe("relationship changes from a chat app", () => {
  const cases: [string, Record<string, unknown>, unknown[]][] = [
    [
      "update",
      {
        name: "update_relationship",
        relation: "friendly",
        label: null,
        hidden: true,
      },
      [
        { target: "duke", type: "friendly", strength: 0.5, hidden: true },
        LINKS[1],
        LINKS[2],
      ],
    ],
    ["delete", { name: "delete_relationship" }, [LINKS[1], LINKS[2]]],
  ];

  it.each(cases)(
    "%s gives the same links and answer in every vault",
    async (_name, fields, expected) => {
      const command = await named(fields);
      const open = openVault();
      const saved = await open.write(command, always);
      expect(saved).toMatchObject({ status: "saved", id: "king" });
      expect(plain(open.entities.king.connections)).toEqual(expected);

      const closed = closedVault();
      expect(await closed.write(command, always)).toEqual(saved);
      expect(await closed.links()).toEqual(expected);

      const answer = await store(command);
      expect(answer).toMatchObject({ ...saved, status: "stored" });
      const later = openVault();
      await later.page.settle();
      expect(plain(later.entities.king.connections)).toEqual(expected);
      expect(await waiting()).toEqual([]);
    },
  );

  it("shows in the graph analysis before the page has saved it", async () => {
    const graph = async () =>
      JSON.stringify(await ask([], [{ name: "analyze_graph", value: "{}" }]));
    const before = await graph();
    const command = await named({ name: "delete_relationship" }, LINKS, 2);
    expect((await store(command)).status).toBe("stored");
    expect(await graph()).not.toBe(before);
  });

  it("is not lost or repeated when the page closes just after saving", async () => {
    await store(await named({ name: "delete_relationship" }));
    const [change] = await waiting();
    const { page, entities, notes } = openVault();
    // As the first page left it: saved, but still in the list.
    entities.king.connections = structuredClone(LINKS).slice(1);
    await page.settle();
    expect(notes.updateEntity).not.toHaveBeenCalled();
    expect(notes.confirmSaved).toHaveBeenCalledWith("king", "a");
    expect(change.kind).toBe("relationship");
    expect(await waiting()).toEqual([]);
  });

  it("answers a repeat from the receipt once the change is in the vault", async () => {
    const command = await named({ name: "delete_relationship" });
    await store(command);
    await openVault().page.settle();
    expect(await store(command)).toMatchObject({ status: "saved" });
    expect(await waiting()).toEqual([]);
  });

  it("tells a cloud pull that both entries have a waiting change", async () => {
    await store(await named({ name: "delete_relationship" }));
    const { page } = openVault();
    expect(await page.readPendingEntityIds("a")).toEqual(
      new Set(["king", "duke"]),
    );
  });

  it("cannot be discarded once it is being written", async () => {
    await store(await named({ name: "delete_relationship" }));
    const [change] = await waiting();
    const { page, notes } = openVault();
    const discarded: boolean[] = [];
    notes.updateEntity.mockImplementation(async (id, patch) => {
      discarded.push(await page.discard(change));
      notes.entities[id] = { ...notes.entities[id], ...patch };
      return true;
    });
    await page.settle();
    expect(discarded).toEqual([false]);
    expect(plain(notes.entities.king.connections)).toEqual(LINKS.slice(1));
  });

  it("keeps the user's own version and asks them", async () => {
    await store(
      await named({ name: "update_relationship", relation: "friendly" }),
    );
    const { page, entities, notes } = openVault();
    entities.king.connections[0].label = "Nemesis";
    await page.settle();
    expect(notes.updateEntity).not.toHaveBeenCalled();
    expect(await waiting()).toMatchObject([
      { kind: "relationship", problem: "conflict" },
    ]);
  });

  it("says that the entry is gone", async () => {
    await store(await named({ name: "delete_relationship" }));
    const { page, entities } = openVault();
    delete entities.king;
    await page.settle();
    expect(await waiting()).toMatchObject([{ problem: "missing" }]);
  });
});

describe("the writer for the open vault", () => {
  const remove = () => named({ name: "delete_relationship" });

  it("tells the app about a removed link, but not about a changed one", async () => {
    const { write, onRemoved } = openVault();
    await write(
      await named({ name: "update_relationship", hidden: true }),
      always,
    );
    expect(onRemoved).not.toHaveBeenCalled();
    await write(await named({ name: "delete_relationship" }, LINKS, 1), always);
    expect(onRemoved).toHaveBeenCalledExactlyOnceWith({
      vaultId: "a",
      sourceId: "king",
      targetId: "duke",
      connectionType: "enemy",
    });
  });

  it("does not write over an entry that is being edited", async () => {
    const { write, editing, notes } = openVault();
    editing.add("king");
    expect(await write(await remove(), always)).toEqual({ status: "editing" });
    expect(notes.updateEntity).not.toHaveBeenCalled();
  });

  it.each([
    ["another vault opens", "unavailable"],
    ["the user edits the links", "conflict"],
    ["the user opens the editor", "editing"],
    ["the share ends", "unavailable"],
  ])("writes nothing when %s while it works", async (event, status) => {
    const { write, editing, notes, entities } = openVault();
    let isCurrent = true;
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    const command = await remove();
    vi.spyOn(crypto.subtle, "digest").mockImplementation((...args) => {
      if (event === "another vault opens") notes.activeVaultId = "b";
      else if (event === "the user opens the editor") editing.add("king");
      else if (event === "the share ends") isCurrent = false;
      else
        entities.king = {
          ...entities.king,
          connections: [...LINKS, { ...LINKS[2], target: "duke" }],
        };
      return digest(...args);
    });
    expect((await write(command, () => isCurrent)).status).toBe(status);
    expect(notes.updateEntity).not.toHaveBeenCalled();
  });

  it("refuses another vault than the client expects", async () => {
    const { write, notes } = openVault();
    const command = { ...(await remove()), expectedVaultId: "b" };
    expect(await write(command, always)).toEqual({ status: "unavailable" });
    expect(notes.updateEntity).not.toHaveBeenCalled();
  });

  it.each([
    ["a guest", { isGuest: true }],
    ["a vault that is still loading", { isInitialized: false }],
    [
      "text that was not read from the file",
      { isContentVerified: () => false },
    ],
  ])("writes nothing for %s", async (_name, state) => {
    const { write, notes } = openVault();
    Object.assign(notes, state);
    expect(await write(await remove(), always)).toEqual({
      status: "unavailable",
    });
    expect(notes.updateEntity).not.toHaveBeenCalled();
  });

  it("does not claim that an unchanged link is saved before it is", async () => {
    const { write, notes } = openVault();
    const command = await named({
      name: "update_relationship",
      relation: "enemy",
    });
    expect(await write(command, always)).toMatchObject({ status: "saved" });
    notes.confirmSaved.mockResolvedValue(false);
    expect(await write(command, always)).toEqual({ status: "unknown" });
    expect(notes.updateEntity).not.toHaveBeenCalled();
  });

  it("does not claim a save that did not reach the disk", async () => {
    const { write, notes, onRemoved } = openVault();
    notes.confirmSaved.mockResolvedValue(false);
    expect(await write(await remove(), always)).toEqual({ status: "unknown" });
    expect(onRemoved).not.toHaveBeenCalled();
  });
});

describe("the writer for a vault that is not open", () => {
  it("lets only one of two conflicting changes through", async () => {
    const { write, links } = closedVault();
    const answers = await Promise.all([
      write(await named({ name: "delete_relationship" }), always),
      write(await named({ name: "update_relationship", label: "Foe" }), always),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([
      "conflict",
      "saved",
    ]);
    expect((await links()).length).toBeGreaterThanOrEqual(2);
  });

  it("does not say that nothing changed when a later step failed", async () => {
    const { write, links } = closedVault();
    vi.spyOn(entityDb, "transaction").mockRejectedValue(new Error("full"));
    const command = await named({ name: "delete_relationship" });
    expect(await write(command, always)).toEqual({ status: "unknown" });
    vi.mocked(entityDb.transaction).mockRestore();
    expect(await links()).toEqual(LINKS.slice(1));
  });

  it("writes nothing for another vault, or when the share ends midway", async () => {
    const { write, links } = closedVault();
    const command = await named({ name: "delete_relationship" });
    expect(await write({ ...command, expectedVaultId: "a" }, always)).toEqual({
      status: "unavailable",
    });
    let isCurrent = true;
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    const spy = vi
      .spyOn(crypto.subtle, "digest")
      .mockImplementation((...args) => {
        isCurrent = false;
        return digest(...args);
      });
    expect(await write(command, () => isCurrent)).toEqual({
      status: "unavailable",
    });
    spy.mockRestore();
    expect(await links()).toEqual(LINKS);
  });

  it("writes nothing for an ended grant, an open editor or a missing entry", async () => {
    const { write, links, deps } = closedVault();
    const command = await named({ name: "delete_relationship" });
    expect(await write({ ...command, sourceId: "nobody" }, always)).toEqual({
      status: "invalid",
      reason: "missing_entity",
    });
    deps.isEntityEditing = () => true;
    expect(await write(command, always)).toEqual({ status: "editing" });
    deps.isEntityEditing = () => false;
    deps.isGrantValid = async () => false;
    expect(await write(command, always)).toEqual({ status: "unavailable" });
    deps.isGrantValid = async () => true;
    expect(await links()).toEqual(LINKS);
    expect(deps.notifyVaultUpdated).not.toHaveBeenCalled();
  });
});
