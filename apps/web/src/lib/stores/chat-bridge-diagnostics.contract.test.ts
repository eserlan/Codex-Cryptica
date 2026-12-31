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
  analyzeVaultGraph,
  auditVault,
  MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
  VaultGraphAnalysisLimitError,
  type Entity,
  type GrantRegistryState,
  type RequestEnvelope,
} from "schema";
import { answerCommand, MAX_REPLY_CHARS } from "chat-bridge-engine/src/answer";
import type { NoteSource, ShareGrant } from "chat-bridge-engine";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_GRANTS_KEY,
} from "#lib/config/chat-bridge.js";
import { computeVaultAuditCounts } from "#lib/components/table/vaultAudit.js";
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

async function askDiag(
  source: NoteSource,
  vaultId: string,
  name: "audit_vault" | "analyze_graph",
  args: Record<string, unknown>,
  options: {
    envelope?: RequestEnvelope;
    expiresAt?: number;
    now?: number;
  } = {},
) {
  const grant: ShareGrant = {
    vaultId,
    expiresAt: options.expiresAt ?? Date.now() + 60_000,
  };
  const raw = await answerCommand(
    {
      name,
      value: JSON.stringify(args),
      ...(options.envelope ? { envelope: options.envelope } : {}),
    },
    grant,
    source,
    () => options.now ?? Date.now(),
  );
  return raw === null ? null : { raw, body: JSON.parse(raw) };
}

async function runBackgroundDiagnostics(
  queries: Array<{
    id: string;
    name: "audit_vault" | "analyze_graph";
    args: Record<string, unknown>;
  }>,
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
              name: q.name,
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

function stripVaultId(payload: Record<string, unknown>) {
  const { vaultId: _vaultId, ...rest } = payload;
  return rest;
}

function assertNoDiagnosticsLeak(raw: string) {
  expect(raw).not.toContain("Secret treasury ledger");
  expect(raw).not.toContain("Charter and influence");
  expect(raw).not.toContain("images/");
  expect(raw).not.toContain('"contentPreview"');
  expect(raw).not.toContain('"gmOnlyExcerpt"');
  expect(raw).not.toContain('"lore"');
  expect(raw).not.toContain('"content"');
}

describe("chat-bridge diagnostics (audit_vault & analyze_graph) cross-layer contract", () => {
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

  it("matches schema core & native Table across foreground, inactive, and background paths on the 123-entity fixture", async () => {
    const fullEntities = fixture123.entities.map(toLocalEntity);
    const entityMap: Record<string, LocalEntity> = Object.create(null);
    for (const e of fullEntities) entityMap[e.id] = e;
    const tableCounts = computeConnectionCounts(
      fullEntities,
      rebuildInboundMap(entityMap),
    );
    const nativeTableAudit = computeVaultAuditCounts(fullEntities, tableCounts);
    const schemaAuditDefault = auditVault(fullEntities, {
      includeContainment: false,
      ignoreDanglingTargets: true,
    });
    const schemaAuditContain = auditVault(fullEntities, {
      includeContainment: true,
      ignoreDanglingTargets: true,
    });
    expect(nativeTableAudit).toEqual(schemaAuditDefault.counts);

    const schemaGraphAll = analyzeVaultGraph(fullEntities, {
      includeContainment: false,
      limit: 10,
    } as never);

    // 1. Foreground active vault (warm-start contentLoaded: false cache)
    const fgWarm = createForegroundHarness(fixture123.entities, {
      warmCache: true,
    });
    const fgAuditDefault = (await askDiag(
      fgWarm.source,
      fixture123.vaultId,
      "audit_vault",
      {},
    ))!;
    expect(fgAuditDefault.body.counts).toEqual(nativeTableAudit);
    expect(fgAuditDefault.body.findings).toBeUndefined();
    expect(fgAuditDefault.body.truncated).toBe(false);
    // Warm-start cache only hydrates the 2 ambiguous entries lacking description metadata (note-07, note-08)
    expect(fgWarm.readFullEntity).toHaveBeenCalledTimes(2);
    expect(fgWarm.readFullEntity).toHaveBeenCalledWith("note-07", {
      maxBytes: 1048576,
    });
    expect(fgWarm.readFullEntity).toHaveBeenCalledWith("note-08", {
      maxBytes: 1048576,
    });

    fgWarm.readFullEntity.mockClear();
    const fgAuditContain = (await askDiag(
      fgWarm.source,
      fixture123.vaultId,
      "audit_vault",
      {
        includeContainment: true,
        categories: ["zeroConnections", "missingDescriptions"],
        limit: 50,
      },
    ))!;
    expect(fgAuditContain.body.counts).toEqual(schemaAuditContain.counts);
    expect(fgAuditContain.body.counts.zeroConnections).toBe(0);
    expect(
      fgAuditContain.body.findings.missingDescriptions.items.map(
        (i: { id: string }) => i.id,
      ),
    ).toEqual(["note-07", "note-08"]);
    assertNoDiagnosticsLeak(fgAuditContain.raw);
    expect(fgWarm.readFullEntity).toHaveBeenCalledTimes(2);

    // Post-index type scoping preserves cross-type connections (matching native Table Unconnected characters)
    fgWarm.readFullEntity.mockClear();
    const fgChars = (await askDiag(
      fgWarm.source,
      fixture123.vaultId,
      "audit_vault",
      { type: "character", includeContainment: false },
    ))!;
    expect(fgChars.body.snapshotEntityCount).toBe(123);
    expect(fgChars.body.scopedEntityCount).toBe(22);
    expect(fgChars.body.counts.zeroConnections).toBe(0);
    expect(fgWarm.readFullEntity).not.toHaveBeenCalled();

    // analyze_graph makes zero readFullEntity calls and fits within MAX_REPLY_CHARS
    const fgGraph = (await askDiag(
      fgWarm.source,
      fixture123.vaultId,
      "analyze_graph",
      {},
    ))!;
    expect(fgWarm.readFullEntity).not.toHaveBeenCalled();
    expect(JSON.stringify(fgGraph.raw).length).toBeLessThanOrEqual(
      MAX_REPLY_CHARS - 200,
    );
    expect(fgGraph.body.snapshotEntityCount).toBe(
      schemaGraphAll.snapshotEntityCount,
    );
    expect(fgGraph.body.edgeCount).toBe(schemaGraphAll.edgeCount);
    expect(fgGraph.body.disconnectedComponents.isolatedNodeCount).toBe(
      fgGraph.body.orphans.total +
        fgGraph.body.directedStats.selfLoopOnlyNodeCount,
    );
    expect(
      fgGraph.body.degreeDistribution.buckets.reduce(
        (sum: number, b: { count: number }) => sum + b.count,
        0,
      ),
    ).toBe(123);
    assertNoDiagnosticsLeak(fgGraph.raw);

    // 2. Inactive vault (OPFS + warm cache + v2 envelope + v2 cursor pagination)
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
      getDefaultVisibility: async () => "visible",
      locks: null,
      now: () => now,
    });
    const env = makeEnvelope(fixture123.vaultId, now);
    const opened = await inactiveProvider.openScopedSource(env);
    expect(opened).not.toBeNull();
    const readSpy = vi.spyOn(opened!.source, "readNote");

    const inactiveAudit = (await askDiag(
      opened!.source,
      fixture123.vaultId,
      "audit_vault",
      {
        includeContainment: true,
        categories: ["zeroConnections", "missingDescriptions"],
        limit: 50,
      },
      { envelope: env, now },
    ))!;
    expect(inactiveAudit.body.vaultId).toBe(fixture123.vaultId);
    expect(stripVaultId(inactiveAudit.body)).toEqual(fgAuditContain.body);

    readSpy.mockClear();
    const inactiveGraph = (await askDiag(
      opened!.source,
      fixture123.vaultId,
      "analyze_graph",
      {},
      { envelope: env, now },
    ))!;
    expect(inactiveGraph.body.vaultId).toBe(fixture123.vaultId);
    expect(stripVaultId(inactiveGraph.body)).toEqual(fgGraph.body);
    expect(readSpy).not.toHaveBeenCalled();

    // Multi-vault v2 pagination and cursor tampering rejection
    const hubsPage1 = (await askDiag(
      opened!.source,
      fixture123.vaultId,
      "analyze_graph",
      { sections: ["hubs"], limit: 5 },
      { envelope: env, now },
    ))!;
    expect(hubsPage1.body.hubs.returned).toBe(5);
    expect(hubsPage1.body.hubs.nextCursor).toMatch(/^v2:/);
    const hubsPage2 = (await askDiag(
      opened!.source,
      fixture123.vaultId,
      "analyze_graph",
      { sections: ["hubs"], limit: 5, cursor: hubsPage1.body.hubs.nextCursor },
      { envelope: env, now },
    ))!;
    expect(hubsPage2.body.hubs.returned).toBe(5);
    expect(hubsPage2.body.hubs.items[0].id).not.toBe(
      hubsPage1.body.hubs.items[0].id,
    );
    const tampered = (await askDiag(
      opened!.source,
      fixture123.vaultId,
      "analyze_graph",
      {
        sections: ["orphans"],
        limit: 5,
        cursor: hubsPage1.body.hubs.nextCursor,
      },
      { envelope: env, now },
    ))!;
    expect(tampered.body.errorCode).toBe("invalid_cursor");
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
    const bgById = await runBackgroundDiagnostics([
      {
        id: "bg-audit-default",
        name: "audit_vault",
        args: {},
      },
      {
        id: "bg-audit-contain",
        name: "audit_vault",
        args: {
          includeContainment: true,
          categories: ["zeroConnections", "missingDescriptions"],
          limit: 50,
        },
      },
      {
        id: "bg-graph",
        name: "analyze_graph",
        args: {},
      },
    ]);
    expect(bgById.get("bg-audit-default")!.body).toEqual(fgAuditDefault.body);
    expect(bgById.get("bg-audit-contain")!.body).toEqual(fgAuditContain.body);
    expect(bgById.get("bg-graph")!.body).toEqual(fgGraph.body);
    assertNoDiagnosticsLeak(bgById.get("bg-graph")!.raw);

    // AI-disabled refuses background diagnostics completely
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: true,
      updatedAt: now + 1,
    });
    const refusedBg = await runBackgroundDiagnostics([
      { id: "bg-disabled", name: "audit_vault", args: {} },
    ]);
    expect(refusedBg.size).toBe(0);
  });

  it("handles topology edge cases, prototype-key IDs, warm-start lore hydration, revocation, and vault_too_large limits", async () => {
    const edgeSeeds: FixtureSeed[] = [
      {
        id: "__proto__",
        title: "Proto Node",
        type: "location",
        labels: ["root"],
        aliases: [],
        image: "images/proto.webp",
        content: "Main node.",
        lore: "",
        connections: [
          { target: "constructor", type: "friendly" },
          { target: "constructor", type: "ally" },
          { target: "deleted-missing", type: "enemy" },
        ],
      },
      {
        id: "constructor",
        title: "Constructor Node",
        type: "character",
        labels: [],
        tags: ["legacy"],
        aliases: [],
        image: "silhouette:c",
        content: "",
        lore: "Secret lore-only description.",
        connections: [{ target: "__proto__", type: "friendly" }],
      },
      {
        id: "loop-only",
        title: "Loop Only",
        type: "note",
        labels: ["solo"],
        aliases: [],
        content: "Self-linked.",
        lore: "",
        connections: [{ target: "loop-only", type: "self" }],
      },
      {
        id: "annex",
        title: "Annex",
        type: "location",
        labels: ["wing"],
        aliases: [],
        parent: "__proto__",
        content: "Containment only.",
        lore: "",
        connections: [],
      },
    ];

    const fg = createForegroundHarness(edgeSeeds, {
      vaultId: "edge-vault",
      warmCache: true,
    });
    // Simulate a warm-start cache row with empty contentPreview on a lore-only entity
    (
      fg.entityMap.constructor as unknown as { contentPreview?: string }
    ).contentPreview = "";

    // Lore-only warm-start candidate hydrates cleanly without misclassifying as missingDescriptions
    const audit = (await askDiag(fg.source, "edge-vault", "audit_vault", {
      categories: ["missingDescriptions", "zeroConnections"],
      limit: 10,
    }))!;
    expect(audit.body.counts.missingDescriptions).toBe(0);
    expect(audit.body.counts.zeroConnections).toBe(1); // annex only; loop-only has self-loop
    expect(audit.body.counts.unlabelled).toBe(0); // constructor has legacy tag
    expect(audit.body.counts.missingImages).toBe(3); // constructor has silhouette, loop-only & annex lack image
    expect(fg.readFullEntity).toHaveBeenCalledWith("constructor", {
      maxBytes: 1048576,
    });

    const graph = (await askDiag(fg.source, "edge-vault", "analyze_graph", {
      includeContainment: false,
      reachabilityFrom: "nonexistent-id",
    }))!;
    expect(graph.body.bridges.total).toBe(0); // parallel + reciprocal edges are never bridges
    expect(graph.body.directedStats.selfLoopOnlyNodeCount).toBe(1);
    expect(graph.body.orphans.total).toBe(1); // annex without containment
    expect(graph.body.disconnectedComponents.isolatedNodeCount).toBe(2); // annex + loop-only
    expect(graph.body.directedStats.reachability).toEqual({
      originId: "nonexistent-id",
      existsInSnapshot: false,
      directedReachableCount: 0,
      undirectedReachableCount: 0,
      directedUnreachableCount: 0,
      maxDirectedDistance: 0,
      maxUndirectedDistance: 0,
    });

    // Expired or revoked grant returns null immediately
    expect(
      await askDiag(
        fg.source,
        "edge-vault",
        "audit_vault",
        {},
        {
          expiresAt: 100,
          now: 200,
        },
      ),
    ).toBeNull();
    expect(
      await askDiag(fg.source, "other-vault", "analyze_graph", {}),
    ).toBeNull();

    // Over-limit vault maps VaultGraphAnalysisLimitError to structured vault_too_large refusal
    const oversizedSource: NoteSource = {
      activeVaultId: () => "huge-vault",
      findNotes: async () => [],
      readNote: async () => null,
      connectionsOf: () => [],
      listNotes: async () => {
        throw new VaultGraphAnalysisLimitError(
          "entities",
          MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES + 1,
          MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
        );
      },
    };
    const tooLarge = (await askDiag(
      oversizedSource,
      "huge-vault",
      "analyze_graph",
      {},
    ))!;
    expect(tooLarge.body).toMatchObject({
      status: "unavailable",
      errorCode: "vault_too_large",
      resource: "entities",
      actual: MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES + 1,
      limit: MAX_GRAPH_ANALYSIS_EXAMINED_ENTITIES,
    });
  });
});
