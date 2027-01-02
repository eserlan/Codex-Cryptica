import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { isPlayerSafeEntity, normalizeEntityAliasKey } from "schema";

const MAX_ENTITY_ALIASES = 16;
// Test only: exercises the real app bridge engine against the Worker handler & Relay.
// fallow-ignore-next-line boundary-violation
import * as engine from "chat-bridge-engine";
import { apiHandler } from "./mcp.js";
import {
  askSession,
  claimSession,
  openSession,
  parseCredential,
  Relay,
} from "./relay.js";

const {
  answerInBackground,
  applyAliasMutation,
  ChatBridgeConnection,
  connectionsOf,
  planTitleRenameAliases,
  toSharedNote,
} = engine;

const fixture = JSON.parse(
  readFileSync(
    new URL(
      "../../../fixtures/mcp/alias-continuity-vault.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

function createRelayHarness() {
  const relays = new Map();
  const env = {
    SESSIONS: {
      idFromName: (name) => name,
      get: (id) => ({
        fetch: (input, init = {}) => {
          const url = typeof input === "string" ? input : input.url;
          let entry = relays.get(id);
          if (!entry) {
            const stored = new Map();
            const sockets = [];
            const relay = new Relay(
              {
                storage: {
                  get: async (key) => stored.get(key),
                  put: async (key, value) => void stored.set(key, value),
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
            input instanceof Request ? input : new Request(url, init),
          );
        },
      }),
    },
  };

  async function cleanup() {
    for (const { relay } of relays.values()) {
      await relay.end("Revoked");
    }
    relays.clear();
  }

  function createVaultState() {
    const entries = new Map(
      fixture.entities.map((e) => [
        e.id,
        {
          ...e,
          lore: e.gmOnlyLore ?? "",
          aliases: [...e.aliases],
          labels: [...e.labels],
          connections: e.connections.map((c) => ({ ...c })),
        },
      ]),
    );
    const isSecret = (entry) =>
      !isPlayerSafeEntity(entry, fixture.defaultVisibility);

    const source = {
      activeVaultId: () => fixture.vaultId,
      readNote: async (id) => {
        const entry = entries.get(id);
        return entry ? toSharedNote(entry, entry, isSecret(entry)) : null;
      },
      findNotes: async (query, limit) => {
        const lower = normalizeEntityAliasKey(query);
        return [...entries.values()]
          .filter(
            (e) =>
              normalizeEntityAliasKey(e.title).includes(lower) ||
              e.aliases.some((a) =>
                normalizeEntityAliasKey(a).includes(lower),
              ) ||
              e.content.toLowerCase().includes(query.toLowerCase()) ||
              (e.lore || "").toLowerCase().includes(query.toLowerCase()),
          )
          .slice(0, limit)
          .map((e) => e.id);
      },
      connectionsOf: (id) =>
        connectionsOf(
          id,
          (other) => entries.get(other),
          entries.values(),
          isSecret,
        ),
    };

    const writer = {
      isEditing: () => false,
      saveEdit: async (id, _rev, field, body, options = {}) => {
        const entry = entries.get(id);
        if (!entry) return { status: "unknown" };
        if (field === "title") {
          if (options.preserveOldTitleAsAlias) {
            const plan = planTitleRenameAliases(
              entry.aliases,
              entry.title,
              body,
              MAX_ENTITY_ALIASES,
            );
            if (!plan.ok) return { status: "invalid", reason: plan.reason };
            entry.aliases = plan.aliases;
          }
          entry.title = body;
          return { status: "saved", id };
        }
        if (field === "content") {
          entry.content = body;
          return { status: "saved", id };
        }
        if (field === "gmOnlyLore") {
          entry.lore = body;
          return { status: "saved", id };
        }
        return { status: "invalid" };
      },
    };

    const aliasWriter = {
      isEditing: () => false,
      saveAliases: async (id, _rev, add = [], remove = []) => {
        const entry = entries.get(id);
        if (!entry) return { status: "unknown" };
        const result = applyAliasMutation(
          entry.aliases,
          add,
          remove,
          MAX_ENTITY_ALIASES,
        );
        if (!result.ok) return { status: "invalid", reason: result.reason };
        entry.aliases = result.aliases;
        return { status: "saved", id, aliases: [...entry.aliases] };
      },
    };

    const creator = {
      createEntry: async (input) => {
        const id = input.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/(^-|-$)/g, "");
        if (entries.has(id)) return { status: "conflict" };
        entries.set(id, {
          id,
          title: input.title,
          type: input.type ?? "note",
          aliases: [...(input.aliases ?? [])],
          labels: [...(input.labels ?? [])],
          visibility: fixture.defaultVisibility,
          content: input.content ?? "",
          lore: input.gmOnlyLore ?? "",
          connections: [],
        });
        return { status: "saved", id };
      },
    };

    return { entries, source, writer, aliasWriter, creator };
  }

  async function pairSession(vault, { canWrite = true } = {}) {
    const bridge = new ChatBridgeConnection({
      source: vault.source,
      writer: vault.writer,
      aliasWriter: vault.aliasWriter,
      creator: vault.creator,
      relayUrl: "https://relay.test",
      fetch: async (url, init) => {
        const path = new URL(url).pathname;
        if (path === "/open") {
          const opened = await openSession(env);
          return Response.json(opened);
        }
        const body = Object.fromEntries(new URLSearchParams(init?.body));
        const cred = parseCredential(body.key ?? "");
        delete body.key;
        return askSession(env, cred, path, body);
      },
      socket: (url) => {
        const cred = parseCredential(
          new URL(url).searchParams.get("key") ?? "",
        );
        let onClient;
        let onServer;
        const clientSocket = {
          readyState: 1,
          send: (raw) => queueMicrotask(() => onServer?.(raw)),
          close: () => {},
          addEventListener: (type, fn) => {
            if (type === "open") queueMicrotask(() => fn({}));
            if (type === "message") onClient = (data) => fn({ data });
          },
        };
        const serverSocket = {
          readyState: 1,
          send: (raw) => queueMicrotask(() => onClient?.(raw)),
          close: () => {},
          addEventListener: (type, fn) => {
            if (type === "message") onServer = (data) => fn({ data });
          },
        };
        queueMicrotask(async () => {
          const entry = relays.get(cred.session);
          const live = await entry?.relay.live();
          if (live) entry.relay.adopt(serverSocket, live);
        });
        return clientSocket;
      },
    });
    await bridge.start(async () => ({ secret: "secret" }));
    await new Promise((r) => setTimeout(r, 0));
    const opened = bridge.state.pairingCode ? null : await openSession(env);
    const code = bridge.state.pairingCode ?? opened.pairingCode;
    const session = await claimSession(env, code, {
      id: "client-1",
      name: "ChatGPT",
      canWrite,
    });
    await new Promise((r) => setTimeout(r, 0));
    return {
      session,
      bridge,
      ctx: {
        auth: {
          scope: canWrite ? ["vault:read", "vault:write"] : ["vault:read"],
        },
        props: { session, client: "client-1", canWrite },
      },
    };
  }

  async function rpc(method, params, ctx) {
    const req = new Request("https://relay.test/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const res = await apiHandler.fetch(req, env, ctx);
    return res.json();
  }

  async function callTool(name, args, ctx) {
    const json = await rpc("tools/call", { name, arguments: args }, ctx);
    if (json.error) return { rpcError: json.error };
    const text = json.result?.content?.[0]?.text;
    return {
      isError: Boolean(json.result?.isError),
      body: text ? JSON.parse(text) : undefined,
    };
  }

  return { env, cleanup, createVaultState, pairSession, rpc, callTool };
}

describe("alias & rename continuity MCP wire-layer acceptance (#6751)", () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()();
    }
  });

  it("advertises the read-write and read-only tools with expected schemas and enforces RO rejection", async () => {
    const h = createRelayHarness();
    cleanups.push(h.cleanup);
    const vault = h.createVaultState();
    const rw = await h.pairSession(vault, { canWrite: true });
    const ro = await h.pairSession(vault, { canWrite: false });

    const rwTools = (await h.rpc("tools/list", {}, rw.ctx)).result.tools;
    const roTools = (await h.rpc("tools/list", {}, ro.ctx)).result.tools;
    expect(rwTools).toHaveLength(30);
    expect(roTools).toHaveLength(16);

    const aliasTool = rwTools.find((t) => t.name === "update_entity_aliases");
    expect(aliasTool.inputSchema.required).toEqual(["id"]);
    expect(aliasTool.inputSchema.properties.revision).toBeUndefined();
    expect(aliasTool.inputSchema.properties.requestId).toBeUndefined();

    const updateTool = rwTools.find((t) => t.name === "update_entity");
    expect(updateTool.inputSchema.properties.preserveOldTitleAsAlias.type).toBe(
      "boolean",
    );

    const createTool = rwTools.find((t) => t.name === "create_entity");
    expect(createTool.inputSchema.properties.aliases.maxItems).toBe(
      MAX_ENTITY_ALIASES,
    );

    // RO rejects write tools at apiHandler with -32602 "Unknown tool"
    const denied = await h.callTool(
      "update_entity_aliases",
      { id: "marta-kestrel", add: ["Nope"] },
      ro.ctx,
    );
    expect(denied.rpcError).toEqual({ code: -32602, message: "Unknown tool" });

    // Negative schema validations (-32602)
    const badOverlap = await h.callTool(
      "update_entity_aliases",
      { id: "marta-kestrel", add: ["Shadow"], remove: [" shadow "] },
      rw.ctx,
    );
    expect(badOverlap.rpcError?.code).toBe(-32602);

    const badFlagField = await h.callTool(
      "update_entity",
      {
        id: "marta-kestrel",
        revision: "rev-1",
        requestId: "bad-flag",
        field: "content",
        body: "Text",
        preserveOldTitleAsAlias: true,
      },
      rw.ctx,
    );
    expect(badFlagField.rpcError?.code).toBe(-32602);

    const badFlagType = await h.callTool(
      "update_entity",
      {
        id: "marta-kestrel",
        revision: "rev-1",
        requestId: "bad-type",
        field: "title",
        body: "Marta Vance",
        preserveOldTitleAsAlias: "yes",
      },
      rw.ctx,
    );
    expect(badFlagType.rpcError?.code).toBe(-32602);

    rw.bridge.disconnect();
    ro.bridge.disconnect();
  });

  it("supports background answerInBackground stored responses", async () => {
    const h = createRelayHarness();
    cleanups.push(h.cleanup);
    const opened = await openSession(h.env);
    const session = await claimSession(h.env, opened.pairingCode, {
      id: "client-1",
      name: "ChatGPT",
      canWrite: true,
    });
    const ctx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };
    const share = {
      key: opened.browserKey,
      relayUrl: "https://relay.test",
      grant: { vaultId: fixture.vaultId, expiresAt: Date.now() + 60_000 },
    };
    const entries = fixture.entities.map((e) => ({
      ...e,
      lore: e.gmOnlyLore ?? "",
      aliases: [...e.aliases],
      labels: [...e.labels],
      connections: e.connections.map((c) => ({ ...c })),
    }));
    const texts = new Map(
      fixture.entities.map((e) => [
        e.id,
        { content: e.content, lore: e.gmOnlyLore ?? "" },
      ]),
    );
    const changes = [];
    const stop = new AbortController();
    const running = answerInBackground({
      loadShare: async () => share,
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => ({
        entries,
        texts,
        changes: [...changes],
        isSecret: (entry) =>
          !isPlayerSafeEntity(entry, fixture.defaultVisibility),
      }),
      addChange: async (_s, change) => {
        changes.push(change);
        return "added";
      },
      onStored: async () => {},
      onWaitingWrite: async () => {},
      fetch: (url, init = {}) => {
        const cred = parseCredential(share.key);
        const body = Object.fromEntries(new URLSearchParams(init.body));
        delete body.key;
        const ask = askSession(h.env, cred, new URL(url).pathname, body);
        return Promise.race([
          ask,
          new Promise((_, reject) => {
            const onAbort = () =>
              reject(new DOMException("Aborted", "AbortError"));
            if (stop.signal.aborted) return onAbort();
            stop.signal.addEventListener("abort", onAbort, { once: true });
          }),
        ]);
      },
    });

    try {
      const aliasRes = await h.callTool(
        "update_entity_aliases",
        { id: "marta-kestrel", add: ["Tower Keeper"] },
        ctx,
      );
      expect(aliasRes.body.status).toBe("stored");
      expect(aliasRes.body.aliases).toContain("Tower Keeper");
      expect(changes.length).toBeGreaterThanOrEqual(1);
    } finally {
      stop.abort();
      await running.catch(() => {});
    }
  });
});
