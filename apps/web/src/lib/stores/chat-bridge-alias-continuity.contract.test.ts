import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatBridgeConnection, type BridgeSocket } from "chat-bridge-engine";
import type { Connection, Entity } from "schema";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_CHANGES_PREFIX,
} from "../config/chat-bridge";
import { entityDb } from "../utils/entity-db";
import { cacheService } from "../services/cache.svelte";
import { handleChatPush } from "../service-worker/chat-answers";
import { installFakeWebLocks } from "../../tests/mocks/web-locks";
import { createVaultNoteSource } from "./chat-bridge.svelte";
import { ChatBridgeChanges } from "./chat-bridge-changes.svelte";
import { vaultCreator } from "./chat-bridge-create";
import { vaultAliasWriter, vaultWriter } from "./chat-bridge-write";
import { createEntity } from "./vault/entities";
import type { LocalEntity } from "./vault/types";

interface SeedEntity {
  id: string;
  title: string;
  type: Entity["type"];
  aliases: string[];
  labels: string[];
  visibility: Entity["visibility"];
  content: string;
  gmOnlyLore: string;
  connections: Connection[];
}

interface AliasFixture {
  vaultId: string;
  otherVaultId: string;
  defaultVisibility: "visible" | "hidden";
  entities: SeedEntity[];
  otherVaultEntities: SeedEntity[];
  plan: {
    createEntity: {
      id: string;
      title: string;
      type: Entity["type"];
      aliases: string[];
      content: string;
      gmOnlyLore: string;
    };
    renameTarget: {
      id: string;
      oldTitle: string;
      newTitle: string;
      linkingNoteId: string;
      preservedWikiLink: string;
    };
    collidingAlias: string;
    collidingIds: string[];
    expectedMaxAliases: number;
  };
}

const fixture: AliasFixture = JSON.parse(
  readFileSync(
    resolve(process.cwd(), "../../fixtures/mcp/alias-continuity-vault.json"),
    "utf8",
  ),
);

function seedEntityMap(seeds: SeedEntity[]): Record<string, LocalEntity> {
  const map: Record<string, LocalEntity> = {};
  for (const seed of seeds) {
    map[seed.id] = createEntity(
      seed.title,
      seed.type,
      {
        id: seed.id,
        aliases: [...seed.aliases],
        labels: [...seed.labels],
        visibility: seed.visibility,
        content: seed.content,
        lore: seed.gmOnlyLore,
        connections: seed.connections.map((link) => ({ ...link })),
      },
      map,
    );
  }
  return map;
}

function createVaultNotes(vaultId = fixture.vaultId) {
  const entities = seedEntityMap(fixture.entities);
  const editing = new Set<string>();
  const notes = {
    entities,
    get allEntities() {
      return Object.values(entities);
    },
    activeVaultId: vaultId as string | null,
    defaultVisibility: fixture.defaultVisibility,
    isInitialized: true,
    isGuest: false,
    status: "idle" as "idle" | "loading" | "saving" | "error",
    loadEntityContent: vi.fn(async () => {}),
    isContentVerified: () => true,
    confirmSaved: vi.fn(async () => true),
    readFullEntity: vi.fn(async (id: string) => entities[id] ?? null),
    updateEntity: vi.fn(async (id: string, patch: Partial<LocalEntity>) => {
      if (!entities[id]) return false;
      Object.assign(entities[id], patch);
      notes.status = "saving";
      return true;
    }),
    entityStore: {
      entities,
      createEntity: vi.fn(
        async (
          type: Entity["type"],
          title: string,
          overrides: Partial<LocalEntity>,
        ) => {
          const created = createEntity(title, type, overrides, entities);
          entities[created.id] = created;
          return created.id;
        },
      ),
      addConnection: vi.fn(async () => true),
      removeConnection: vi.fn(async () => true),
      updateEntity: vi.fn(async (id: string, patch: Partial<LocalEntity>) => {
        if (!entities[id]) return false;
        Object.assign(entities[id], patch);
        return true;
      }),
    },
  };
  return { notes, entities, editing };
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

function openForegroundBridge(pausedRef = { paused: false }) {
  const { notes, entities, editing } = createVaultNotes();
  let socket!: MemorySocket;
  const isEditing = (id: string) => editing.has(id);
  const source = createVaultNoteSource(notes as never, () => pausedRef.paused, {
    search: async (query, options) => {
      const lower = query.toLowerCase();
      return notes.allEntities
        .filter(
          (e) =>
            e.title.toLowerCase().includes(lower) ||
            (e.aliases ?? []).some((a) => a.toLowerCase().includes(lower)) ||
            (e.content ?? "").toLowerCase().includes(lower) ||
            (e.lore ?? "").toLowerCase().includes(lower),
        )
        .slice(0, options?.limit ?? 10)
        .map((e) => ({ id: e.id })) as never;
    },
  });
  const bridge = new ChatBridgeConnection({
    relayUrl: "https://relay.test",
    source,
    commitNote: vaultWriter(notes as never, isEditing),
    commitAliases: vaultAliasWriter(notes as never, isEditing),
    createRecord: vaultCreator(notes as never, isEditing),
    fetch: async (url) =>
      url.endsWith("/pair")
        ? Response.json({
            browserKey: "sess.browser",
            pairingCode: "sess.code",
            codeExpiresAt: Date.now() + 60_000,
            expiresAt: Date.now() + 300_000,
          })
        : new Response(null, { status: 204 }),
    createSocket: () => {
      socket = new MemorySocket();
      return socket;
    },
  });
  const pair = async (writable = true) => {
    await bridge.start(async () => ({ turnstile: "token" }));
    socket.emit({
      type: "state",
      pings: false,
      client: "ChatGPT",
      canWrite: writable,
      expiresAt: Date.now() + 300_000,
    });
  };
  const call = async (name: string, args: string | object) => {
    const value = typeof args === "string" ? args : JSON.stringify(args);
    const reply = await socket.ask(name, value);
    return reply.refused ? { refused: true as const } : JSON.parse(reply.text!);
  };
  return { bridge, pair, call, entities, notes };
}

async function seedBackgroundVault() {
  const entities = seedEntityMap(fixture.entities);
  await entityDb.appSettings.put({
    key: CHAT_BRIDGE_AI_DISABLED_KEY,
    value: false,
    updatedAt: 1,
  });
  await entityDb.appSettings.put({
    key: CHAT_BRIDGE_BACKGROUND_KEY,
    value: {
      key: "sess.browser",
      relayUrl: "https://relay.test",
      grant: {
        vaultId: fixture.vaultId,
        expiresAt: Date.now() + 60_000,
      },
      defaultVisibility: fixture.defaultVisibility,
      canWrite: true,
    },
    updatedAt: 1,
  });
  for (const entity of Object.values(entities)) {
    await cacheService.set(`${fixture.vaultId}:${entity.id}.md`, 1, entity);
  }
  for (const entity of Object.values(
    seedEntityMap(fixture.otherVaultEntities),
  )) {
    await cacheService.set(
      `${fixture.otherVaultId}:${entity.id}.md`,
      1,
      entity,
    );
  }
}

async function runBackgroundPush(
  changes: { name: string; value: string }[],
  reads: { name: string; value: string }[] = [],
) {
  const byId: Record<string, any> = {};
  let given = false;
  await handleChatPush({
    showNotification: async () => {},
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
  };
}

describe("alias & rename continuity acceptance (foreground bridge)", () => {
  it("refuses mutations on a read-only grant (canWrite: false) and omits revisions", async () => {
    const { bridge, pair, call } = openForegroundBridge();
    try {
      await pair(false);
      const note = await call("get_entity", "marta-kestrel");
      expect(note.revision).toBeUndefined();
      expect(note.content).toBeUndefined();
      expect(
        await call("update_entity_aliases", {
          id: "marta-kestrel",
          revision: "rev-1",
          requestId: "ro-alias-1",
          add: ["Harbour Watcher"],
        }),
      ).toEqual({ refused: true });
      expect(
        await call("update_entity", {
          id: "marta-kestrel",
          revision: "rev-1",
          requestId: "ro-rename-1",
          field: "title",
          body: "Marta Vance",
          preserveOldTitleAsAlias: true,
        }),
      ).toEqual({ refused: true });
    } finally {
      bridge.disconnect();
    }
  });

  it("runs create, read/search by alias, alias edits, rename continuity, collisions, cap, secrecy & conflicts", async () => {
    const { bridge, pair, call, entities } = openForegroundBridge();
    try {
      await pair(true);

      // Create entity with aliases (display casing preserved, duplicates folded)
      const { id: _expectedId, ...createArgs } = fixture.plan.createEntity;
      const created = await call("create_entity", {
        ...createArgs,
        requestId: "create-clara-1",
      });
      expect(created.status).toBe("saved");
      expect(created.id).toBe(fixture.plan.createEntity.id);

      // Read & search by canonical title and alias; never emit top-level content key
      const clara = await call("get_entity", created.id);
      expect(clara.content).toBeUndefined();
      expect(clara.aliases).toEqual(["Lady Clara", "The Ashworth Heir"]);

      const byAlias = await call("search_entities", {
        query: "lady clara",
        limit: 10,
      });
      const claraHit = byAlias.results.find((r: any) => r.id === created.id);
      expect(claraHit?.matchedBy).toBe("alias");
      expect(claraHit?.matchedAlias).toBe("Lady Clara");

      // Invalid alias edits rejected
      expect(
        await call("update_entity_aliases", {
          id: created.id,
          revision: clara.revision,
          requestId: "bad-empty",
        }),
      ).toEqual({ status: "invalid" });
      expect(
        await call("update_entity_aliases", {
          id: created.id,
          revision: clara.revision,
          requestId: "bad-overlap",
          add: ["The Shadow"],
          remove: ["  the  shadow "],
        }),
      ).toEqual({ status: "invalid" });

      // Additive update_entity_aliases preserves unrelated aliases and casing
      const edited = await call("update_entity_aliases", {
        id: created.id,
        revision: clara.revision,
        requestId: "edit-clara-alias-1",
        add: ["Ledger Keeper"],
        remove: ["The Ashworth Heir"],
      });
      expect(edited.status).toBe("saved");
      expect(edited.aliases).toEqual(["Lady Clara", "Ledger Keeper"]);

      // Idempotent requestId replay & mismatch conflict
      const replay = await call("update_entity_aliases", {
        id: created.id,
        revision: clara.revision,
        requestId: "edit-clara-alias-1",
        add: ["Ledger Keeper"],
        remove: ["The Ashworth Heir"],
      });
      expect(replay).toEqual(edited);
      const mismatch = await call("update_entity_aliases", {
        id: created.id,
        revision: clara.revision,
        requestId: "edit-clara-alias-1",
        add: ["ledger keeper"],
        remove: ["The Ashworth Heir"],
      });
      expect(mismatch).toEqual({ status: "conflict" });

      // Stale revision returns conflict without mutation
      expect(
        await call("update_entity_aliases", {
          id: created.id,
          revision: "stale-rev",
          requestId: "stale-alias-req",
          add: ["Ignored"],
        }),
      ).toEqual({ status: "conflict" });

      // 16-alias cap atomic rejection on update_entity_aliases and rename
      const capped = await call("get_entity", "capped-archivist");
      expect(capped.aliases).toHaveLength(fixture.plan.expectedMaxAliases);
      expect(
        await call("update_entity_aliases", {
          id: "capped-archivist",
          revision: capped.revision,
          requestId: "cap-alias-overflow",
          add: ["Alias Seventeen"],
        }),
      ).toEqual({ status: "invalid" });
      expect(
        await call("update_entity", {
          id: "capped-archivist",
          revision: capped.revision,
          requestId: "cap-rename-overflow",
          field: "title",
          body: "Archivist Noll the Elder",
          preserveOldTitleAsAlias: true,
        }),
      ).toEqual({ status: "invalid", errorCode: "alias_limit_exceeded" });
      expect(entities["capped-archivist"].title).toBe("Archivist Noll");
      expect(entities["capped-archivist"].aliases).toHaveLength(16);

      // Atomic rename with preserveOldTitleAsAlias keeps ID, edges & [[Old Title]] untouched
      const {
        id: renameId,
        oldTitle,
        newTitle,
        linkingNoteId,
        preservedWikiLink,
      } = fixture.plan.renameTarget;
      const beforeRename = await call("get_entity", renameId);
      const renamed = await call("update_entity", {
        id: renameId,
        revision: beforeRename.revision,
        requestId: "rename-marta-1",
        field: "title",
        body: newTitle,
        preserveOldTitleAsAlias: true,
      });
      expect(renamed).toEqual({ status: "saved" });

      // Same requestId with different preserveOldTitleAsAlias flag conflicts
      expect(
        await call("update_entity", {
          id: renameId,
          revision: beforeRename.revision,
          requestId: "rename-marta-1",
          field: "title",
          body: newTitle,
          preserveOldTitleAsAlias: false,
        }),
      ).toEqual({ status: "conflict" });

      const afterRename = await call("get_entity", renameId);
      expect(afterRename.title).toBe(newTitle);
      expect(afterRename.aliases).toContain(oldTitle);
      expect(entities[renameId].connections).toHaveLength(1);
      expect(entities[linkingNoteId].content).toContain(preservedWikiLink);

      // Search finds renamed NPC by both old and new names
      const searchOld = await call("search_entities", {
        query: oldTitle,
        limit: 10,
      });
      const oldHit = searchOld.results.find((r: any) => r.id === renameId);
      expect(oldHit?.matchedBy).toBe("alias");
      expect(oldHit?.matchedAlias).toBe(oldTitle);

      // Collision reporting returns both entities with ambiguousMatch
      const collision = await call("search_entities", {
        query: fixture.plan.collidingAlias,
        limit: 10,
      });
      expect(collision.ambiguousMatch).toBe(true);
      expect(collision.ambiguousCount).toBe(2);
      expect(collision.results.map((r: any) => r.id).sort()).toEqual(
        [...fixture.plan.collidingIds].sort(),
      );

      // Hidden GM-only NPC secrecy preserved across rename
      const hiddenBefore = await call("get_entity", "hidden-agent-vesper");
      expect(hiddenBefore.hiddenFromPlayers).toBe(true);
      expect(hiddenBefore.text).not.toContain("Secret double agent");
      expect(hiddenBefore.gmOnlyLore).toContain("Secret double agent");
      const hiddenRenamed = await call("update_entity", {
        id: "hidden-agent-vesper",
        revision: hiddenBefore.revision,
        requestId: "rename-hidden-1",
        field: "title",
        body: "Vesper Thorne-Vale",
        preserveOldTitleAsAlias: true,
      });
      expect(hiddenRenamed.status).toBe("saved");
      const hiddenAfter = await call("get_entity", "hidden-agent-vesper");
      expect(hiddenAfter.hiddenFromPlayers).toBe(true);
      expect(hiddenAfter.text).not.toContain("Secret double agent");
      expect(hiddenAfter.gmOnlyLore).toContain("Secret double agent");
    } finally {
      bridge.disconnect();
    }
  });

  it("refuses cross-vault reads and pauses when switching vaults", async () => {
    const pausedRef = { paused: false };
    const { bridge, pair, call } = openForegroundBridge(pausedRef);
    try {
      await pair(true);
      expect(await call("get_entity", "other-vault-sentinel")).toEqual({
        refused: true,
      });

      pausedRef.paused = true;
      expect(await call("get_entity", "marta-kestrel")).toEqual({
        refused: true,
      });
      pausedRef.paused = false;
      expect((await call("get_entity", "marta-kestrel")).id).toBe(
        "marta-kestrel",
      );
    } finally {
      bridge.disconnect();
    }
  });
});

describe("alias & rename continuity acceptance (background SW & reconciliation)", () => {
  let restoreLocks: (() => void) | undefined;
  beforeEach(async () => {
    restoreLocks = installFakeWebLocks().restore;
    await entityDb.graphEntities.clear();
    await entityDb.entityContent.clear();
    await entityDb.appSettings.clear();
    await seedBackgroundVault();
  });

  afterEach(async () => {
    restoreLocks?.();
    restoreLocks = undefined;
    await entityDb.graphEntities.clear();
    await entityDb.entityContent.clear();
    await entityDb.appSettings.clear();
  });

  it("queues stored writes, supports immediate readback, reconciles durably & survives simulated cloud load", async () => {
    const before = (
      await runBackgroundPush(
        [],
        [{ name: "get_entity", value: "marta-kestrel" }],
      )
    ).reads[0];

    const stored = (
      await runBackgroundPush([
        {
          name: "update_entity",
          value: JSON.stringify({
            id: "marta-kestrel",
            revision: before.revision,
            requestId: "bg-rename-marta",
            field: "title",
            body: fixture.plan.renameTarget.newTitle,
            preserveOldTitleAsAlias: true,
          }),
        },
      ])
    ).changes[0];
    expect(stored.status).toBe("stored");

    // Durable queue row exists while committed vault state is untouched until drain
    const queueKey = `${CHAT_BRIDGE_CHANGES_PREFIX}${fixture.vaultId}`;
    const queued = await entityDb.appSettings.get(queueKey);
    expect(queued?.value).toBeTruthy();

    // Immediate readback sees pending rename & preserved alias via withChanges
    const pendingRead = (
      await runBackgroundPush(
        [],
        [{ name: "get_entity", value: "marta-kestrel" }],
      )
    ).reads[0];
    expect(pendingRead.title).toBe(fixture.plan.renameTarget.newTitle);
    expect(pendingRead.aliases).toContain(fixture.plan.renameTarget.oldTitle);

    // Simulated cloud load (#6746 boundary): fresh pre-drain snapshot reconciled cleanly
    const { notes, entities, editing } = createVaultNotes();
    const isEditing = (id: string) => editing.has(id);
    expect(entities["marta-kestrel"].title).toBe(
      fixture.plan.renameTarget.oldTitle,
    );

    const page = new ChatBridgeChanges({
      notes: notes as never,
      write: vaultWriter(notes as never, isEditing),
      writeAliases: vaultAliasWriter(notes as never, isEditing),
      create: vaultCreator(notes as never, isEditing),
      alone: (run) => run(),
      listen: () => () => {},
      notify: vi.fn(),
    });
    await page.save();
    expect(page.problems).toEqual([]);
    expect(entities["marta-kestrel"].title).toBe(
      fixture.plan.renameTarget.newTitle,
    );
    expect(entities["marta-kestrel"].aliases).toContain(
      fixture.plan.renameTarget.oldTitle,
    );

    // Close-after-save replay is idempotent
    await page.save();
    expect(page.problems).toEqual([]);
  });
});
