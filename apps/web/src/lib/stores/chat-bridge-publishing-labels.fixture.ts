import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { vi } from "vitest";
import { ChatBridgeConnection, type BridgeSocket } from "chat-bridge-engine";
import type { Connection, Entity } from "schema";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
} from "../config/chat-bridge";
import { cacheService } from "../services/cache.svelte";
import { handleChatPush } from "../service-worker/chat-answers";
import { entityDb } from "../utils/entity-db";
import { createVaultNoteSource } from "./chat-bridge.svelte";
import { ChatBridgeChanges } from "./chat-bridge-changes.svelte";
import { vaultCreator } from "./chat-bridge-create";
import { vaultLabelWriter, vaultWriter } from "./chat-bridge-write";
import { createEntity } from "./vault/entities";
import type { LocalEntity } from "./vault/types";

export interface SeedEntity {
  id: string;
  title: string;
  type: Entity["type"];
  labels: string[];
  visibility: Entity["visibility"];
  content: string;
  lore: string;
  connections: Connection[];
}

export interface PublishingFixture {
  vaultId: string;
  defaultVisibility: "visible" | "hidden";
  otherVaultId: string;
  entities: SeedEntity[];
  otherVaultEntities: SeedEntity[];
  plan: {
    classifyOps: { targets: string[]; add: string[] };
    classifyWorldbuilding: { targets: string[]; add: string[] };
    classifyDual: { targets: string[]; add: string[] };
    newDeliverable: {
      requestId: string;
      title: string;
      type: Entity["type"];
      labels: string[];
      content: string;
      gmOnlyLore: string;
    };
    expected: {
      initialLabels: Array<{
        label: string;
        count: number;
        hiddenCount?: number;
      }>;
      initialDraftCopyIds: string[];
      initialNoteIds: string[];
      dualBeforeCreationIds: string[];
      dualAllIds: string[];
      dualAnyIds: string[];
      finalLabels: Array<{
        label: string;
        count: number;
        hiddenCount?: number;
      }>;
    };
  };
}

export const publishingFixture: PublishingFixture = JSON.parse(
  readFileSync(
    resolve(process.cwd(), "../../fixtures/mcp/publishing-vault.json"),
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
        labels: [...seed.labels],
        visibility: seed.visibility,
        content: seed.content,
        lore: seed.lore,
        connections: seed.connections.map((link) => ({ ...link })),
      },
      map,
    );
  }
  return map;
}

function createVaultNotes(vaultId = publishingFixture.vaultId) {
  const entities = seedEntityMap(publishingFixture.entities);
  const editing = new Set<string>();
  const notes = {
    entities,
    get allEntities() {
      return Object.values(entities);
    },
    activeVaultId: vaultId as string | null,
    defaultVisibility: publishingFixture.defaultVisibility,
    isInitialized: true,
    isGuest: false,
    status: "idle" as "idle" | "loading" | "saving" | "error",
    loadEntityContent: vi.fn(async () => {}),
    isContentVerified: () => true,
    confirmSaved: vi.fn(async (_id: string, _vaultId: string) => true),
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
          data: Partial<Entity> = {},
        ) => {
          const entry = createEntity(title, type, data, entities);
          entities[entry.id] = entry;
          notes.status = "saving";
          return entry.id;
        },
      ),
    },
  };
  return { notes, entities, editing };
}

export async function seedBackgroundVault() {
  for (const entry of Object.values(
    seedEntityMap(publishingFixture.entities),
  )) {
    await cacheService.set(
      `${publishingFixture.vaultId}:${entry.id}.md`,
      1,
      entry,
    );
  }
  for (const entry of Object.values(
    seedEntityMap(publishingFixture.otherVaultEntities),
  )) {
    await cacheService.set(
      `${publishingFixture.otherVaultId}:${entry.id}.md`,
      1,
      entry,
    );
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
      key: "k-pub",
      relayUrl: "https://relay.test",
      grant: {
        vaultId: publishingFixture.vaultId,
        expiresAt: Date.now() + 60_000,
      },
      defaultVisibility: publishingFixture.defaultVisibility,
      canWrite: true,
    },
    updatedAt: 1,
  });
}

export const idsOf = (res: { results: Array<{ id: string }> }) =>
  res.results.map((r) => r.id);

export const classificationSteps = () => [
  publishingFixture.plan.classifyOps,
  publishingFixture.plan.classifyWorldbuilding,
  publishingFixture.plan.classifyDual,
];

export async function paginateBridge(
  ask: (args: object) => Promise<Record<string, any>>,
  baseArgs: Record<string, unknown>,
  field: "labels" | "results",
) {
  const collected: any[] = [];
  let cursor: string | undefined;
  for (let pageIndex = 0; pageIndex < 20; pageIndex++) {
    const page = await ask(cursor ? { ...baseArgs, cursor } : baseArgs);
    collected.push(...page[field]);
    if (!page.truncated) {
      if (page.nextCursor !== undefined) {
        throw new Error(`Unexpected nextCursor on final ${field} page`);
      }
      return collected;
    }
    if (typeof page.nextCursor !== "string") {
      throw new Error(`Missing nextCursor on truncated ${field} page`);
    }
    cursor = page.nextCursor;
  }
  throw new Error(`Exceeded pagination guard for ${field}`);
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

export function openForegroundBridge() {
  const { notes, entities, editing } = createVaultNotes();
  let socket!: MemorySocket;
  const isEditing = (id: string) => editing.has(id);
  const source = createVaultNoteSource(notes, () => false, {
    search: async (query, options) => {
      const lower = query.toLowerCase();
      return notes.allEntities
        .filter(
          (e) =>
            e.title.toLowerCase().includes(lower) ||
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
    commitNote: vaultWriter(notes, isEditing),
    commitLabels: vaultLabelWriter(notes, isEditing),
    createRecord: vaultCreator(notes, isEditing),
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

export const cmd = (name: string, args: string | object) => ({
  name,
  value: typeof args === "string" ? args : JSON.stringify(args),
});

export const lblCmd = (
  id: string,
  revision: string,
  requestId: string,
  add: string[],
) => cmd("update_entity_labels", { id, revision, requestId, add });

export const bgGet = async (id: string) =>
  (await runBackgroundPush([], [{ name: "get_entity", value: id }])).reads[0];

export async function runBackgroundPush(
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

export function openReconcilePage() {
  const { notes, entities, editing } = createVaultNotes();
  const isEditing = (id: string) => editing.has(id);
  const notify = vi.fn();
  const page = new ChatBridgeChanges({
    notes,
    write: vaultWriter(notes, isEditing),
    writeLabels: vaultLabelWriter(notes, isEditing),
    create: vaultCreator(notes, isEditing),
    alone: (run) => run(),
    listen: () => () => {},
    notify,
  });
  return { page, notes, entities, notify };
}
