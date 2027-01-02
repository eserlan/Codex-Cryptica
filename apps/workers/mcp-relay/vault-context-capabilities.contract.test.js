import { describe, expect, it, vi } from "vitest";
import { apiHandler } from "./mcp.js";
import {
  runtimeContextRoute,
  runtimeProbeRoute,
} from "./relay-vault-selection.js";
import { handlePendingReply, release } from "./relay-sockets.js";
import { COMMAND_CAPABILITIES } from "./client-meta.js";
import { DIAGNOSTIC_COMMANDS } from "./vault-context-discovery.js";
import { Waker } from "./wake.js";

function createFakeSocket(meta = null) {
  const sent = [];
  const ws = {
    readyState: 1,
    sent,
    send(data) {
      sent.push(JSON.parse(data));
    },
    close() {
      ws.readyState = 3;
    },
    deserializeAttachment() {
      return meta ? { meta, connSeq: 1 } : null;
    },
  };
  return ws;
}

function createFakeRelay({
  multiVault = false,
  grantVersion = 0,
  grants = [],
  selection = { selectedVaultId: null, selectionVersion: 0 },
  socket = null,
  pushAddress = null,
  workerArrivedAt = 0,
  sessionAlive = true,
} = {}) {
  const storageMap = new Map();
  if (pushAddress) storageMap.set("push", pushAddress);
  const storage = {
    async get(key) {
      return storageMap.get(key);
    },
    async put(key, value) {
      storageMap.set(key, value);
    },
    async delete(key) {
      storageMap.delete(key);
    },
  };
  const env = {
    MULTI_VAULT_ENABLED: multiVault ? "true" : "false",
  };
  const waker = new Waker(storage, env);
  waker.arrivedAt = workerArrivedAt;

  const relay = {
    env,
    waker,
    pending: new Map(),
    activeDirectTransfers: new Map(),
    outbound: { purgeForSocket() {} },
    selection,
    selectionQueue: Promise.resolve(),
    activeVaultId: selection.selectedVaultId,
    grants: {
      version: grantVersion,
      cached: { version: grantVersion, grants },
      async ensureLoaded() {
        return this.cached;
      },
    },
    ctx: {
      storage,
      getWebSockets() {
        return socket ? [socket] : [];
      },
    },
    async live() {
      if (!sessionAlive) return null;
      return {
        id: "session-1",
        client: { id: "client-1", name: "ChatGPT", canWrite: true },
        until: Date.now() + 60_000,
      };
    },
    async renew() {},
    async ensureGrantsLoaded() {
      return this.grants;
    },
    async reconcileSelection() {
      return { selection: this.selection, changed: false };
    },
    socket() {
      return socket?.readyState === 1 ? socket : undefined;
    },
    fail(item, status) {
      this.pending.delete(item.id);
      item.done(status);
    },
    runtimeContextRoute(body) {
      return runtimeContextRoute(this, body);
    },
    runtimeProbeRoute(body) {
      return runtimeProbeRoute(this, body);
    },
    handlePendingReply(item, message) {
      return handlePendingReply(this, item, message);
    },
    release(ws) {
      return release(this, ws);
    },
  };
  return relay;
}

async function rpc(env, method, params, opts = {}) {
  const scope = opts.scope ?? ["vault:read", "vault:write"];
  const canWrite = opts.canWrite ?? scope.includes("vault:write");
  const request = new Request("https://relay.test/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const response = await apiHandler.fetch(request, env, {
    auth: { scope },
    props: { session: "session-1", client: "client-1", canWrite },
  });
  return response.json();
}

function mockDoEnv(handlers, multiVault = false) {
  return {
    MULTI_VAULT_ENABLED: multiVault ? "true" : "false",
    SESSIONS: {
      idFromName: (name) => name,
      get: () => ({
        fetch: async (url, init) => {
          const path = new URL(url).pathname;
          const body = init?.body ? JSON.parse(init.body) : {};
          const handler = handlers[path];
          if (!handler) return new Response(null, { status: 404 });
          return handler(body);
        },
      }),
    },
  };
}

describe("get_vault_context capability discovery contract (#6874)", () => {
  it("exposes get_vault_context to RO and RW in single-vault mode while hiding multi-vault tools", async () => {
    const env = mockDoEnv({}, false);
    const roList = await rpc(env, "tools/list", {}, { scope: ["vault:read"] });
    const rwList = await rpc(
      env,
      "tools/list",
      {},
      { scope: ["vault:read", "vault:write"] },
    );
    const roNames = roList.result.tools.map((t) => t.name);
    const rwNames = rwList.result.tools.map((t) => t.name);
    expect(roNames).toContain("get_vault_context");
    expect(rwNames).toContain("get_vault_context");
    for (const name of ["list_vaults", "get_active_vault", "switch_vault"]) {
      expect(roNames).not.toContain(name);
      expect(rwNames).not.toContain(name);
    }
    const tool = roList.result.tools.find(
      (t) => t.name === "get_vault_context",
    );
    expect(tool.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    });
    expect(tool.inputSchema).toEqual({
      type: "object",
      properties: {},
      additionalProperties: false,
    });
  });

  it("rejects invalid arguments with -32602", async () => {
    const env = mockDoEnv({}, false);
    for (const args of [{ vaultId: "v1" }, { extra: true }, "bad", []]) {
      const res = await rpc(env, "tools/call", {
        name: "get_vault_context",
        arguments: args,
      });
      expect(res.error?.code).toBe(-32602);
    }
  });

  it("reports single-vault paused state without leaking another vault ID or title", async () => {
    const env = mockDoEnv(
      {
        "/runtime-context": () =>
          Response.json({
            multiVaultEnabled: false,
            grantVersion: 0,
            activeGrants: [],
            effectiveVaultId: null,
            selection: { selectedVaultId: null, selectionVersion: 0 },
            hasSocket: true,
            socketCount: 1,
            clientMeta: {
              protocolVersion: 2,
              clientVersion: "0.41.0",
              capabilities: [
                "audit_vault",
                "analyze_graph",
                "search_graph",
                "get_subgraph",
                "tab_live_media",
              ],
            },
            workerMeta: null,
            backgroundWorker: { pushSubscribed: true, seenRecently: false },
          }),
        "/runtime-probe": () =>
          Response.json({
            online: true,
            direct: { ok: true, paused: true, reason: "open_vault_required" },
            outbound: { ok: true, paused: true, reason: "open_vault_required" },
          }),
      },
      false,
    );
    const res = await rpc(env, "tools/call", {
      name: "get_vault_context",
      arguments: {},
    });
    const text = res.result.content[0].text;
    const payload = JSON.parse(text);
    expect(payload.mode).toBe("single_vault");
    expect(payload.clientRuntime.paused).toBe(true);
    expect(payload.clientRuntime.reason).toBe("open_vault_required");
    expect(payload.capabilities.vaultSwitching.status).toBe("disabled");
    expect(payload.capabilities.reads.status).toBe("paused");
    expect(payload.activeVault).toBeNull();
  });

  it("reports outdated client capabilities and offline background-only state", async () => {
    const env = mockDoEnv(
      {
        "/runtime-context": () =>
          Response.json({
            multiVaultEnabled: false,
            grantVersion: 0,
            activeGrants: [],
            effectiveVaultId: null,
            selection: { selectedVaultId: null, selectionVersion: 0 },
            hasSocket: false,
            socketCount: 0,
            clientMeta: {
              protocolVersion: 0,
              clientVersion: "0.30.0",
              capabilities: [],
            },
            workerMeta: null,
            backgroundWorker: { pushSubscribed: true, seenRecently: true },
          }),
      },
      false,
    );
    const res = await rpc(env, "tools/call", {
      name: "get_vault_context",
      arguments: {},
    });
    const payload = JSON.parse(res.result.content[0].text);
    expect(payload.clientRuntime.compatibility).toBe("outdated");
    expect(payload.clientRuntime.missingCapabilities).toContain("audit_vault");
    expect(payload.clientRuntime.missingCapabilities).toContain("get_subgraph");
    expect(payload.capabilities.reads.status).toBe("background_only");
    expect(payload.capabilities.writes.status).toBe("background_only");
    expect(payload.capabilities.foregroundWrites.status).toBe("tab_offline");
    expect(payload.capabilities.diagnostics.status).toBe("outdated");
  });

  it("requires get_subgraph in diagnostics readiness and keeps parity with COMMAND_CAPABILITIES", async () => {
    expect(DIAGNOSTIC_COMMANDS).toContain("get_subgraph");
    for (const command of DIAGNOSTIC_COMMANDS) {
      expect(COMMAND_CAPABILITIES[command]?.length).toBeGreaterThan(0);
    }

    const env = mockDoEnv(
      {
        "/vault-context": () =>
          Response.json({
            activeGrants: [],
            effectiveVaultId: null,
            selection: { selectedVaultId: null, selectionVersion: 0 },
            grantVersion: 0,
            hasSocket: true,
          }),
        "/runtime-context": () =>
          Response.json({
            multiVaultEnabled: false,
            grantVersion: 0,
            activeGrants: [],
            effectiveVaultId: null,
            selection: { selectedVaultId: null, selectionVersion: 0 },
            hasSocket: true,
            socketCount: 1,
            clientMeta: {
              protocolVersion: 2,
              clientVersion: "0.41.0",
              capabilities: [
                "audit_vault",
                "analyze_graph",
                "search_graph",
                "tab_live_media",
              ],
            },
            workerMeta: null,
            backgroundWorker: { pushSubscribed: true, seenRecently: true },
          }),
      },
      false,
    );
    const res = await rpc(env, "tools/call", {
      name: "get_vault_context",
      arguments: {},
    });
    const payload = JSON.parse(res.result.content[0].text);
    expect(payload.clientRuntime.compatibility).toBe("outdated");
    expect(payload.clientRuntime.missingCapabilities).toEqual(["get_subgraph"]);
    expect(payload.capabilities.diagnostics.status).toBe("outdated");
    expect(payload.capabilities.diagnostics.reason).toBe("app_outdated");
    expect(payload.capabilities.diagnostics.requires).toContain(
      "client_capabilities:audit_vault,analyze_graph,search_graph,get_subgraph",
    );
  });

  it("reports hybrid unregistered grants honestly in multi-vault mode", async () => {
    const env = mockDoEnv(
      {
        "/vault-context": () =>
          Response.json({
            activeGrants: [],
            effectiveVaultId: null,
            selection: { selectedVaultId: null, selectionVersion: 0 },
            grantVersion: 0,
            hasSocket: false,
          }),
        "/runtime-context": () =>
          Response.json({
            multiVaultEnabled: true,
            grantVersion: 0,
            activeGrants: [],
            effectiveVaultId: null,
            selection: { selectedVaultId: null, selectionVersion: 0 },
            hasSocket: false,
            socketCount: 0,
            clientMeta: null,
            workerMeta: null,
            backgroundWorker: { pushSubscribed: false, seenRecently: false },
          }),
      },
      true,
    );
    const listRes = JSON.parse(
      (await rpc(env, "tools/call", { name: "list_vaults", arguments: {} }))
        .result.content[0].text,
    );
    expect(listRes.selectionState).toBe("legacy_single_vault");
    expect(listRes.reason).toBe("legacy_single_vault_unregistered");

    const activeRes = JSON.parse(
      (
        await rpc(env, "tools/call", {
          name: "get_active_vault",
          arguments: {},
        })
      ).result.content[0].text,
    );
    expect(activeRes.state).toBe("legacy_single_vault");
    expect(activeRes.reason).toBe("legacy_single_vault_unregistered");

    const ctxRes = JSON.parse(
      (
        await rpc(env, "tools/call", {
          name: "get_vault_context",
          arguments: {},
        })
      ).result.content[0].text,
    );
    expect(ctxRes.grantsRegistered).toBe(false);
    expect(ctxRes.selectionState).toBe("legacy_single_vault");
    expect(ctxRes.reason).toBe("legacy_single_vault_unregistered");
    expect(ctxRes.capabilities.vaultSwitching.available).toBe(false);
  });

  it("enforces read-only grant scope, vault_id_argument when >1 grant, and consent-first wrongVaultActive omission", async () => {
    const expiresAt = Date.now() + 3600_000;
    const env = mockDoEnv(
      {
        "/runtime-context": () =>
          Response.json({
            multiVaultEnabled: true,
            grantVersion: 2,
            activeGrants: [
              { vaultId: "vault-a", scope: "read_write", expiresAt },
              { vaultId: "vault-b", scope: "read", expiresAt },
            ],
            effectiveVaultId: "vault-b",
            selection: { selectedVaultId: "vault-b", selectionVersion: 3 },
            hasSocket: true,
            socketCount: 1,
            clientMeta: {
              protocolVersion: 2,
              clientVersion: "0.41.0",
              capabilities: [
                "audit_vault",
                "analyze_graph",
                "search_graph",
                "get_subgraph",
                "tab_live_media",
              ],
            },
            workerMeta: null,
            backgroundWorker: { pushSubscribed: true, seenRecently: false },
          }),
        "/vault-availability": () =>
          Response.json({
            online: true,
            statuses: [
              {
                vaultId: "vault-b",
                displayName: "Publishing",
                availability: "ready",
              },
            ],
          }),
        "/runtime-probe": () =>
          Response.json({
            online: true,
            direct: {
              ok: true,
              tabLive: true,
              tabVisible: true,
              directTransferConsented: false,
            },
            outbound: {
              ok: true,
              tabLive: true,
              tabVisible: true,
              outboundImageConsented: false,
            },
          }),
      },
      true,
    );
    const res = await rpc(env, "tools/call", {
      name: "get_vault_context",
      arguments: {},
    });
    const payload = JSON.parse(res.result.content[0].text);
    expect(payload.mode).toBe("multi_vault");
    expect(payload.authorisedVaultCount).toBe(2);
    expect(payload.oauth.effectiveScope).toBe("read");
    expect(payload.capabilities.writes.available).toBe(false);
    expect(payload.capabilities.writes.requires).toContain("vault_id_argument");
    expect(payload.capabilities.outboundImages.status).toBe("consent_required");
    expect(payload.capabilities.vaultSwitching.available).toBe(true);
    expect(payload.clientRuntime.wrongVaultActive).toBe(false);
  });

  it("never exposes push URL from runtimeContextRoute and cleans up pending probes on socket close", async () => {
    const pushUrl = "https://fcm.googleapis.com/fcm/send/secret-token-123";
    const ws = createFakeSocket({
      protocolVersion: 2,
      clientVersion: "0.41.0",
      capabilities: [
        "audit_vault",
        "analyze_graph",
        "search_graph",
        "get_subgraph",
        "tab_live_media",
      ],
    });
    const relay = createFakeRelay({
      multiVault: true,
      grantVersion: 1,
      grants: [
        {
          vaultId: "vault-a",
          scope: "read_write",
          expiresAt: Date.now() + 60_000,
        },
      ],
      selection: { selectedVaultId: "vault-a", selectionVersion: 1 },
      socket: ws,
      pushAddress: pushUrl,
    });

    const ctxText = await (
      await relay.runtimeContextRoute({ client: "client-1" })
    ).text();
    expect(ctxText).not.toContain("secret-token-123");
    expect(ctxText).not.toContain("fcm.googleapis.com");
    expect(JSON.parse(ctxText).backgroundWorker.pushSubscribed).toBe(true);

    const probePromise = relay.runtimeProbeRoute({
      client: "client-1",
      vaultId: "vault-a",
    });
    await vi.waitFor(() => expect(relay.pending.size).toBe(2));
    // Verify consent-first envelope sent with contractVersion: 2
    expect(ws.sent[0].envelope).toMatchObject({
      contractVersion: 2,
      vaultId: "vault-a",
      expectedVaultId: "vault-a",
      scope: "read",
    });

    relay.release(ws);
    const probeJson = await (await probePromise).json();
    expect(relay.pending.size).toBe(0);
    expect(probeJson.direct).toMatchObject({
      ok: false,
      reason: "probe_socket_closed",
    });
    expect(probeJson.outbound).toMatchObject({
      ok: false,
      reason: "probe_socket_closed",
    });
  });

  it("omits wrongVaultActive in runtimeProbeRoute when consent is false", async () => {
    const ws = createFakeSocket();
    const relay = createFakeRelay({ socket: ws });
    const probePromise = relay.runtimeProbeRoute({ client: "client-1" });
    await vi.waitFor(() => expect(ws.sent.length).toBe(2));
    for (const msg of ws.sent) {
      const item = relay.pending.get(msg.id);
      if (msg.value === "direct_image") {
        relay.handlePendingReply(item, {
          id: msg.id,
          text: JSON.stringify({
            tabLive: true,
            tabVisible: false,
            directTransferConsented: false,
            wrongVaultActive: true,
          }),
        });
      } else {
        relay.handlePendingReply(item, {
          id: msg.id,
          text: JSON.stringify({
            tabLive: true,
            tabVisible: false,
            outboundImageConsented: false,
            wrongVaultActive: true,
          }),
        });
      }
    }
    const probeJson = await (await probePromise).json();
    expect(probeJson.direct).not.toHaveProperty("wrongVaultActive");
    expect(probeJson.outbound).not.toHaveProperty("wrongVaultActive");
  });
});
