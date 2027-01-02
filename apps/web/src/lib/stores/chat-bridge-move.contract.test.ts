import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatBridgeConnection, type BridgeSocket } from "chat-bridge-engine";
import { buildEntityTree } from "../components/explorer/entityTree";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_CHANGES_PREFIX,
} from "../config/chat-bridge";
import { handleChatPush } from "../service-worker/chat-answers";
import { cacheService } from "../services/cache.svelte";
import { installFakeWebLocks } from "../../tests/mocks/web-locks";
import { entityDb } from "../utils/entity-db";
import { createVaultNoteSource } from "./chat-bridge.svelte";
import { ChatBridgeChanges } from "./chat-bridge-changes.svelte";
import { vaultCreator } from "./chat-bridge-create";
import { vaultLabelWriter, vaultMover, vaultWriter } from "./chat-bridge-write";
import {
  createEntity,
  updateEntity as applyVaultUpdate,
} from "./vault/entities";
import { EntityIndexMaintainer } from "./vault/entity-index-maintainer.svelte";
import type { LocalEntity } from "./vault/types";

const VAULT_ID = "ashford-vault";

function seedWorldEntities(): Record<string, LocalEntity> {
  const entities: Record<string, LocalEntity> = {};
  const put = (
    id: string,
    type: LocalEntity["type"],
    title: string,
    data: Partial<LocalEntity>,
  ) => {
    entities[id] = createEntity(title, type, { id, ...data }, entities);
  };

  put("ashford", "location", "Ashford", {
    content: "Market town on the river.",
    lore: "Smuggling hub.",
    labels: ["region"],
    _path: ["ashford.md"],
  });
  put("winebridge", "location", "Winebridge District", {
    parent: "ashford",
    content: "Brick warehouses and old bridges.",
    labels: ["district"],
    _path: ["winebridge.md"],
  });
  put("crooked-copper", "location", "The Crooked Copper", {
    parent: "ashford",
    content: "Dockside tavern.",
    lore: "Secret river sluice in the cellar.",
    labels: ["tavern", "zine-issue-1"],
    aliases: ["The Copper"],
    image: "images/crooked-copper.webp",
    thumbnail: "images/crooked-copper-thumb.webp",
    images: [
      {
        id: "img_copper_1",
        image: "images/crooked-copper.webp",
        role: "exterior",
        visibility: "visible",
        createdAt: 10,
        updatedAt: 10,
      },
    ],
    connections: [
      { target: "ashford", type: "located_in", label: "ward", strength: 1 },
    ],
    visibility: "visible",
    _path: ["crooked-copper.md"],
  });
  put("malkin-stables", "location", "Malkin's Stables", {
    parent: "ashford",
    content: "Post horses and wainwright.",
    lore: "Owner owes the guild.",
    labels: ["stables"],
    _path: ["malkin-stables.md"],
  });
  put("copper-cellar", "location", "Copper Cellar", {
    parent: "crooked-copper",
    content: "Casks and traps.",
    lore: "Leads to the river.",
    visibility: "hidden",
    labels: ["hidden"],
    _path: ["copper-cellar.md"],
  });
  put("nested-subdir", "note", "Nested Subdir Note", {
    parent: "ashford",
    content: "Stored inside a folder.",
    _path: ["ashford", "nested-subdir.md"],
  });
  return entities;
}

function createVaultHarness() {
  let entities = seedWorldEntities();
  const indexes = new EntityIndexMaintainer();
  indexes.rebuildIndexes(entities);
  const dispose = () => {};

  const editing = new Set<string>();
  const notes = {
    get entities() {
      return entities;
    },
    get allEntities() {
      return Object.values(entities);
    },
    activeVaultId: VAULT_ID as string | null,
    defaultVisibility: "visible" as const,
    isInitialized: true,
    isGuest: false,
    status: "idle" as "idle" | "loading" | "saving" | "error",
    loadEntityContent: vi.fn(async () => {}),
    isContentVerified: () => true,
    confirmSaved: vi.fn(async (_id: string, _vaultId: string) => true),
    readFullEntity: vi.fn(async (id: string) => entities[id] ?? null),
    updateEntity: vi.fn(
      async (id: string, patch: Partial<LocalEntity>): Promise<boolean> => {
        const prev = entities[id];
        if (!prev) return false;
        const prevEntities = entities;
        const nextRes = applyVaultUpdate(entities, id, patch);
        if (!nextRes.updated) return false;
        entities = nextRes.entities;
        indexes.handleEntitiesUpdate(prevEntities, entities);
        notes.status = "saving";
        return true;
      },
    ),
    entityStore: {
      get entities() {
        return entities;
      },
      createEntity: vi.fn(async (type: string, title: string, data: any) => {
        const prevEntities = entities;
        const entry = createEntity(title, type, data, entities);
        entities = { ...entities, [entry.id]: entry };
        indexes.handleEntitiesUpdate(prevEntities, entities);
        return entry.id;
      }),
    },
  };
  return {
    notes,
    indexes,
    editing,
    getEntities: () => entities,
    dispose,
  };
}

class MemorySocket implements BridgeSocket {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  private seq = 0;
  private pending = new Map<
    string,
    (reply: { id: string; text?: string; refused?: boolean }) => void
  >();

  send(data: string): void {
    if (data === "ping") {
      queueMicrotask(() => this.onmessage?.({ data: "pong" }));
      return;
    }
    const msg = JSON.parse(data) as {
      id?: string;
      text?: string;
      refused?: boolean;
    };
    if (msg.id && this.pending.has(msg.id)) {
      const resolveReply = this.pending.get(msg.id)!;
      this.pending.delete(msg.id);
      resolveReply({ id: msg.id, text: msg.text, refused: msg.refused });
    }
  }

  close(): void {
    this.onclose?.();
  }

  emit(payload: object): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  ask(name: string, value: string) {
    const id = `fg-${++this.seq}`;
    return new Promise<{ id: string; text?: string; refused?: boolean }>(
      (resolveReply) => {
        this.pending.set(id, resolveReply);
        this.emit({ type: "read", id, name, value });
      },
    );
  }
}

async function seedIndexedDbVault() {
  const entities = seedWorldEntities();
  for (const entry of Object.values(entities)) {
    const relPath = (entry._path ?? [`${entry.id}.md`]).join("/");
    await cacheService.set(`${VAULT_ID}:${relPath}`, 1, entry);
  }
  // Saved with the share: without it, the service worker assumes AI is off.
  await entityDb.appSettings.put({
    key: CHAT_BRIDGE_AI_DISABLED_KEY,
    value: false,
    updatedAt: 1,
  });
  await entityDb.appSettings.put({
    key: CHAT_BRIDGE_BACKGROUND_KEY,
    value: {
      key: "k-move",
      relayUrl: "https://relay.test",
      grant: { vaultId: VAULT_ID, expiresAt: Date.now() + 60_000 },
      defaultVisibility: "visible",
      canWrite: true,
    },
    updatedAt: 1,
  });
}

async function runBackgroundPush(
  changes: { name: string; value: string }[],
  reads: { name: string; value: string }[] = [],
) {
  const byId: Record<string, any> = {};
  const notifications: Array<{ title: string; options?: object }> = [];
  let given = false;
  await handleChatPush({
    showNotification: async (title, options) => {
      notifications.push({ title, options });
    },
    fetch: async (url, init) => {
      if (url.endsWith("/take")) {
        const work = given
          ? { reads: [], changes: [] }
          : {
              reads: reads.map((r, i) => ({ id: `r${i}`, ...r })),
              changes: changes.map((c, i) => ({ id: `c${i}`, ...c })),
            };
        given = true;
        return Response.json({ ...work, writes: 0 });
      }
      const entry = Object.fromEntries(init.body as URLSearchParams) as {
        id: string;
        text?: string;
        refused?: string;
      };
      byId[entry.id] = entry.refused
        ? { refused: true }
        : JSON.parse(entry.text!);
      return new Response(null, { status: 204 });
    },
  });
  return {
    changes: changes.map((_, i) => byId[`c${i}`]),
    reads: reads.map((_, i) => byId[`r${i}`]),
    notifications,
  };
}

const cmd = (name: string, args: string | object) => ({
  name,
  value: typeof args === "string" ? args : JSON.stringify(args),
});

const waiting = async () =>
  (await entityDb.appSettings.get(CHAT_BRIDGE_CHANGES_PREFIX + VAULT_ID))
    ?.value ?? [];

describe("move_entity cross-layer contract", () => {
  let restoreLocks: (() => void) | undefined;
  beforeEach(async () => {
    restoreLocks = installFakeWebLocks().restore;
    await seedIndexedDbVault();
  });
  afterEach(async () => {
    restoreLocks?.();
    restoreLocks = undefined;
    await Promise.all(entityDb.tables.map((table) => table.clear()));
  });

  it("moves Ashford -> Winebridge in foreground while preserving children, artwork, labels, lore, and located_in", async () => {
    const { notes, indexes, editing, getEntities, dispose } =
      createVaultHarness();
    let socket!: MemorySocket;
    const isEditing = (id: string) => editing.has(id);
    const bridge = new ChatBridgeConnection({
      relayUrl: "https://relay.test",
      source: createVaultNoteSource(notes, () => false, {
        search: async () => [],
      }),
      commitNote: vaultWriter(notes, isEditing),
      commitLabels: vaultLabelWriter(notes, isEditing),
      commitMove: vaultMover(notes, isEditing),
      createRecord: vaultCreator(notes, isEditing),
      fetch: async (url) =>
        url.endsWith("/pair")
          ? Response.json({
              browserKey: "sess.fg",
              pairingCode: "code",
              codeExpiresAt: Date.now() + 60_000,
              expiresAt: Date.now() + 300_000,
            })
          : new Response(null, { status: 204 }),
      createSocket: () => {
        socket = new MemorySocket();
        return socket;
      },
    });
    const call = async (name: string, args: string | object) => {
      const reply = await socket.ask(
        name,
        typeof args === "string" ? args : JSON.stringify(args),
      );
      return reply.refused
        ? { refused: true as const }
        : JSON.parse(reply.text!);
    };

    try {
      await bridge.start(async () => ({ turnstile: "token" }));
      socket.emit({
        type: "state",
        pings: false,
        client: "ChatGPT",
        canWrite: true,
        expiresAt: Date.now() + 300_000,
      });

      const copperBefore = await call("get_entity", "crooked-copper");
      const stablesBefore = await call("get_entity", "malkin-stables");
      expect(copperBefore.parentId).toBe("ashford");
      expect(stablesBefore.parentId).toBe("ashford");

      const versionBefore = indexes.graphStructureVersion;
      const moveCopperRes = await call("move_entity", {
        id: "crooked-copper",
        newParentId: "winebridge",
        revision: copperBefore.revision,
        requestId: "fg-mv-1",
      });
      expect(moveCopperRes).toEqual({
        status: "saved",
        id: "crooked-copper",
        oldParentId: "ashford",
        newParentId: "winebridge",
      });

      // Replay returns cached result without rewriting; different payload conflicts.
      expect(
        await call("move_entity", {
          requestId: "fg-mv-1",
          revision: copperBefore.revision,
          newParentId: "winebridge",
          id: "crooked-copper",
        }),
      ).toEqual(moveCopperRes);
      expect(
        await call("move_entity", {
          requestId: "fg-mv-1",
          revision: copperBefore.revision,
          newParentId: null,
          id: "crooked-copper",
        }),
      ).toEqual({ status: "conflict" });

      expect(
        await call("move_entity", {
          id: "malkin-stables",
          newParentId: "winebridge",
          revision: stablesBefore.revision,
          requestId: "fg-mv-2",
        }),
      ).toEqual({
        status: "saved",
        id: "malkin-stables",
        oldParentId: "ashford",
        newParentId: "winebridge",
      });

      // Indexes, graphStructureVersion, and entity tree reflect the moves while preserving all other fields.
      expect(indexes.graphStructureVersion).toBeGreaterThan(versionBefore);
      expect(indexes.parentToChildren.ashford).toEqual([
        "winebridge",
        "nested-subdir",
      ]);
      expect(indexes.parentToChildren.winebridge).toEqual([
        "crooked-copper",
        "malkin-stables",
      ]);
      expect(indexes.parentToChildren["crooked-copper"]).toEqual([
        "copper-cellar",
      ]);

      const copperLive = getEntities()["crooked-copper"];
      expect(copperLive).toMatchObject({
        id: "crooked-copper",
        parent: "winebridge",
        content: "Dockside tavern.",
        lore: "Secret river sluice in the cellar.",
        labels: ["tavern", "zine-issue-1"],
        image: "images/crooked-copper.webp",
        visibility: "visible",
        connections: [
          { target: "ashford", type: "located_in", label: "ward", strength: 1 },
        ],
      });
      expect(getEntities()["copper-cellar"]).toMatchObject({
        parent: "crooked-copper",
        visibility: "hidden",
      });

      const tree = buildEntityTree(notes.allEntities, notes.allEntities);
      const ashfordNode = tree.find((n) => n.entity.id === "ashford")!;
      const winebridgeNode = ashfordNode.children.find(
        (n) => n.entity.id === "winebridge",
      )!;
      expect(winebridgeNode.children.map((n) => n.entity.id).sort()).toEqual([
        "crooked-copper",
        "malkin-stables",
      ]);
      const copperNode = winebridgeNode.children.find(
        (n) => n.entity.id === "crooked-copper",
      )!;
      expect(copperNode.children.map((n) => n.entity.id)).toEqual([
        "copper-cellar",
      ]);

      // Subdirectory root move is refused; root-file move to root succeeds.
      const subdirBefore = await call("get_entity", "nested-subdir");
      expect(
        await call("move_entity", {
          id: "nested-subdir",
          newParentId: null,
          revision: subdirBefore.revision,
          requestId: "fg-subdir-root",
        }),
      ).toEqual({ status: "invalid", reason: "subdirectory_root" });
      expect(getEntities()["nested-subdir"].parent).toBe("ashford");

      const copperAfter = await call("get_entity", "crooked-copper");
      expect(
        await call("move_entity", {
          id: "crooked-copper",
          newParentId: null,
          revision: copperAfter.revision,
          requestId: "fg-root",
        }),
      ).toEqual({
        status: "saved",
        id: "crooked-copper",
        oldParentId: "winebridge",
        newParentId: null,
      });
      expect(getEntities()["crooked-copper"].parent).toBeUndefined();
      expect((await call("get_entity", "crooked-copper")).parentId).toBeNull();
    } finally {
      bridge.disconnect();
      dispose();
    }
  });

  it("reconciles background Ashford -> Winebridge move through real IndexedDB, handles conflicts, cycles, discard, and close-after-save", async () => {
    const {
      reads: [copperInit, stablesInit],
    } = await runBackgroundPush(
      [],
      [
        { name: "get_entity", value: "crooked-copper" },
        { name: "get_entity", value: "malkin-stables" },
      ],
    );

    const {
      changes: [storedCopper, storedStables],
      reads: [copperAfterBg, winebridgeAfterBg],
      notifications,
    } = await runBackgroundPush(
      [
        cmd("move_entity", {
          id: "crooked-copper",
          newParentId: "winebridge",
          revision: copperInit.revision,
          requestId: "bg-mv-copper",
        }),
        cmd("move_entity", {
          id: "malkin-stables",
          newParentId: "winebridge",
          revision: stablesInit.revision,
          requestId: "bg-mv-stables",
        }),
      ],
      [
        { name: "get_entity", value: "crooked-copper" },
        { name: "get_entity", value: "winebridge" },
      ],
    );

    expect(storedCopper).toMatchObject({
      status: "stored",
      id: "crooked-copper",
      oldParentId: "ashford",
      newParentId: "winebridge",
    });
    expect(storedStables).toMatchObject({
      status: "stored",
      id: "malkin-stables",
      oldParentId: "ashford",
      newParentId: "winebridge",
    });
    expect(copperAfterBg).toMatchObject({
      parentId: "winebridge",
      labels: ["tavern", "zine-issue-1"],
      hasImage: true,
    });
    expect(winebridgeAfterBg.connections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "crooked-copper",
          relation: "is inside",
        }),
        expect.objectContaining({
          id: "malkin-stables",
          relation: "is inside",
        }),
      ]),
    );
    expect(notifications.map((n) => n.title)).toContain(
      "ChatGPT moved The Crooked Copper",
    );

    const pendingRow = await waiting();
    const { notes, indexes, editing, getEntities, dispose } =
      createVaultHarness();
    const isEditing = (id: string) => editing.has(id);
    const notify = vi.fn();
    const page = new ChatBridgeChanges({
      notes,
      write: vaultWriter(notes, isEditing),
      writeLabels: vaultLabelWriter(notes, isEditing),
      writeMove: vaultMover(notes, isEditing),
      create: vaultCreator(notes, isEditing),
      alone: (run) => run(),
      listen: () => () => {},
      notify,
    });

    try {
      await page.save();
      expect(page.problems).toEqual([]);
      expect(await waiting()).toEqual([]);
      expect(getEntities()["crooked-copper"].parent).toBe("winebridge");
      expect(getEntities()["malkin-stables"].parent).toBe("winebridge");
      expect(getEntities()["copper-cellar"].parent).toBe("crooked-copper");
      expect(indexes.parentToChildren.winebridge).toEqual([
        "crooked-copper",
        "malkin-stables",
      ]);

      // Close-after-save idempotency: re-putting the same waiting row does not re-write.
      await entityDb.appSettings.put({
        key: CHAT_BRIDGE_CHANGES_PREFIX + VAULT_ID,
        value: pendingRow,
        updatedAt: 2,
      });
      const writesBefore = notes.updateEntity.mock.calls.length;
      await page.save();
      expect(page.problems).toEqual([]);
      expect(await waiting()).toEqual([]);
      expect(notes.updateEntity).toHaveBeenCalledTimes(writesBefore);
    } finally {
      dispose();
    }

    // Concurrent ancestor cycle while offline:
    // Background reads copper under ashford, plans move winebridge -> copper-cellar? No:
    // Background moves copper -> winebridge (valid against IndexedDB snapshot),
    // meanwhile in app user moved winebridge -> copper-cellar!
    const copperNow = (
      await runBackgroundPush(
        [],
        [{ name: "get_entity", value: "crooked-copper" }],
      )
    ).reads[0];
    await runBackgroundPush([
      cmd("move_entity", {
        id: "crooked-copper",
        newParentId: "winebridge",
        revision: copperNow.revision,
        requestId: "bg-mv-cycle-race",
      }),
    ]);

    const cycleVault = createVaultHarness();
    const cyclePage = new ChatBridgeChanges({
      notes: cycleVault.notes,
      write: vaultWriter(cycleVault.notes, (id) => cycleVault.editing.has(id)),
      writeLabels: vaultLabelWriter(cycleVault.notes, (id) =>
        cycleVault.editing.has(id),
      ),
      writeMove: vaultMover(cycleVault.notes, (id) =>
        cycleVault.editing.has(id),
      ),
      create: vaultCreator(cycleVault.notes, (id) =>
        cycleVault.editing.has(id),
      ),
      alone: (run) => run(),
      listen: () => () => {},
      notify: vi.fn(),
    });
    try {
      await cycleVault.notes.updateEntity("winebridge", {
        parent: "copper-cellar",
        content: cycleVault.getEntities().winebridge.content ?? "",
      });
      await cyclePage.save();
      expect(cyclePage.problems).toMatchObject([
        { kind: "move", requestId: "bg-mv-cycle-race", problem: "cycle" },
      ]);
      await cyclePage.discard(cyclePage.problems[0]);
      expect(cyclePage.problems).toEqual([]);
    } finally {
      cycleVault.dispose();
    }

    // Concurrent parent drift -> conflict -> useTheirs applies move; and if condition worsens to cycle, useTheirs updates problem instead of applying.
    const stablesNow = (
      await runBackgroundPush(
        [],
        [{ name: "get_entity", value: "malkin-stables" }],
      )
    ).reads[0];
    await runBackgroundPush([
      cmd("move_entity", {
        id: "malkin-stables",
        newParentId: "winebridge",
        revision: stablesNow.revision,
        requestId: "bg-mv-conflict",
      }),
    ]);

    const conflictVault = createVaultHarness();
    const conflictPage = new ChatBridgeChanges({
      notes: conflictVault.notes,
      write: vaultWriter(conflictVault.notes, (id) =>
        conflictVault.editing.has(id),
      ),
      writeLabels: vaultLabelWriter(conflictVault.notes, (id) =>
        conflictVault.editing.has(id),
      ),
      writeMove: vaultMover(conflictVault.notes, (id) =>
        conflictVault.editing.has(id),
      ),
      create: vaultCreator(conflictVault.notes, (id) =>
        conflictVault.editing.has(id),
      ),
      alone: (run) => run(),
      listen: () => () => {},
      notify: vi.fn(),
    });
    try {
      // User moved stables to root offline -> conflict (not a cycle).
      await conflictVault.notes.updateEntity("malkin-stables", {
        parent: undefined,
        content: conflictVault.getEntities()["malkin-stables"].content ?? "",
      });
      await conflictPage.save();
      expect(conflictPage.problems).toMatchObject([
        { kind: "move", requestId: "bg-mv-conflict", problem: "conflict" },
      ]);

      // Before user clicks "Apply move", winebridge moves under malkin-stables -> useTheirs updates problem to "cycle"!
      await conflictVault.notes.updateEntity("winebridge", {
        parent: "malkin-stables",
        content: conflictVault.getEntities().winebridge.content ?? "",
      });
      await conflictPage.useTheirs(conflictPage.problems[0]);
      expect(conflictPage.problems).toMatchObject([
        { kind: "move", requestId: "bg-mv-conflict", problem: "cycle" },
      ]);
      expect(
        conflictVault.getEntities()["malkin-stables"].parent,
      ).toBeUndefined();

      // Break the cycle in user vault; tryAgain moves back from "cycle" to "conflict" (parent drifted),
      // and useTheirs ("Apply move") then commits the move cleanly!
      await conflictVault.notes.updateEntity("winebridge", {
        parent: "ashford",
        content: conflictVault.getEntities().winebridge.content ?? "",
      });
      await conflictPage.tryAgain(conflictPage.problems[0]);
      expect(conflictPage.problems).toMatchObject([
        { kind: "move", requestId: "bg-mv-conflict", problem: "conflict" },
      ]);
      await conflictPage.useTheirs(conflictPage.problems[0]);
      expect(conflictPage.problems).toEqual([]);
      expect(conflictVault.getEntities()["malkin-stables"].parent).toBe(
        "winebridge",
      );
    } finally {
      conflictVault.dispose();
    }

    // Missing entity/target in saveMove and subdirectory worsening in useTheirs.
    const copperLatest = (
      await runBackgroundPush(
        [],
        [{ name: "get_entity", value: "crooked-copper" }],
      )
    ).reads[0];
    await runBackgroundPush([
      cmd("move_entity", {
        id: "crooked-copper",
        newParentId: null,
        revision: copperLatest.revision,
        requestId: "bg-mv-root-subdir-race",
      }),
    ]);
    const edgeVault = createVaultHarness();
    const edgePage = new ChatBridgeChanges({
      notes: edgeVault.notes,
      write: vaultWriter(edgeVault.notes, (id) => edgeVault.editing.has(id)),
      writeLabels: vaultLabelWriter(edgeVault.notes, (id) =>
        edgeVault.editing.has(id),
      ),
      writeMove: vaultMover(edgeVault.notes, (id) => edgeVault.editing.has(id)),
      create: vaultCreator(edgeVault.notes, (id) => edgeVault.editing.has(id)),
      alone: (run) => run(),
      listen: () => () => {},
      notify: vi.fn(),
    });
    try {
      // Simulate offline title edit (conflict) followed by entity becoming subdirectory-backed before useTheirs.
      await edgeVault.notes.updateEntity("crooked-copper", {
        title: "Copper Renamed Offline",
        content: edgeVault.getEntities()["crooked-copper"].content ?? "",
      });
      await edgePage.save();
      expect(edgePage.problems).toMatchObject([
        {
          kind: "move",
          requestId: "bg-mv-root-subdir-race",
          problem: "conflict",
        },
      ]);
      edgeVault.getEntities()["crooked-copper"]._path = [
        "ashford",
        "crooked-copper.md",
      ];
      await edgePage.useTheirs(edgePage.problems[0]);
      expect(edgePage.problems).toMatchObject([
        {
          kind: "move",
          requestId: "bg-mv-root-subdir-race",
          problem: "subdirectory",
        },
      ]);

      // If entity disappears before useTheirs, problem becomes "missing".
      delete edgeVault.getEntities()["crooked-copper"];
      await edgePage.useTheirs(edgePage.problems[0]);
      expect(edgePage.problems).toMatchObject([
        {
          kind: "move",
          requestId: "bg-mv-root-subdir-race",
          problem: "missing",
        },
      ]);
    } finally {
      edgeVault.dispose();
    }
  });
});
