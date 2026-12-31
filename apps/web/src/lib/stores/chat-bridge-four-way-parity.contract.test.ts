import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  const s = (v: unknown) => v;
  (globalThis as Record<string, unknown>).$state = Object.assign(s, {
    raw: s,
    snapshot: s,
  });
});

import {
  analyzeVaultGraph,
  auditVault,
  type Entity,
  type GrantRegistryState,
  type RequestEnvelope,
} from "schema";
import { answerCommand, MAX_REPLY_CHARS } from "chat-bridge-engine/src/answer";
import { filterSearchSummariesWithGraph } from "chat-bridge-engine/src/search-graph";
import type { NoteSource } from "chat-bridge-engine";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_GRANTS_KEY,
} from "#lib/config/chat-bridge.js";
import {
  filterEntities,
  type TableColumnFilters,
} from "#lib/components/explorer/entityListFiltering.js";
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
import {
  computeConnectionCounts,
  countIncompleteEntities,
} from "../../routes/(app)/table/table-data.js";
import { createVaultNoteSource } from "./chat-bridge.svelte.js";
import { rebuildInboundMap } from "./vault/relationships.js";
import type { LocalEntity } from "./vault/types.js";

type Seed = Omit<Entity, "connections" | "status" | "visibility"> & {
  status?: "active" | "draft";
  visibility?: "visible" | "hidden";
  tags?: string[];
  summary?: string;
  connections: Array<{ target: string; type: string; hidden?: boolean }>;
};
type Fixture = {
  vaultId: string;
  otherVaultId: string;
  defaultVisibility: "visible" | "hidden";
  entities: Seed[];
  otherVaultEntities: Seed[];
};
type Tool = "search_entities" | "audit_vault" | "analyze_graph";

const load = (n: string) =>
  JSON.parse(
    readFileSync(resolve(process.cwd(), "../../fixtures/mcp", n), "utf8"),
  ) as Fixture;
const fixture123 = load("graph-audit-123-vault.json");
const fixtureEdge = load("graph-audit-edge-cases-vault.json");
const toLocal = (s: Seed): LocalEntity =>
  ({
    ...s,
    status: s.status ?? "active",
    labels: s.labels.length > 0 ? [...s.labels] : [...(s.tags ?? [])],
    aliases: [...s.aliases],
    visibility: s.visibility ?? "visible",
    connections: s.connections.map((c) => ({ ...c, strength: 1 })),
    _path: [`${s.id}.md`],
    contentLoaded: true,
  }) as LocalEntity;
const toWarm = (vId: string, s: Seed): LocalEntity => {
  const w = toCachedGraphEntity(
    toCacheWriteBundle(
      `${vId}:${s.id}.md`,
      1000,
      toLocal(s) as Record<string, unknown>,
      1000,
    ).graphRecord,
  ).entity;
  if (s.id === "desc-summary-only")
    delete (w as { contentPreview?: string }).contentPreview;
  return w;
};

function mockOpfs(vaultId: string, entities: LocalEntity[]) {
  const files = new Map(
    entities.map((e) => [
      `${e.id}.md`,
      stringifyEntity(e as unknown as Entity),
    ]),
  );
  const miss = () =>
    Promise.reject(
      Object.assign(new Error("Missing"), { name: "NotFoundError" }),
    );
  const fh = (name: string, t: string) => ({
    kind: "file",
    name,
    getFile: async () => ({
      name,
      size: t.length,
      lastModified: 1000,
      text: async () => t,
    }),
  });
  const vDir = {
    kind: "directory",
    name: vaultId,
    getDirectoryHandle: miss,
    getFileHandle: (n: string) =>
      files.has(n) ? Promise.resolve(fh(n, files.get(n)!)) : miss(),
    entries: async function* () {
      for (const [k, v] of files) yield [k, fh(k, v)];
    },
  };
  const vaults = {
    kind: "directory",
    name: "vaults",
    getDirectoryHandle: (n: string) =>
      n === vaultId ? Promise.resolve(vDir) : miss(),
  };
  return {
    kind: "directory",
    name: "",
    getDirectoryHandle: (n: string) =>
      n === "vaults" ? Promise.resolve(vaults) : miss(),
  } as unknown as FileSystemDirectoryHandle;
}

const ask = async (
  src: NoteSource,
  vaultId: string,
  name: Tool,
  args: Record<string, unknown>,
  env?: RequestEnvelope,
  now = Date.now(),
) => {
  const raw = (await answerCommand(
    { name, value: JSON.stringify(args), ...(env ? { envelope: env } : {}) },
    { vaultId, expiresAt: now + 60_000 },
    src,
    () => now,
  ))!;
  return { raw, body: JSON.parse(raw) as Record<string, any> };
};

async function runBg(name: Tool, args: Record<string, unknown>) {
  let reply = "";
  let sent = false;
  await handleChatPush({
    showNotification: vi.fn(async () => {}),
    fetch: vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/take")) {
        const reads = sent
          ? []
          : [{ id: "q", name, value: JSON.stringify(args) }];
        sent = true;
        return Response.json({ reads, writes: 0 });
      }
      if (url.endsWith("/answer"))
        reply = String(Object.fromEntries(init?.body as URLSearchParams).text);
      return new Response(null, { status: 204 });
    }),
  });
  return JSON.parse(reply) as Record<string, any>;
}

const idsOf = (body: Record<string, any>) =>
  (body.results as Array<{ id: string }>).map((r) => r.id).sort();
const stripScope = ({
  vaultId: _v,
  nextCursor: _c,
  ...rest
}: Record<string, unknown>) => rest;
const noLeak = (raw: string) => {
  for (const s of [
    "Secret treasury ledger",
    "GM secret dossier",
    "GM-only hidden",
    "images/",
    '"contentPreview"',
    '"gmOnlyExcerpt"',
    '"lore"',
    '"content"',
  ])
    expect(raw).not.toContain(s);
};

function nativeTable(seeds: Seed[]) {
  const entities = seeds.map(toLocal);
  const counts = computeConnectionCounts(
    entities,
    rebuildInboundMap(Object.fromEntries(entities.map((e) => [e.id, e]))),
  );
  return {
    entities,
    counts,
    auditCounts: computeVaultAuditCounts(entities, counts),
    incompleteCount: countIncompleteEntities(entities, counts),
    ids: (columnFilters: TableColumnFilters) =>
      filterEntities(entities, {
        searchQuery: "",
        typeFilters: new Set(),
        labelFilters: new Set(),
        allowedTypes: null,
        showDraftsOnly: false,
        connectionCounts: counts,
        columnFilters,
      })
        .map((e) => e.id)
        .sort(),
  };
}

async function setupFourWay(
  fix: Fixture,
  defVis: "visible" | "hidden" = fix.defaultVisibility,
) {
  const now = Date.now();
  const full = fix.entities.map(toLocal);
  const byId = new Map(full.map((e) => [e.id, e]));
  const warmMap = Object.fromEntries(
    fix.entities.map((s) => [s.id, toWarm(fix.vaultId, s)]),
  );
  const readFullEntity = vi.fn(async (id: string) => byId.get(id) ?? null);
  const fgSource = createVaultNoteSource(
    {
      activeVaultId: fix.vaultId,
      allEntities: Object.values(warmMap),
      defaultVisibility: defVis,
      entities: warmMap,
      isGuest: false,
      readFullEntity,
    },
    () => false,
  );
  const db = await getDB();
  await db.put("vaults", {
    id: fix.vaultId,
    name: fix.vaultId,
    createdAt: 1,
    lastOpenedAt: 1,
    entityCount: full.length,
  });
  await db.put("settings", defVis, `defaultVisibility_${fix.vaultId}`);
  await cacheService.bulkSet(
    [...full, ...fix.otherVaultEntities.map(toLocal)].map((entity, idx) => ({
      path: `${idx < full.length ? fix.vaultId : fix.otherVaultId}:${entity.id}.md`,
      lastModified: 1000,
      entity,
    })),
  );
  const grant = {
    grantId: `grant-${fix.vaultId}`,
    connectionId: "c1",
    vaultId: fix.vaultId,
    scope: "read" as const,
    createdAt: now - 10_000,
    updatedAt: now - 10_000,
    expiresAt: now + 60_000,
    consentVersion: 1,
    imagesConsented: true,
    version: 1,
  };
  const registry: GrantRegistryState = {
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
    grants: { [grant.grantId]: grant },
  };
  await entityDb.appSettings.bulkPut([
    { key: CHAT_BRIDGE_AI_DISABLED_KEY, value: false, updatedAt: now },
    { key: CHAT_BRIDGE_GRANTS_KEY, value: registry, updatedAt: now },
    {
      key: CHAT_BRIDGE_BACKGROUND_KEY,
      value: {
        key: "c1.secret",
        relayUrl: "https://relay.example",
        grant: { vaultId: fix.vaultId, expiresAt: now + 60_000 },
        defaultVisibility: defVis,
      },
      updatedAt: now,
    },
  ]);
  const provider = new InactiveVaultAccessProvider({
    isMultiVaultEnabled: () => true,
    getOpfsRoot: async () => mockOpfs(fix.vaultId, full),
    getActiveVaultId: () => "other-open",
    getDefaultVisibility: async () => defVis,
    locks: null,
    now: () => now,
  });
  const envelope: RequestEnvelope = {
    contractVersion: 2,
    requestId: `req-${fix.vaultId}`,
    connectionId: "c1",
    clientId: "client-1",
    grantId: grant.grantId,
    vaultId: fix.vaultId,
    scope: "read",
    expectedVaultId: fix.vaultId,
    grantVersion: 1,
    admittedAt: now - 500,
    expiresAt: now + 60_000,
  };
  const opened = (await provider.openScopedSource(envelope))!;
  const verify = async (name: Tool, args: Record<string, unknown>) => {
    const fgRes = await ask(fgSource, fix.vaultId, name, args, undefined, now);
    const inRes = await ask(
      opened.source,
      fix.vaultId,
      name,
      args,
      envelope,
      now,
    );
    expect(inRes.body.vaultId).toBe(fix.vaultId);
    if (fgRes.body.nextCursor) expect(inRes.body.nextCursor).toMatch(/^v2:/);
    expect(stripScope(inRes.body)).toEqual(stripScope(fgRes.body));
    expect(await runBg(name, args)).toEqual(fgRes.body);
    return fgRes;
  };
  return {
    fgSource,
    readFullEntity,
    opened,
    envelope,
    now,
    verify,
    release: () => opened.release(),
  };
}

async function sweepPages(
  run: (c?: string) => Promise<Record<string, any>>,
  get: (b: Record<string, any>) => {
    items: Array<{ id?: string; type?: string }>;
    truncated: boolean;
    nextCursor?: string;
    total?: number;
  },
) {
  const ids: string[] = [];
  for (let i = 0, cursor: string | undefined; i < 20; i++) {
    const p = get(await run(cursor));
    for (const item of p.items) ids.push(item.id ?? item.type ?? "");
    if (!p.truncated) return { ids, total: p.total };
    cursor = p.nextCursor;
  }
  throw new Error("Pagination sweep exceeded guard");
}

async function resetDbs() {
  cacheService.invalidatePreload();
  await Promise.all(entityDb.tables.map((t) => t.clear()));
  const db = await getDB();
  await db.clear("vaults");
  await db.clear("settings");
}

describe("chat-bridge four-way parity contract (WS04 #6763)", () => {
  beforeEach(resetDbs);
  afterEach(resetDbs);

  it("matches Native Table/Explorer and all 3 MCP paths across 123-entity fixture", async () => {
    const table = nativeTable(fixture123.entities);
    expect(table.auditCounts).toEqual(
      auditVault(table.entities, {
        includeContainment: false,
        ignoreDanglingTargets: true,
      }).counts,
    );
    const ctx = await setupFourWay(fixture123);
    try {
      expect(
        (
          await ctx.verify("search_entities", {
            maxConnections: 0,
            includeContainment: true,
            limit: 50,
          })
        ).body,
      ).toEqual({ results: [], truncated: false, totalMatches: 0 });
      for (const [args, col] of [
        [{ maxConnections: 0, limit: 50 }, { connectionsMode: "zero" }],
        [
          { missingSummary: true, limit: 50 },
          { summaryMode: "missing_summary" },
        ],
        [{ missingImage: true, limit: 50 }, { imageMode: "missing_image" }],
        [{ missingLabels: true, limit: 50 }, { labelMode: "has_none" }],
      ] as Array<[Record<string, unknown>, TableColumnFilters]>)
        expect(idsOf((await ctx.verify("search_entities", args)).body)).toEqual(
          table.ids(col),
        );
      expect(
        (await ctx.verify("search_entities", { minConnections: 1, limit: 50 }))
          .body.totalMatches,
      ).toBe(table.ids({ connectionsMode: "has_connections" }).length);
      expect(
        idsOf(
          (
            await ctx.verify("search_entities", {
              missingDescription: true,
              limit: 50,
            })
          ).body,
        ),
      ).toEqual(["note-07", "note-08"]);
      expect(
        (await ctx.verify("search_entities", { incomplete: true, limit: 50 }))
          .body.totalMatches,
      ).toBe(table.incompleteCount);
      expect((await ctx.verify("audit_vault", {})).body.counts).toEqual(
        table.auditCounts,
      );
      const aud = await ctx.verify("audit_vault", {
        includeContainment: true,
        categories: [
          "zeroConnections",
          "missingDescriptions",
          "missingImages",
          "unlabelled",
          "incomplete",
        ],
        limit: 50,
      });
      expect(aud.body.counts.zeroConnections).toBe(0);
      noLeak(aud.raw);
      const graph = await ctx.verify("analyze_graph", {});
      noLeak(graph.raw);
      expect(JSON.stringify(graph.raw).length).toBeLessThanOrEqual(
        MAX_REPLY_CHARS - 200,
      );
      expect(graph.body.disconnectedComponents.isolatedNodeCount).toBe(
        graph.body.orphans.total +
          graph.body.directedStats.selfLoopOnlyNodeCount,
      );
    } finally {
      ctx.release();
    }
  });

  it("enforces parity on edge-case topology, summary vs description, warm-start hydration, and composed queries", async () => {
    const clean = fixtureEdge.entities
      .filter((e) => e.status !== "draft")
      .map((e) => ({
        ...e,
        connections: e.connections.filter(
          (c) => c.target !== "deleted-missing",
        ),
      }));
    const cleanTable = nativeTable(clean);
    expect(
      nativeTable(fixtureEdge.entities).counts["cluster-a-pair-1"].outbound,
    ).toBe(3); // Native counts dangling; MCP drops it
    expect(
      auditVault(clean as unknown as Entity[], { ignoreDanglingTargets: true })
        .counts.unlabelled,
    ).toBe(1);
    const ctx = await setupFourWay(fixtureEdge);
    try {
      ctx.readFullEntity.mockClear();
      expect(
        idsOf(
          (
            await ctx.verify("search_entities", {
              missingSummary: true,
              limit: 50,
            })
          ).body,
        ),
      ).toEqual(cleanTable.ids({ summaryMode: "missing_summary" }));
      expect(ctx.readFullEntity).toHaveBeenCalledWith("desc-lore-only");
      const idCases: Array<[Record<string, unknown>, string[]]> = [
        [
          { maxConnections: 0, limit: 50 },
          cleanTable.ids({ connectionsMode: "zero" }),
        ],
        [
          { maxConnections: 0, includeContainment: true, limit: 50 },
          ["orphan-empty"],
        ],
        [
          { connectionTypes: ["ally", "rival"], limit: 50 },
          ["cluster-a-pair-1", "cluster-a-pair-2"],
        ],
        [
          {
            type: "character",
            labels: ["desc-test"],
            missingSummary: true,
            minConnections: 1,
          },
          ["desc-lore-only"],
        ],
        [
          { missingDescription: true, limit: 50 },
          ["desc-whitespace", "orphan-empty"],
        ],
      ];
      for (const [args, exp] of idCases)
        expect(idsOf((await ctx.verify("search_entities", args)).body)).toEqual(
          exp,
        );
      expect(
        (
          await ctx.verify("search_entities", {
            query: "Cluster A Pair One",
            includeConnectionCount: true,
            countMode: "edges",
          })
        ).body.results[0].connectionCount,
      ).toEqual({ inbound: 2, outbound: 2, total: 4 });
      expect(
        (
          await ctx.verify("search_entities", {
            query: "Cluster A Pair One",
            includeConnectionCount: true,
            countMode: "neighbors",
          })
        ).body.results[0].connectionCount,
      ).toEqual({ inbound: 2, outbound: 1, total: 2 });
      expect(
        idsOf(
          (
            await ctx.verify("search_entities", {
              connectedTo: "cluster-a-hub",
              connectionDirection: "outgoing",
              includeContainment: true,
              limit: 50,
            })
          ).body,
        ),
      ).toContain("contained-only");
      expect(
        (
          await ctx.verify("search_entities", {
            draftPolicy: "only",
            includeConnectionCount: true,
          })
        ).body.results,
      ).toEqual([
        expect.objectContaining({
          id: "draft-linked",
          connectionCount: { inbound: 0, outbound: 0, total: 0 },
        }),
      ]);
      expect(
        (await ctx.verify("audit_vault", { draftPolicy: "include" })).body
          .counts.totalEntities,
      ).toBe(19);
      const scoped = await ctx.verify("audit_vault", {
        type: "character",
        labels: ["cluster-a"],
        categories: ["zeroConnections", "missingImages"],
        limit: 20,
      });
      expect(scoped.body).toMatchObject({
        scopedEntityCount: 2,
        counts: { zeroConnections: 0 },
      });
      noLeak(scoped.raw);
      const gL = await ctx.verify("analyze_graph", {
        includeContainment: false,
        componentSort: "largest",
        includeIsolatedComponents: true,
        reachabilityFrom: "dir-mid",
      });
      noLeak(gL.raw);
      expect(
        gL.body.bridges.items.map(
          (x: { fromId: string; toId: string }) => `${x.fromId}->${x.toId}`,
        ),
      ).not.toContain("cluster-a-pair-1->cluster-a-pair-2");
      expect(gL.body.disconnectedComponents).toMatchObject({
        clusterCount: 2,
        isolatedNodeCount:
          gL.body.orphans.total + gL.body.directedStats.selfLoopOnlyNodeCount,
      });
      expect(gL.body.directedStats.reachability).toMatchObject({
        originId: "dir-mid",
        directedReachableCount: 2,
        undirectedReachableCount: 3,
      });
      expect(
        (
          await ctx.verify("analyze_graph", {
            sections: ["disconnectedComponents"],
            componentSort: "smallest",
          })
        ).body.disconnectedComponents.items[0].size,
      ).toBe(3);
    } finally {
      ctx.release();
    }
  });

  it("sweeps multi-page pagination identically and keeps readFullEntity at 0 on analyze_graph and 123-entity orphan search", async () => {
    const fg123 = await setupFourWay(fixture123);
    try {
      fg123.readFullEntity.mockClear();
      await ask(fg123.fgSource, fixture123.vaultId, "search_entities", {
        maxConnections: 0,
        includeContainment: true,
        limit: 50,
      });
      expect(fg123.readFullEntity).not.toHaveBeenCalled();
    } finally {
      fg123.release();
    }
    const ctx = await setupFourWay(fixtureEdge);
    try {
      ctx.readFullEntity.mockClear();
      expect(
        (
          await ask(
            ctx.fgSource,
            fixtureEdge.vaultId,
            "analyze_graph",
            {},
            undefined,
            ctx.now,
          )
        ).body.snapshotEntityCount,
      ).toBe(18);
      expect(ctx.readFullEntity).not.toHaveBeenCalled();
      const specs: Array<
        [Tool, Record<string, unknown>, (b: Record<string, any>) => any]
      > = [
        [
          "search_entities",
          { minConnections: 1, draftPolicy: "include", limit: 3 },
          (b) => ({
            items: b.results,
            truncated: b.truncated,
            nextCursor: b.nextCursor,
            total: b.totalMatches,
          }),
        ],
        [
          "audit_vault",
          { categories: ["missingImages"], limit: 1 },
          (b) => b.findings.missingImages,
        ],
        ["analyze_graph", { sections: ["hubs"], limit: 3 }, (b) => b.hubs],
      ];
      for (const [tool, baseArgs, get] of specs) {
        const fgS = await sweepPages(
          (c) =>
            ask(
              ctx.fgSource,
              fixtureEdge.vaultId,
              tool,
              c ? { ...baseArgs, cursor: c } : baseArgs,
              undefined,
              ctx.now,
            ).then((r) => r.body),
          get,
        );
        const inS = await sweepPages(
          (c) =>
            ask(
              ctx.opened.source,
              fixtureEdge.vaultId,
              tool,
              c ? { ...baseArgs, cursor: c } : baseArgs,
              ctx.envelope,
              ctx.now,
            ).then((r) => r.body),
          get,
        );
        const bgS = await sweepPages(
          (c) => runBg(tool, c ? { ...baseArgs, cursor: c } : baseArgs),
          get,
        );
        expect(inS).toEqual(fgS);
        expect(bgS).toEqual(fgS);
        expect(new Set(fgS.ids).size).toBe(fgS.total);
      }
    } finally {
      ctx.release();
    }
  });

  it("isolates hidden endpoints in player-safe projections and marks hiddenFromPlayers across MCP paths", async () => {
    const full = fixtureEdge.entities.map(toLocal);
    const visById = new Map(full.map((e) => [e.id, e.visibility]));
    const playerOpts = {
      visibility: { sharedMode: true, defaultVisibility: "visible" as const },
      includeHiddenConnections: false,
      includeContainment: true,
      ignoreDanglingTargets: true,
    };
    const safeAudit = auditVault(full, playerOpts);
    expect(safeAudit.entities.map((e) => e.id)).not.toContain("gm-hidden-node");
    expect(safeAudit.entities.map((e) => e.id)).not.toContain(
      "label-hidden-node",
    );
    expect(analyzeVaultGraph(full, playerOpts).snapshotEntityCount).toBe(16);
    const ctxVis = await setupFourWay(fixtureEdge, "visible");
    try {
      const summaries = (await ctxVis.fgSource.listNotes!()).map((s) => ({
        ...s,
        visibility: visById.get(s.id),
      }));
      const filtered = await filterSearchSummariesWithGraph(
        summaries,
        {
          minConnections: 0,
          includeConnectionCount: true,
          includeContainment: true,
        },
        {
          isCurrent: () => true,
          readNote: (id) => ctxVis.fgSource.readNote(id),
        },
        {
          visibility: { sharedMode: true, defaultVisibility: "visible" },
          includeHiddenConnections: false,
        },
      );
      expect(filtered?.matched.map((m) => m.id)).not.toContain(
        "gm-hidden-node",
      );
      expect(filtered?.matched.map((m) => m.id)).not.toContain(
        "label-hidden-node",
      );
      expect(filtered?.connectionIndex?.counts["cluster-a-hub"]).toEqual(
        safeAudit.connectionIndex.counts["cluster-a-hub"],
      );
      expect(
        (
          await ctxVis.verify("audit_vault", {
            categories: ["missingImages", "zeroConnections"],
            limit: 20,
          })
        ).body.counts.totalEntities,
      ).toBe(18);
    } finally {
      ctxVis.release();
    }
    await resetDbs();
    const ctxHid = await setupFourWay(fixtureEdge, "hidden");
    try {
      for (const item of (
        await ctxHid.verify("search_entities", { minConnections: 1, limit: 5 })
      ).body.results)
        expect(item.hiddenFromPlayers).toBe(true);
      for (const item of (
        await ctxHid.verify("audit_vault", {
          categories: ["missingImages"],
          limit: 5,
        })
      ).body.findings.missingImages.items)
        expect(item.hiddenFromPlayers).toBe(true);
    } finally {
      ctxHid.release();
    }
  });
});
