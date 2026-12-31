import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GRAPH_ANALYSIS_SECTIONS,
  isPlayerSafeEntity,
  normalizeEntityLabels,
} from "schema";
// Test only: exercises the real app bridge engine against the Worker handler & Relay.
// fallow-ignore-next-line boundary-violation
import * as engine from "chat-bridge-engine";
import { clientMetaFromSearchParams } from "./client-meta.js";
import { apiHandler } from "./mcp.js";
import {
  claimSession,
  openSession,
  parseCredential,
  readThrough,
  Relay,
  revokeSession,
} from "./relay.js";

const { ChatBridgeConnection, toSharedNote } = engine;
const load = (n) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../fixtures/mcp/${n}`, import.meta.url),
      "utf8",
    ),
  );
const fixture123 = load("graph-audit-123-vault.json");
const fixtureEdge = load("graph-audit-edge-cases-vault.json");

function buildNoteSource(fixture, useOther = false) {
  const vaultId = useOther ? fixture.otherVaultId : fixture.vaultId;
  const raw = useOther ? fixture.otherVaultEntities : fixture.entities;
  const entries = new Map(
    raw.map((e) => [
      e.id,
      { ...e, labels: [...e.labels], connections: [...e.connections] },
    ]),
  );
  const isSecret = (e) => !isPlayerSafeEntity(e, fixture.defaultVisibility);
  let reads = 0,
    hold = null;
  const summaries = [...entries.values()].map((e) => ({
    id: e.id,
    title: e.title,
    type: e.type,
    status: e.status ?? "active",
    labels: normalizeEntityLabels(e.labels),
    aliases: e.aliases ?? [],
    hidden: isSecret(e),
    tags: e.tags,
    summary: e.summary,
    content: e.content ?? "",
    lore: e.lore ?? "",
    textLoaded: true,
    image: e.image,
    parent: e.parent,
    connections: e.connections,
  }));
  return {
    getReadCount: () => reads,
    resetReadCount: () => {
      reads = 0;
    },
    holdNextList: (p) => {
      hold = p;
    },
    source: {
      activeVaultId: () => vaultId,
      connectionsOf: () => [],
      findNotes: async () => [],
      readNote: async (id) => {
        if (hold) await hold;
        reads++;
        const e = entries.get(id);
        return e ? toSharedNote(e, e, isSecret(e)) : null;
      },
      listNotes: async () => {
        if (hold) await hold;
        return summaries;
      },
    },
  };
}

function createHarness(multiVault = false) {
  const relays = new Map();
  const env = {
    MULTI_VAULT_ENABLED: multiVault ? "true" : "false",
    ORIGIN: "https://relay.test",
    SESSIONS: {
      idFromName: (n) => n,
      get: (id) => ({
        fetch: (input, init = {}) => {
          let entry = relays.get(id);
          if (!entry) {
            const stored = new Map(),
              sockets = [];
            const relay = new Relay(
              {
                storage: {
                  get: async (k) => stored.get(k),
                  put: async (k, v) => void stored.set(k, v),
                  deleteAll: async () => stored.clear(),
                  setAlarm: () => {},
                  deleteAlarm: () => {},
                },
                getWebSockets: () => sockets,
                acceptWebSocket: (ws) => sockets.push(ws),
              },
              env,
            );
            entry = { relay, stored, sockets };
            relays.set(id, entry);
          }
          return entry.relay.fetch(
            input instanceof Request ? input : new Request(input, init),
          );
        },
      }),
    },
  };
  function startDevice({ source, canWrite = true, grants = null }) {
    let sock = null,
      bKey = "";
    const bridge = new ChatBridgeConnection({
      relayUrl: "https://relay.test",
      source,
      vaultAccess: {
        getAvailability: async (id) => ({
          vaultId: id,
          displayName: id,
          availability: "ready",
        }),
        openScopedSource: async () => null,
      },
      fetch: async (url, init) =>
        url.endsWith("/pair")
          ? Response.json(await openSession(env))
          : (await revokeSession(
              env,
              new URLSearchParams(init.body).get("key"),
            ),
            new Response(null, { status: 204 })),
      createSocket: (_u, [, key]) => {
        bKey = key;
        const cred = parseCredential(key);
        const srv = {
          readyState: 1,
          send: (d) => queueMicrotask(() => cli.onmessage?.({ data: d })),
          close: () => {
            srv.readyState = 3;
            queueMicrotask(() => cli.onclose?.());
          },
        };
        const cli = {
          onmessage: null,
          onclose: null,
          send: (d) =>
            d === "ping"
              ? void queueMicrotask(() => cli.onmessage?.({ data: "pong" }))
              : relays.get(cred.session)?.relay.webSocketMessage(srv, d),
          close: () => {
            srv.readyState = 3;
            relays.get(cred.session)?.relay.webSocketClose(srv);
            queueMicrotask(() => cli.onclose?.());
          },
        };
        sock = cli;
        queueMicrotask(async () => {
          const e = relays.get(cred.session);
          const live = await e?.relay.live();
          const meta = clientMetaFromSearchParams(new URL(_u).searchParams);
          if (live) e.relay.adopt(srv, live, meta);
        });
        return cli;
      },
    });
    return {
      bridge,
      dropSocket: () => sock?.close(),
      getBrowserKey: () => bKey,
      pair: async () => {
        await bridge.start(async () => ({ secret: "secret" }));
        await new Promise((r) => setTimeout(r, 0));
        const session = await claimSession(
          env,
          bridge.state.pairingCode,
          { id: "client-1", name: "ChatGPT", canWrite },
          null,
        );
        await new Promise((r) => setTimeout(r, 0));
        const relayEntry = relays.get(session);
        if (grants) {
          await relayEntry.relay.grants.sync(
            { version: 2, grants },
            await relayEntry.relay.live(),
            { onBroadcast: () => {} },
          );
          await relayEntry.relay.reconcileSelection();
        }
        return {
          session,
          relayEntry,
          ctx: {
            auth: {
              scope: canWrite ? ["vault:read", "vault:write"] : ["vault:read"],
            },
            props: { session, client: "client-1", canWrite },
          },
        };
      },
    };
  }
  const rpc = async (method, params, ctx) =>
    (
      await apiHandler.fetch(
        new Request("https://relay.test/mcp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        }),
        env,
        ctx,
      )
    ).json();
  const callTool = async (name, args, ctx) => {
    const r = await rpc("tools/call", { name, arguments: args }, ctx);
    if (r.error) return { rpcError: r.error };
    const rawText = r.result.content[0].text;
    let body = rawText;
    try {
      body = JSON.parse(rawText);
    } catch {
      /* plain text */
    }
    return { isError: Boolean(r.result.isError), body, rawText };
  };
  return {
    env,
    rpc,
    callTool,
    startDevice,
    cleanup: async () => {
      for (const { relay } of relays.values()) await relay.end("Revoked");
      relays.clear();
    },
  };
}

describe("MCP relay graph-audit acceptance suite (WS04 #6763)", () => {
  const cleanups = [];
  afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()();
  });

  it("validates exposed tools/list JSON schemas, bounds, annotations, and forbidden override fields", async () => {
    const h = createHarness(false);
    cleanups.push(h.cleanup);
    const dev = h.startDevice({
      source: buildNoteSource(fixture123).source,
      canWrite: true,
    });
    const { session } = await dev.pair();
    try {
      const rw = (
        await h.rpc(
          "tools/list",
          {},
          {
            auth: { scope: ["vault:read", "vault:write"] },
            props: { session, client: "client-1", canWrite: true },
          },
        )
      ).result.tools;
      const ro = (
        await h.rpc(
          "tools/list",
          {},
          {
            auth: { scope: ["vault:read"] },
            props: { session, client: "client-1", canWrite: false },
          },
        )
      ).result.tools;
      expect(rw).toHaveLength(22);
      expect(ro).toHaveLength(11);
      const map = new Map(rw.map((t) => [t.name, t]));
      expect(map.get("search_entities").annotations).toEqual({
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      });
      for (const n of ["audit_vault", "analyze_graph"])
        expect(map.get(n).annotations).toEqual({
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        });
      const rules = {
        search_entities: {
          minConnections: { type: "integer", minimum: 0, maximum: 100_000 },
          maxConnections: { type: "integer", minimum: 0, maximum: 100_000 },
          connectionTypes: {
            type: "array",
            minItems: 1,
            maxItems: 20,
            items: { type: "string", minLength: 1, maxLength: 64 },
          },
          connectedTo: { type: "string", minLength: 1, maxLength: 300 },
          connectionDirection: {
            type: "string",
            enum: ["incoming", "outgoing", "both"],
          },
          countMode: { type: "string", enum: ["edges", "neighbors"] },
          draftPolicy: { type: "string", enum: ["exclude", "include", "only"] },
          cursor: { pattern: "^(?:0|[1-9]\\d{0,5}|v2:[A-Za-z0-9_-]+)$" },
        },
        audit_vault: {
          categories: {
            type: "array",
            minItems: 1,
            maxItems: 5,
            uniqueItems: true,
            items: {
              type: "string",
              enum: [
                "missingImages",
                "missingDescriptions",
                "zeroConnections",
                "unlabelled",
                "incomplete",
              ],
            },
          },
          limit: { type: "integer", minimum: 0, maximum: 50 },
        },
        analyze_graph: {
          sections: {
            type: "array",
            minItems: 1,
            maxItems: GRAPH_ANALYSIS_SECTIONS.length,
            uniqueItems: true,
            items: { type: "string", enum: [...GRAPH_ANALYSIS_SECTIONS] },
          },
          underconnectedMaxDegree: {
            type: "integer",
            minimum: 1,
            maximum: 100_000,
          },
          componentSort: { type: "string", enum: ["largest", "smallest"] },
          reachabilityFrom: { type: "string", minLength: 1, maxLength: 300 },
        },
      };
      for (const [name, checks] of Object.entries(rules)) {
        const schema = map.get(name).inputSchema;
        expect(schema.additionalProperties).toBe(false);
        for (const [p, m] of Object.entries(checks))
          expect(schema.properties[p]).toMatchObject(m);
        for (const bad of [
          "vault",
          "vaultId",
          "expectedVaultId",
          "visibility",
          "includeHiddenConnections",
          "ignoreSelfLoops",
        ])
          expect(Object.hasOwn(schema.properties, bad)).toBe(false);
      }
    } finally {
      dev.bridge.disconnect();
    }
  });

  it("executes single-call 123-entity orphan audit, audit_vault, and analyze_graph over the wire with zero leaks", async () => {
    const h = createHarness(false);
    cleanups.push(h.cleanup);
    const v123 = buildNoteSource(fixture123);
    const dev = h.startDevice({ source: v123.source, canWrite: false });
    const { ctx } = await dev.pair();
    try {
      v123.resetReadCount();
      expect(
        (
          await h.callTool(
            "search_entities",
            { maxConnections: 0, includeContainment: true, limit: 50 },
            ctx,
          )
        ).body,
      ).toEqual({ results: [], truncated: false, totalMatches: 0 });
      expect(v123.getReadCount()).toBe(0);
      const audit = await h.callTool("audit_vault", {}, ctx);
      expect(audit.body.counts).toEqual({
        totalEntities: 123,
        missingImages: 10,
        missingDescriptions: 2,
        zeroConnections: 10,
        unlabelled: 5,
        incomplete: 12,
      });
      const graph = await h.callTool("analyze_graph", {}, ctx);
      expect(graph.body).toMatchObject({
        snapshotEntityCount: 123,
        edgeCount: 140,
        orphans: { total: 10 },
        disconnectedComponents: { clusterCount: 1 },
        bridges: { total: 74 },
        articulationPoints: { total: 24 },
      });
      for (const s of [
        "Secret treasury ledger",
        "Charter and influence",
        "images/",
      ]) {
        expect(audit.rawText).not.toContain(s);
        expect(graph.rawText).not.toContain(s);
      }
    } finally {
      dev.bridge.disconnect();
    }
  });

  it("enforces RO/RW, expired, pre/mid-flight revoked grants, and unauthorised vault targeting", async () => {
    const h = createHarness(false);
    cleanups.push(h.cleanup);
    const v123 = buildNoteSource(fixture123);
    const roDev = h.startDevice({ source: v123.source, canWrite: false });
    const { session, ctx: roCtx } = await roDev.pair();
    expect((await h.callTool("audit_vault", {}, roCtx)).isError).toBe(false);
    expect((await h.callTool("analyze_graph", {}, roCtx)).isError).toBe(false);
    expect(
      (
        await h.callTool(
          "create_entity",
          { requestId: "r1", title: "Nope" },
          roCtx,
        )
      ).rpcError.code,
    ).toBe(-32602);
    expect(
      (
        await h.env.SESSIONS.get(session).fetch("https://relay.test/read", {
          method: "POST",
          body: JSON.stringify({
            client: "client-1",
            command: { name: "create_entity", value: "{}" },
          }),
        })
      ).status,
    ).toBe(403);
    for (const [t, base] of [
      ["search_entities", { maxConnections: 0 }],
      ["audit_vault", {}],
      ["analyze_graph", {}],
    ]) {
      for (const k of ["vaultId", "vault"])
        expect(
          (await h.callTool(t, { ...base, [k]: fixture123.vaultId }, roCtx))
            .rpcError.code,
        ).toBe(-32602);
    }
    let releaseList;
    v123.holdNextList(
      new Promise((r) => {
        releaseList = r;
      }),
    );
    const inflight = h.callTool("analyze_graph", {}, roCtx);
    await new Promise((r) => setTimeout(r, 15));
    await revokeSession(h.env, roDev.getBrowserKey());
    releaseList();
    expect((await inflight).rawText).toMatch(/has ended/);
    for (const [t, a] of [
      ["search_entities", { maxConnections: 0 }],
      ["audit_vault", {}],
      ["analyze_graph", {}],
    ])
      expect((await h.callTool(t, a, roCtx)).rawText).toMatch(/has ended/);
    roDev.bridge.disconnect();

    const hMv = createHarness(true);
    cleanups.push(hMv.cleanup);
    const mvDev = hMv.startDevice({
      source: buildNoteSource(fixtureEdge).source,
      grants: [
        {
          grantId: "g-exp",
          vaultId: "expired-vault",
          scope: "read",
          expiresAt: Date.now() - 100,
        },
        {
          grantId: "g-edge",
          vaultId: fixtureEdge.vaultId,
          scope: "read_write",
          expiresAt: Date.now() + 60_000,
        },
      ],
    });
    const { ctx: mvCtx, relayEntry } = await mvDev.pair();
    for (const bad of ["expired-vault", "ungranted-vault"])
      expect(
        (await hMv.callTool("switch_vault", { vaultId: bad }, mvCtx)).body
          .errorCode,
      ).toBe("vault_not_authorised");
    expect(
      (
        await hMv.callTool(
          "create_entity",
          { requestId: "m1", title: "X", vaultId: "other" },
          mvCtx,
        )
      ).body.errorCode,
    ).toBe("vault_mismatch");
    await relayEntry.relay.grants.sync(
      {
        version: 3,
        grants: [
          {
            grantId: "g-exp",
            vaultId: "expired-vault",
            scope: "read",
            expiresAt: Date.now() - 100,
          },
        ],
      },
      await relayEntry.relay.live(),
    );
    await relayEntry.relay.reconcileSelection();
    for (const [t, a] of [
      ["search_entities", { maxConnections: 0 }],
      ["audit_vault", {}],
      ["analyze_graph", {}],
    ])
      expect(["grant_expired", "no_active_vault"]).toContain(
        (await hMv.callTool(t, a, mvCtx)).body.errorCode,
      );
    mvDev.bridge.disconnect();
  });

  it("retries transient readThrough resets (200/503) and recovers queued reads across foreground socket drop", async () => {
    const fetchMock = vi.fn();
    const fakeEnv = {
      SESSIONS: { idFromName: (id) => id, get: () => ({ fetch: fetchMock }) },
    };
    for (const cmd of [
      { name: "search_entities", value: JSON.stringify({ maxConnections: 0 }) },
      { name: "audit_vault", value: "{}" },
      { name: "analyze_graph", value: "{}" },
    ]) {
      fetchMock
        .mockReset()
        .mockRejectedValueOnce(new Error("reset"))
        .mockResolvedValueOnce(new Response("ok"));
      expect(
        (await readThrough(fakeEnv, { session: "s1", client: "client-1" }, cmd))
          .status,
      ).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      fetchMock.mockReset().mockRejectedValue(new Error("down"));
      expect(
        (await readThrough(fakeEnv, { session: "s1", client: "client-1" }, cmd))
          .status,
      ).toBe(503);
    }
    const h = createHarness(false);
    cleanups.push(h.cleanup);
    const dev = h.startDevice({
      source: buildNoteSource(fixtureEdge).source,
      canWrite: false,
    });
    const { ctx } = await dev.pair();
    try {
      dev.dropSocket();
      await expect.poll(() => dev.bridge.state.status).toBe("reconnecting");
      const [s, a, g] = await Promise.all([
        h.callTool(
          "search_entities",
          { maxConnections: 0, includeContainment: true },
          ctx,
        ),
        h.callTool("audit_vault", {}, ctx),
        h.callTool("analyze_graph", {}, ctx),
      ]);
      expect(s.body.results.map((r) => r.id)).toEqual(["orphan-empty"]);
      expect(a.body.counts.totalEntities).toBe(18);
      expect(g.body.snapshotEntityCount).toBe(18);
      expect(g.rawText).not.toContain("GM secret dossier");
      await expect
        .poll(() => dev.bridge.state.status, { timeout: 4000 })
        .toBe("paired");
    } finally {
      dev.bridge.disconnect();
    }
  });

  it("isolates multi-vault switching and rejects cross-vault and cross-tool v2 cursors for all 3 tools", async () => {
    const h = createHarness(true);
    cleanups.push(h.cleanup);
    const vA = buildNoteSource(fixtureEdge, false).source,
      vB = buildNoteSource(fixtureEdge, true).source;
    let active = vA;
    const proxy = {
      activeVaultId: () => active.activeVaultId(),
      readNote: (id) => active.readNote(id),
      findNotes: () => Promise.resolve([]),
      connectionsOf: () => [],
      listNotes: () => active.listNotes(),
    };
    const dev = h.startDevice({
      source: proxy,
      grants: [
        {
          grantId: "g-a",
          vaultId: fixtureEdge.vaultId,
          scope: "read",
          expiresAt: Date.now() + 60_000,
        },
        {
          grantId: "g-b",
          vaultId: fixtureEdge.otherVaultId,
          scope: "read",
          expiresAt: Date.now() + 60_000,
        },
      ],
    });
    const { ctx } = await dev.pair();
    try {
      await h.callTool("switch_vault", { vaultId: fixtureEdge.vaultId }, ctx);
      const cS = (
        await h.callTool(
          "search_entities",
          { minConnections: 1, limit: 1 },
          ctx,
        )
      ).body.nextCursor;
      const cA = (
        await h.callTool(
          "audit_vault",
          { categories: ["missingImages"], limit: 1 },
          ctx,
        )
      ).body.findings.missingImages.nextCursor;
      const cG = (
        await h.callTool("analyze_graph", { sections: ["hubs"], limit: 1 }, ctx)
      ).body.hubs.nextCursor;
      for (const c of [cS, cA, cG]) expect(c).toMatch(/^v2:/);
      for (const [t, args] of [
        ["analyze_graph", { sections: ["hubs"], limit: 1, cursor: cA }],
        ["search_entities", { minConnections: 1, limit: 1, cursor: cA }],
        [
          "audit_vault",
          { categories: ["missingImages"], limit: 1, cursor: cG },
        ],
      ])
        expect((await h.callTool(t, args, ctx)).body.errorCode).toBe(
          "invalid_cursor",
        );
      active = vB;
      expect(
        (
          await h.callTool(
            "switch_vault",
            { vaultId: fixtureEdge.otherVaultId },
            ctx,
          )
        ).body.vaultId,
      ).toBe(fixtureEdge.otherVaultId);
      expect((await h.callTool("audit_vault", {}, ctx)).body).toMatchObject({
        vaultId: fixtureEdge.otherVaultId,
        counts: { totalEntities: 3 },
      });
      for (const [t, args] of [
        ["search_entities", { minConnections: 1, limit: 1, cursor: cS }],
        [
          "audit_vault",
          { categories: ["missingImages"], limit: 1, cursor: cA },
        ],
        ["analyze_graph", { sections: ["hubs"], limit: 1, cursor: cG }],
      ])
        expect((await h.callTool(t, args, ctx)).body).toMatchObject({
          errorCode: "invalid_cursor",
          vaultId: fixtureEdge.otherVaultId,
        });
    } finally {
      dev.bridge.disconnect();
    }
  });

  it("handles both exact #6811 reproduction payloads with zero-orphan and draftPolicy parity", async () => {
    const h = createHarness(false);
    cleanups.push(h.cleanup);
    const dev = h.startDevice({
      source: buildNoteSource(fixture123).source,
      canWrite: false,
    });
    const { ctx } = await dev.pair();
    try {
      const graph = await h.callTool(
        "analyze_graph",
        {
          sections: ["orphans"],
          includeContainment: true,
          draftPolicy: "include",
          limit: 50,
        },
        ctx,
      );
      expect(graph.isError).toBe(false);
      expect(graph.body.orphans).toMatchObject({ total: 0, items: [] });

      const search = await h.callTool(
        "search_entities",
        {
          maxConnections: 0,
          includeContainment: true,
          draftPolicy: "include",
          limit: 50,
          includeConnectionCount: true,
        },
        ctx,
      );
      expect(search.isError).toBe(false);
      expect(search.body).toEqual({
        results: [],
        truncated: false,
        totalMatches: 0,
      });

      const audit = await h.callTool(
        "audit_vault",
        { categories: ["zeroConnections"], limit: 50 },
        ctx,
      );
      expect(audit.isError).toBe(false);
      expect(audit.body.counts.zeroConnections).toBe(10);
    } finally {
      dev.bridge.disconnect();
    }
  });

  it("protects compatible tabs from stale tab displacement and stale SW masking (#6811)", async () => {
    const h = createHarness(false);
    cleanups.push(h.cleanup);
    const dev = h.startDevice({
      source: buildNoteSource(fixtureEdge).source,
      canWrite: false,
    });
    const { relayEntry } = await dev.pair();
    try {
      const liveSession = await relayEntry.relay.live();
      const compatWs = relayEntry.sockets.find((ws) => ws.readyState === 1);
      expect(compatWs).toBeDefined();

      // Stale foreground tab connects while compatible tab is live.
      const staleMessages = [];
      let staleClosed = false;
      const staleWs = {
        readyState: 1,
        send: (data) => staleMessages.push(JSON.parse(data)),
        close: () => {
          staleWs.readyState = 3;
          staleClosed = true;
        },
      };
      relayEntry.relay.adopt(staleWs, liveSession, { protocolVersion: 0 });
      expect(staleClosed).toBe(true);
      expect(staleMessages[0]).toEqual({
        type: "ended",
        reason: "Replaced",
        detail: "newer_client_active",
      });
      expect(compatWs.readyState).toBe(1);
      expect(await relayEntry.relay.live()).not.toBeNull();

      // Stale SW posts refused for a pending read while compatible tab is live.
      const item = {
        id: "req-sw-race",
        client: "client-1",
        command: {
          name: "analyze_graph",
          value: JSON.stringify({ sections: ["orphans"] }),
        },
        ws: compatWs,
        asleep: true,
        sent: false,
        done: vi.fn(),
      };
      relayEntry.relay.pending.set(item.id, item);
      const swTake = await relayEntry.relay.take({
        changes: "false",
        asksAgain: "false",
        protocolVersion: "0",
      });
      expect((await swTake.json()).reads).toEqual([]);

      const swAnswer = await relayEntry.relay.accept(liveSession, {
        id: item.id,
        refused: "true",
        protocolVersion: "0",
      });
      expect(swAnswer.status).toBe(204);
      expect(item.done).not.toHaveBeenCalled();
      expect(item.workerRefused).toBe(true);
      relayEntry.relay.pending.delete(item.id);
    } finally {
      dev.bridge.disconnect();
    }
  });
});
