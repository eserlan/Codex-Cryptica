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

import {
  auditVault,
  type Entity,
  type GrantRegistryState,
  type RequestEnvelope,
} from "schema";
import { answerCommand } from "chat-bridge-engine/src/answer";
import { filterSearchSummariesWithGraph } from "chat-bridge-engine/src/search-graph";
import type { NoteSource, ShareGrant } from "chat-bridge-engine";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_GRANTS_KEY,
} from "#lib/config/chat-bridge.js";
import { filterEntities } from "#lib/components/explorer/entityListFiltering.js";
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
import { computeConnectionCounts } from "../../routes/(app)/table/table-data.js";
import { createVaultNoteSource } from "./chat-bridge.svelte.js";
import { rebuildInboundMap } from "./vault/relationships.js";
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
  options: { vaultId?: string; warmCache?: boolean } = {},
) {
  const vaultId = options.vaultId ?? fixture123.vaultId;
  const fullById = new Map(seeds.map((s) => [s.id, toLocalEntity(s)]));
  const entityMap: Record<string, LocalEntity> = Object.create(null);
  for (const seed of seeds) {
    entityMap[seed.id] = options.warmCache
      ? toWarmCachedEntity(vaultId, seed)
      : toLocalEntity(seed);
  }
  const readFullEntity = vi.fn(async (id: string) => fullById.get(id) ?? null);
  const vaultView = {
    activeVaultId: vaultId,
    allEntities: Object.values(entityMap),
    defaultVisibility: "visible" as const,
    entities: entityMap,
    isGuest: false,
    readFullEntity,
  };
  const source = createVaultNoteSource(vaultView, () => false);
  return { source, readFullEntity, fullById, entityMap };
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

function makeRegistry(vaultIds: string[], now: number): GrantRegistryState {
  const grants: GrantRegistryState["grants"] = Object.create(null);
  for (const vaultId of vaultIds) {
    const grantId = `grant-${vaultId}`;
    grants[grantId] = {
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
    };
  }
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
    grants,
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

async function askSource(
  source: NoteSource,
  vaultId: string,
  args: Record<string, unknown>,
  envelope?: RequestEnvelope,
) {
  const grant: ShareGrant = { vaultId, expiresAt: Date.now() + 60_000 };
  const raw = await answerCommand(
    {
      name: "search_entities",
      value: JSON.stringify(args),
      ...(envelope ? { envelope } : {}),
    },
    grant,
    source,
    () => Date.now(),
  );
  return JSON.parse(raw!) as {
    vaultId?: string;
    results: Array<{
      id: string;
      hiddenFromPlayers?: boolean;
      connectionCount?: { inbound: number; outbound: number; total: number };
    }>;
    truncated: boolean;
    totalMatches?: number;
    nextCursor?: string;
    errorCode?: string;
  };
}

async function runBackgroundAuditQueries(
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
              name: "search_entities",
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
  const byId = new Map<string, ReturnType<typeof JSON.parse>>();
  for (const item of sent) {
    byId.set(item.id, JSON.parse(item.text));
  }
  return byId;
}

describe("chat-bridge graph search cross-layer parity contract", () => {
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

  it("audits the 123-entity zero-orphan fixture in one call with zero get_entity fan-out and matches Table/Explorer across all 3 execution paths", async () => {
    expect(fixture123.entities).toHaveLength(123);
    const typeCounts = new Map<string, number>();
    for (const e of fixture123.entities) {
      typeCounts.set(e.type, (typeCounts.get(e.type) ?? 0) + 1);
    }
    expect(Object.fromEntries(typeCounts)).toEqual({
      note: 80,
      character: 22,
      location: 12,
      faction: 9,
    });

    const fullEntities = fixture123.entities.map(toLocalEntity);
    const entityMap: Record<string, LocalEntity> = Object.create(null);
    for (const e of fullEntities) entityMap[e.id] = e;
    const tableCounts = computeConnectionCounts(
      fullEntities,
      rebuildInboundMap(entityMap),
    );
    const schemaAudit = auditVault(fullEntities, {
      includeContainment: true,
      ignoreDanglingTargets: true,
    });
    const schemaAuditNoContain = auditVault(fullEntities, {
      includeContainment: false,
      ignoreDanglingTargets: true,
    });
    const tableMissingSummary = filterEntities(fullEntities, {
      searchQuery: "",
      typeFilters: new Set(),
      labelFilters: new Set(),
      allowedTypes: null,
      showDraftsOnly: false,
      columnFilters: { summaryMode: "missing_summary" },
      connectionCounts: tableCounts,
    })
      .map((e) => e.id)
      .sort();

    // 1. Foreground active vault (warm-start contentLoaded: false cache)
    const fgWarm = createForegroundHarness(fixture123.entities, {
      warmCache: true,
    });
    const fgOrphans = await askSource(fgWarm.source, fixture123.vaultId, {
      maxConnections: 0,
      includeContainment: true,
      limit: 50,
    });
    expect(fgOrphans).toEqual({
      results: [],
      truncated: false,
      totalMatches: 0,
    });
    expect(fgWarm.readFullEntity).not.toHaveBeenCalled();

    const fgNoContain = await askSource(fgWarm.source, fixture123.vaultId, {
      maxConnections: 0,
      limit: 50,
    });
    expect(fgNoContain.totalMatches).toBe(
      schemaAuditNoContain.counts.zeroConnections,
    );
    expect(fgNoContain.results).toHaveLength(10);
    // 10 matching orphans are read only for formatting their page (<= 10), never all 123
    expect(fgWarm.readFullEntity).toHaveBeenCalledTimes(10);

    fgWarm.readFullEntity.mockClear();
    const fgMissingDesc = await askSource(fgWarm.source, fixture123.vaultId, {
      missingDescription: true,
      limit: 50,
    });
    expect(fgMissingDesc.totalMatches).toBe(
      schemaAudit.counts.missingDescriptions,
    );
    expect(fgMissingDesc.results.map((r) => r.id)).toEqual([
      "note-07",
      "note-08",
    ]);

    // Warm-start contentPreview hazard: missingSummary hydrates unloaded candidates and flags lore-only entities
    const fgMissingSummary = await askSource(
      fgWarm.source,
      fixture123.vaultId,
      { missingSummary: true, limit: 50 },
    );
    expect(fgMissingSummary.totalMatches).toBe(tableMissingSummary.length);
    expect(fgMissingSummary.results.map((r) => r.id).sort()).toEqual(
      tableMissingSummary,
    );
    expect(fgMissingSummary.results.map((r) => r.id)).toContain("character-05");
    expect(fgMissingSummary.results.map((r) => r.id)).toContain("location-02");

    // 2. Inactive vault (OPFS + warm graphEntities cache)
    const now = Date.now();
    const opfs = createMockOpfs();
    const db = await getDB();
    await db.put("vaults", {
      id: fixture123.vaultId,
      name: "123 Audit Vault",
      createdAt: 1,
      lastOpenedAt: 1,
      entityCount: 123,
    });
    const mtime = 1000;
    for (const e of fullEntities) {
      opfs.seedFile(
        ["vaults", fixture123.vaultId, `${e.id}.md`],
        stringifyEntity(e as unknown as Entity),
        mtime,
      );
    }
    await cacheService.bulkSet([
      ...fullEntities.map((e) => ({
        path: `${fixture123.vaultId}:${e.id}.md`,
        lastModified: mtime,
        entity: e as unknown as LocalEntity,
      })),
      ...fixture123.otherVaultEntities.map(toLocalEntity).map((other) => ({
        path: `${fixture123.otherVaultId}:${other.id}.md`,
        lastModified: mtime,
        entity: other,
      })),
    ]);
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: false,
      updatedAt: now,
    });
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: makeRegistry([fixture123.vaultId], now),
      updatedAt: now,
    });

    const inactiveProvider = new InactiveVaultAccessProvider({
      isMultiVaultEnabled: () => true,
      getOpfsRoot: async () => opfs.rootHandle,
      getActiveVaultId: () => "another-vault",
      locks: null,
      now: () => now,
    });
    const env = makeEnvelope(fixture123.vaultId, now);
    const opened = await inactiveProvider.openScopedSource(env);
    expect(opened).not.toBeNull();
    const readSpy = vi.spyOn(opened!.source, "readNote");

    const inactiveOrphans = await askSource(
      opened!.source,
      fixture123.vaultId,
      { maxConnections: 0, includeContainment: true, limit: 50 },
      env,
    );
    expect(inactiveOrphans).toEqual({
      vaultId: fixture123.vaultId,
      results: [],
      truncated: false,
      totalMatches: 0,
    });
    expect(readSpy).not.toHaveBeenCalled();

    const inactiveSummary = await askSource(
      opened!.source,
      fixture123.vaultId,
      { missingSummary: true, limit: 50 },
      env,
    );
    expect(inactiveSummary.results.map((r) => r.id).sort()).toEqual(
      tableMissingSummary,
    );
    const inactiveMissingImg = await askSource(
      opened!.source,
      fixture123.vaultId,
      { missingImage: true, limit: 50 },
      env,
    );
    expect(inactiveMissingImg.totalMatches).toBe(
      schemaAudit.counts.missingImages,
    );
    const inactiveUnlabelled = await askSource(
      opened!.source,
      fixture123.vaultId,
      { missingLabels: true, limit: 50 },
      env,
    );
    expect(inactiveUnlabelled.totalMatches).toBe(schemaAudit.counts.unlabelled);
    opened!.release();

    // 3. Background service worker (UI closed, Dexie-backed)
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
    const bgById = await runBackgroundAuditQueries([
      {
        id: "bg-orphans",
        args: { maxConnections: 0, includeContainment: true, limit: 50 },
      },
      { id: "bg-summary", args: { missingSummary: true, limit: 50 } },
      { id: "bg-desc", args: { missingDescription: true, limit: 50 } },
      { id: "bg-img", args: { missingImage: true, limit: 50 } },
      { id: "bg-lbl", args: { missingLabels: true, limit: 50 } },
    ]);
    expect(bgById.get("bg-orphans")).toEqual({
      results: [],
      truncated: false,
      totalMatches: 0,
    });
    expect(
      bgById
        .get("bg-summary")
        .results.map((r: { id: string }) => r.id)
        .sort(),
    ).toEqual(tableMissingSummary);
    expect(bgById.get("bg-desc").totalMatches).toBe(
      schemaAudit.counts.missingDescriptions,
    );
    expect(bgById.get("bg-img").totalMatches).toBe(
      schemaAudit.counts.missingImages,
    );
    expect(bgById.get("bg-lbl").totalMatches).toBe(
      schemaAudit.counts.unlabelled,
    );
  });

  it("handles directed, parallel, self-loop, dangling, draft, hidden-projection, and pagination edge cases", async () => {
    const edgeSeeds: FixtureSeed[] = [
      {
        id: "hub",
        title: "Hub Citadel",
        type: "location",
        labels: ["stronghold"],
        aliases: [],
        image: "images/hub.webp",
        content: "Main stronghold.",
        lore: "",
        connections: [
          { target: "hub", type: "self" },
          { target: "envoy", type: "friendly" },
          { target: "envoy", type: "neutral" },
          { target: "deleted-id", type: "enemy" },
          { target: "draft-agent", type: "enemy" },
        ],
      },
      {
        id: "envoy",
        title: "Guild Envoy",
        type: "character",
        labels: [],
        tags: ["legacy-envoy"],
        aliases: [],
        image: "silhouette:envoy",
        content: "",
        lore: "Secret double agent.",
        connections: [{ target: "hub", type: "friendly" }],
      },
      {
        id: "wing",
        title: "East Wing",
        type: "location",
        labels: ["wing"],
        aliases: [],
        parent: "hub",
        content: "Annex.",
        lore: "",
        connections: [],
      },
      {
        id: "ghost",
        title: "Phantom Spy",
        type: "character",
        labels: ["hidden"],
        aliases: [],
        visibility: "hidden",
        content: "Hidden.",
        lore: "GM secret.",
        connections: [{ target: "hub", type: "secret_advisor", hidden: true }],
      },
      {
        id: "draft-agent",
        title: "Draft Agent",
        type: "character",
        status: "draft",
        labels: ["wip"],
        aliases: [],
        content: "",
        lore: "",
        connections: [{ target: "hub", type: "enemy" }],
      },
    ];

    const fg = createForegroundHarness(edgeSeeds, {
      vaultId: "edge-vault",
      warmCache: true,
    });

    // Self-loop + parallel edges + dangling deleted/draft targets + hidden GM edge:
    // Active non-draft entities: hub, envoy, wing, ghost.
    // Hub outbound: self (1), envoy x2 (2) -> 3 outbound. Inbound: self (1), envoy (1), ghost (1) -> 3 inbound.
    const hubEdges = await askSource(fg.source, "edge-vault", {
      query: "Hub Citadel",
      includeConnectionCount: true,
      draftPolicy: "exclude",
    });
    expect(hubEdges.results[0]).toMatchObject({
      id: "hub",
      connectionCount: { inbound: 3, outbound: 3, total: 6 },
    });

    // Neighbors mode collapses parallel edges + reciprocal envoy + self-loop
    const hubNeighbors = await askSource(fg.source, "edge-vault", {
      query: "Hub Citadel",
      includeConnectionCount: true,
      countMode: "neighbors",
      draftPolicy: "exclude",
    });
    expect(hubNeighbors.results[0]).toMatchObject({
      id: "hub",
      connectionCount: { inbound: 3, outbound: 2, total: 3 },
    });

    // Directed connectedTo query
    const incomingToHub = await askSource(fg.source, "edge-vault", {
      connectedTo: "hub",
      connectionDirection: "outgoing",
      includeContainment: true,
    });
    expect(incomingToHub.results.map((r) => r.id)).toEqual([
      "wing",
      "envoy",
      "hub",
      "ghost",
    ]);

    // Dangling/deleted target yields zero matches (no existence oracle)
    const dangling = await askSource(fg.source, "edge-vault", {
      connectedTo: "deleted-id",
    });
    expect(dangling.results).toEqual([]);
    expect(dangling.totalMatches).toBe(0);

    // Draft isolation (`draftPolicy: "only"` drops edges to non-draft `hub`)
    const draftsOnly = await askSource(fg.source, "edge-vault", {
      draftPolicy: "only",
      includeConnectionCount: true,
    });
    expect(draftsOnly.results).toEqual([
      expect.objectContaining({
        id: "draft-agent",
        connectionCount: { inbound: 0, outbound: 0, total: 0 },
      }),
    ]);

    // Restricted visibility projection isolates hidden entities and their incident edges
    const summaries = await fg.source.listNotes!();
    const visibleFiltered = await filterSearchSummariesWithGraph(
      summaries,
      { includeConnectionCount: true, maxConnections: 10 },
      {
        isCurrent: () => true,
        readNote: (id) => fg.source.readNote(id),
      },
      {
        visibility: { sharedMode: true, defaultVisibility: "visible" },
        includeHiddenConnections: false,
      },
    );
    expect(visibleFiltered?.matched.map((m) => m.id)).not.toContain("ghost");
    expect(visibleFiltered?.connectionIndex?.counts.hub).toEqual({
      inbound: 2,
      outbound: 3,
      total: 5,
    });

    // Scoped cursor invalidation when filter params change
    const now = Date.now();
    const env = makeEnvelope("edge-vault", now);
    const page1 = await askSource(
      fg.source,
      "edge-vault",
      { minConnections: 1, limit: 1 },
      env,
    );
    expect(page1.truncated).toBe(true);
    expect(page1.totalMatches).toBe(3);
    const tampered = await askSource(
      fg.source,
      "edge-vault",
      { minConnections: 2, limit: 1, cursor: page1.nextCursor },
      env,
    );
    expect(tampered.errorCode).toBe("invalid_cursor");

    const page2 = await askSource(
      fg.source,
      "edge-vault",
      { minConnections: 1, limit: 1, cursor: page1.nextCursor },
      env,
    );
    expect(page2.results).toHaveLength(1);
    expect(page2.totalMatches).toBe(3);
  });
});
