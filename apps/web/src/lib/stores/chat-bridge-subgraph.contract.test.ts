import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).$state = (v: unknown) => v;
  (globalThis as { $state: Record<string, unknown> }).$state.raw = (
    v: unknown,
  ) => v;
  (globalThis as { $state: Record<string, unknown> }).$state.snapshot = (
    v: unknown,
  ) => v;
});

import type { Entity, GrantRegistryState, RequestEnvelope } from "schema";
import { answerCommand } from "chat-bridge-engine/src/answer";
import type { NoteSource, ShareGrant } from "chat-bridge-engine";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_GRANTS_KEY,
} from "#lib/config/chat-bridge.js";
import {
  toCachedGraphEntity,
  toCacheWriteBundle,
} from "#lib/services/cache-mapping.js";
import { cacheService } from "#lib/services/cache.svelte.js";
import { InactiveVaultAccessProvider } from "#lib/services/chat-bridge-inactive-source.js";
import { handleChatPush } from "#lib/service-worker/chat-answers.js";
import { entityDb } from "#lib/utils/entity-db.js";
import { getDB } from "#lib/utils/idb.js";
import { stringifyEntity } from "#lib/utils/markdown.js";
import { createVaultNoteSource } from "./chat-bridge.svelte.js";
import type { LocalEntity } from "./vault/types.js";

interface FixtureSeed {
  id: string;
  title: string;
  type: Entity["type"];
  status?: "active" | "draft";
  labels: string[];
  tags?: string[];
  aliases: string[];
  visibility?: "visible" | "hidden";
  image?: string;
  parent?: string;
  summary?: string;
  content: string;
  lore: string;
  connections: Array<{ target: string; type: string; hidden?: boolean }>;
}

interface GraphAuditFixture {
  vaultId: string;
  otherVaultId: string;
  defaultVisibility: "visible" | "hidden";
  entities: FixtureSeed[];
  otherVaultEntities: FixtureSeed[];
}

const fixture123: GraphAuditFixture = JSON.parse(
  readFileSync(
    resolve(process.cwd(), "../../fixtures/mcp/graph-audit-123-vault.json"),
    "utf8",
  ),
);

const fixtureEdgeCases: GraphAuditFixture = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../../fixtures/mcp/graph-audit-edge-cases-vault.json",
    ),
    "utf8",
  ),
);

function toLocalEntity(seed: FixtureSeed): LocalEntity {
  return {
    id: seed.id,
    title: seed.title,
    type: seed.type,
    status: seed.status ?? "active",
    labels: [...seed.labels],
    ...(seed.tags ? { tags: [...seed.tags] } : {}),
    aliases: [...seed.aliases],
    visibility: seed.visibility ?? "visible",
    ...(seed.image !== undefined ? { image: seed.image } : {}),
    ...(seed.parent !== undefined ? { parent: seed.parent } : {}),
    ...(seed.summary !== undefined ? { summary: seed.summary } : {}),
    content: seed.content,
    lore: seed.lore,
    connections: seed.connections.map((c) => ({ ...c, strength: 1 })),
    _path: [`${seed.id}.md`],
    contentLoaded: true,
  } as LocalEntity;
}

function toWarmCachedEntity(vaultId: string, seed: FixtureSeed): LocalEntity {
  const full = toLocalEntity(seed);
  const { graphRecord } = toCacheWriteBundle(
    `${vaultId}:${seed.id}.md`,
    1000,
    full as Record<string, unknown>,
    1000,
  );
  return toCachedGraphEntity(graphRecord).entity;
}

function createForegroundHarness(
  seeds: FixtureSeed[],
  options: { vaultId: string; warmCache?: boolean },
) {
  const fullById = new Map(seeds.map((s) => [s.id, toLocalEntity(s)]));
  const entityMap: Record<string, LocalEntity> = Object.create(null);
  for (const seed of seeds) {
    entityMap[seed.id] = options.warmCache
      ? toWarmCachedEntity(options.vaultId, seed)
      : toLocalEntity(seed);
  }
  const readFullEntity = vi.fn(async (id: string) => fullById.get(id) ?? null);
  const vaultView = {
    activeVaultId: options.vaultId,
    allEntities: Object.values(entityMap),
    defaultVisibility: "visible" as const,
    entities: entityMap,
    isGuest: false,
    readFullEntity,
  };
  const source = createVaultNoteSource(vaultView, () => false);
  return { source, readFullEntity };
}

function createMockOpfs() {
  let tick = 50_000;
  interface Node {
    kind: "directory" | "file";
    content: string;
    lastModified: number;
    children: Map<string, Node>;
  }
  const root: Node = {
    kind: "directory",
    content: "",
    lastModified: tick,
    children: new Map(),
  };
  const makeNotFound = (name: string) => {
    const err = new Error(`Missing: ${name}`);
    err.name = "NotFoundError";
    return err;
  };
  const wrapFile = (name: string, node: Node): FileSystemFileHandle =>
    ({
      kind: "file",
      name,
      getFile: async () =>
        ({
          name,
          size: node.content.length,
          lastModified: node.lastModified,
          text: async () => node.content,
          arrayBuffer: async () =>
            new TextEncoder().encode(node.content).buffer,
        }) as unknown as File,
    }) as unknown as FileSystemFileHandle;
  const wrapDir = (name: string, node: Node): FileSystemDirectoryHandle =>
    ({
      kind: "directory",
      name,
      getDirectoryHandle: async (childName: string) => {
        const child = node.children.get(childName);
        if (!child) throw makeNotFound(childName);
        return wrapDir(childName, child);
      },
      getFileHandle: async (childName: string) => {
        const child = node.children.get(childName);
        if (!child) throw makeNotFound(childName);
        return wrapFile(childName, child);
      },
      entries: async function* () {
        for (const [k, v] of node.children.entries()) {
          yield [
            k,
            v.kind === "directory" ? wrapDir(k, v) : wrapFile(k, v),
          ] as [string, FileSystemHandle];
        }
      },
    }) as unknown as FileSystemDirectoryHandle;
  const seedFile = (path: string[], content: string, lastModified = ++tick) => {
    let cur = root;
    for (let i = 0; i < path.length - 1; i++) {
      let next = cur.children.get(path[i]);
      if (!next) {
        next = {
          kind: "directory",
          content: "",
          lastModified: tick,
          children: new Map(),
        };
        cur.children.set(path[i], next);
      }
      cur = next;
    }
    cur.children.set(path[path.length - 1], {
      kind: "file",
      content,
      lastModified,
      children: new Map(),
    });
  };
  return { rootHandle: wrapDir("", root), seedFile };
}

function makeRegistry(vaultId: string, now: number): GrantRegistryState {
  const grantId = `grant-${vaultId}`;
  return {
    schemaVersion: 1,
    migratedFromLegacy: false,
    syncVersion: 1,
    connections: {
      c1: {
        connectionId: "c1",
        sessionKey: "c1.secret",
        clientId: "client-1",
        clientName: "ChatGPT",
        oauthScopeCeiling: "read",
        createdAt: now - 10_000,
        expiresAt: now + 60_000,
        version: 1,
      },
    },
    grants: {
      [grantId]: {
        grantId,
        connectionId: "c1",
        vaultId,
        scope: "read",
        createdAt: now - 10_000,
        updatedAt: now - 10_000,
        expiresAt: now + 60_000,
        consentVersion: 1,
        imagesConsented: true,
        version: 1,
      },
    },
  };
}

function makeEnvelope(vaultId: string, now: number): RequestEnvelope {
  return {
    contractVersion: 2,
    requestId: `req-${vaultId}`,
    connectionId: "c1",
    clientId: "client-1",
    grantId: `grant-${vaultId}`,
    vaultId,
    scope: "read",
    expectedVaultId: vaultId,
    grantVersion: 1,
    admittedAt: now - 500,
    expiresAt: now + 60_000,
  };
}

async function askSubgraph(
  source: NoteSource,
  vaultId: string,
  args: Record<string, unknown>,
  options: { envelope?: RequestEnvelope; now?: number } = {},
) {
  const grant: ShareGrant = {
    vaultId,
    expiresAt: Date.now() + 60_000,
  };
  const raw = await answerCommand(
    {
      name: "get_subgraph",
      value: JSON.stringify(args),
      ...(options.envelope ? { envelope: options.envelope } : {}),
    },
    grant,
    source,
    () => options.now ?? Date.now(),
  );
  return raw === null ? null : { raw, body: JSON.parse(raw) };
}

async function runBackgroundSubgraph(
  queries: Array<{ id: string; args: Record<string, unknown> }>,
) {
  const sent: Array<{ id: string; text: string }> = [];
  let given = false;
  await handleChatPush({
    showNotification: vi.fn(async () => {}),
    fetch: vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/take")) {
        const reads = given
          ? []
          : queries.map((q) => ({
              id: q.id,
              name: "get_subgraph",
              value: JSON.stringify(q.args),
            }));
        given = true;
        return Response.json({ reads, writes: 0 });
      }
      if (url.endsWith("/answer")) {
        const params = Object.fromEntries(init?.body as URLSearchParams);
        sent.push({ id: String(params.id), text: String(params.text) });
      }
      return new Response(null, { status: 204 });
    }),
  });
  const byId = new Map<string, { raw: string; body: Record<string, any> }>();
  for (const item of sent) {
    byId.set(item.id, { raw: item.text, body: JSON.parse(item.text) });
  }
  return byId;
}

function stripVaultIdAndRevisionScope(payload: Record<string, any>) {
  const { vaultId: _vaultId, nodes, ...rest } = payload;
  return {
    ...rest,
    nodes: Array.isArray(nodes)
      ? nodes.map((n: Record<string, any>) =>
          typeof n.revision === "string"
            ? { ...n, revision: n.revision.replace(/^v2:[0-9a-f]{16}:/, "") }
            : n,
        )
      : nodes,
  };
}

describe("chat-bridge get_subgraph 3-way parity contract", () => {
  beforeEach(async () => {
    await Promise.all(entityDb.tables.map((t) => t.clear()));
    const db = await getDB();
    await db.clear("vaults");
    await db.clear("settings");
  });

  afterEach(async () => {
    cacheService.invalidatePreload();
    await Promise.all(entityDb.tables.map((t) => t.clear()));
    const db = await getDB();
    await db.clear("vaults");
    await db.clear("settings");
  });

  it("produces identical get_subgraph results across foreground, inactive-vault, and background SW on 123-entity fixture", async () => {
    const fullEntities = fixture123.entities.map(toLocalEntity);
    const rootId = fixture123.entities[0].id;
    const query = { roots: [rootId], maxDepth: 1, maxNodes: 20 };

    // 1. Foreground warm-start cache
    const fg = createForegroundHarness(fixture123.entities, {
      vaultId: fixture123.vaultId,
      warmCache: true,
    });
    const fgRes = (await askSubgraph(fg.source, fixture123.vaultId, query))!;
    expect(fgRes.body.roots).toEqual([rootId]);
    expect(fgRes.body.nodes.length).toBeGreaterThan(0);

    // 2. Inactive vault (OPFS + warm cache + v2 envelope)
    const now = Date.now();
    const opfs = createMockOpfs();
    const db = await getDB();
    await db.put("vaults", {
      id: fixture123.vaultId,
      name: "123 Subgraph Vault",
      createdAt: 1,
      lastOpenedAt: 1,
      entityCount: fullEntities.length,
    });
    const mtime = 1000;
    for (const e of fullEntities) {
      opfs.seedFile(
        ["vaults", fixture123.vaultId, `${e.id}.md`],
        stringifyEntity(e as unknown as Entity),
        mtime,
      );
    }
    await cacheService.bulkSet(
      fullEntities.map((e) => ({
        path: `${fixture123.vaultId}:${e.id}.md`,
        lastModified: mtime,
        entity: e,
      })),
    );
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: false,
      updatedAt: now,
    });
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry(fixture123.vaultId, now),
      updatedAt: now,
    });

    const inactiveProvider = new InactiveVaultAccessProvider({
      isMultiVaultEnabled: () => true,
      getOpfsRoot: async () => opfs.rootHandle,
      getActiveVaultId: () => "another-vault",
      getDefaultVisibility: async () => "visible",
      locks: null,
      now: () => now,
    });
    const env = makeEnvelope(fixture123.vaultId, now);
    const opened = await inactiveProvider.openScopedSource(env);
    expect(opened).not.toBeNull();
    const inactiveRes = (await askSubgraph(
      opened!.source,
      fixture123.vaultId,
      query,
      { envelope: env, now },
    ))!;
    expect(inactiveRes.body.vaultId).toBe(fixture123.vaultId);
    expect(
      inactiveRes.body.nodes.every((n: { revision?: string }) =>
        n.revision?.startsWith("v2:"),
      ),
    ).toBe(true);
    expect(stripVaultIdAndRevisionScope(inactiveRes.body)).toEqual(fgRes.body);
    opened!.release();

    // 3. Background service worker (storedVault + withChanges)
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_BACKGROUND_KEY,
      value: {
        key: "c1.secret",
        relayUrl: "https://relay.example",
        grant: { vaultId: fixture123.vaultId, expiresAt: now + 60_000 },
        defaultVisibility: "visible",
      },
      updatedAt: now,
    });
    const bgMap = await runBackgroundSubgraph([{ id: "bg-1", args: query }]);
    expect(bgMap.get("bg-1")!.body).toEqual(fgRes.body);
  });

  it("produces consistent results on graph-audit-edge-cases-vault.json", async () => {
    const firstId = fixtureEdgeCases.entities[0].id;
    const fg = createForegroundHarness(fixtureEdgeCases.entities, {
      vaultId: fixtureEdgeCases.vaultId,
      warmCache: true,
    });
    const res = (await askSubgraph(fg.source, fixtureEdgeCases.vaultId, {
      roots: [firstId],
      maxDepth: 2,
      includeContainment: true,
      includeRelationships: true,
    }))!;
    expect(res.body.roots).toEqual([firstId]);
    expect(res.body.snapshotFingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(Array.isArray(res.body.nodes)).toBe(true);
    expect(Array.isArray(res.body.edges)).toBe(true);
  });
});
