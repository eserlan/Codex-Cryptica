import { afterEach, describe, expect, it } from "vitest";
// fallow-ignore-next-line boundary-violation
import * as engine from "chat-bridge-engine";
import { apiHandler } from "./mcp.js";
import {
  claimSession,
  openSession,
  parseCredential,
  Relay,
  revokeSession,
} from "./relay.js";

const {
  answerVaultAvailabilityProbe,
  ChatBridgeConnection,
  createActiveOnlyVaultAccessProvider,
  toSharedNote,
} = engine;

function createSwitchingHarness(multiVaultEnabled = true) {
  const relays = new Map();
  const env = {
    MULTI_VAULT_ENABLED: multiVaultEnabled ? "true" : "false",
    ORIGIN: "https://relay.test",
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

  function startSessionWithMockDevice({
    uiOpenVaultId = "demo",
    authorisedVaultIds = ["demo", "publishing"],
    displayNames = {
      demo: "Demo Campaign",
      publishing: "Publishing World",
      "unshared-secret": "Secret GM Vault",
    },
    useActiveOnlyStub = false,
    useLegacyBridgeWithoutProbe = false,
    canWrite = true,
    clientId = "client-1",
    initialGrant = null,
    grants = null,
  } = {}) {
    let currentOpenVault = uiOpenVaultId;
    const authorisedSet = new Set(authorisedVaultIds);
    const stateMessages = [];
    let activeSocket = null;
    let closeCount = 0;

    const provider = useActiveOnlyStub
      ? createActiveOnlyVaultAccessProvider(
          { activeVaultId: () => currentOpenVault },
          (id) => displayNames[id] ?? null,
        )
      : {
          async getAvailability(vaultId) {
            return {
              vaultId,
              displayName: displayNames[vaultId] ?? null,
              availability: "ready",
            };
          },
          async openScopedSource() {
            return null;
          },
        };

    const source = {
      activeVaultId: () => currentOpenVault,
      findNotes: async () => [],
      readNote: async (id) =>
        toSharedNote(
          {
            id,
            title: "Tavern",
            type: "location",
            labels: [],
            visibility: "visible",
            content: "Prose",
            lore: "",
          },
          { id, title: "Tavern", type: "location" },
          false,
        ),
      connectionsOf: () => [],
    };

    const bridge = new ChatBridgeConnection({
      relayUrl: "https://relay.test",
      source,
      fetch: async (url, init) => {
        if (url.endsWith("/pair")) return Response.json(await openSession(env));
        const key = new URLSearchParams(init.body).get("key");
        await revokeSession(env, key);
        return new Response(null, { status: 204 });
      },
      createSocket: (_url, [, browserKey]) => {
        const cred = parseCredential(browserKey);
        const serverSocket = {
          readyState: 1,
          send: (data) => {
            const parsed = JSON.parse(data);
            if (parsed.type === "state") {
              stateMessages.push(parsed);
            }
            if (
              !useLegacyBridgeWithoutProbe &&
              parsed.type === "read" &&
              parsed.name === "vault_availability"
            ) {
              queueMicrotask(async () => {
                const replyText = await answerVaultAvailabilityProbe(
                  parsed.value,
                  authorisedSet,
                  provider,
                );
                relays
                  .get(cred.session)
                  ?.relay.webSocketMessage(
                    serverSocket,
                    JSON.stringify({ id: parsed.id, text: replyText }),
                  );
              });
              return;
            }
            queueMicrotask(() => clientSocket.onmessage?.({ data }));
          },
          close: () => {
            closeCount++;
            serverSocket.readyState = 3;
            queueMicrotask(() => clientSocket.onclose?.());
          },
        };
        const clientSocket = {
          onmessage: null,
          onclose: null,
          send: (data) => {
            if (data === "ping") {
              queueMicrotask(() => clientSocket.onmessage?.({ data: "pong" }));
              return;
            }
            relays
              .get(cred.session)
              ?.relay.webSocketMessage(serverSocket, data);
          },
          close: () => {
            serverSocket.readyState = 3;
            relays.get(cred.session)?.relay.webSocketClose(serverSocket);
          },
        };
        activeSocket = clientSocket;
        queueMicrotask(async () => {
          const entry = relays.get(cred.session);
          const live = await entry?.relay.live();
          if (live) entry.relay.adopt(serverSocket, live);
        });
        return clientSocket;
      },
    });

    return {
      bridge,
      stateMessages,
      getOpenUiVault: () => currentOpenVault,
      setOpenUiVault: (next) => {
        currentOpenVault = next;
      },
      setAuthorisedVaultIds: (nextIds) => {
        authorisedSet.clear();
        for (const id of nextIds) authorisedSet.add(id);
      },
      dropSocket: () => {
        activeSocket?.close();
      },
      getCloseCount: () => closeCount,
      pair: async () => {
        await bridge.start(async () => ({ secret: "secret" }));
        await new Promise((r) => setTimeout(r, 0));
        const session = await claimSession(
          env,
          bridge.state.pairingCode,
          { id: clientId, name: "ChatGPT", canWrite },
          initialGrant,
        );
        await new Promise((r) => setTimeout(r, 0));
        const relayEntry = relays.get(session);
        if (grants) {
          const syncRes = await relayEntry.relay.grants.sync(
            { version: 2, grants },
            await relayEntry.relay.live(),
            {
              onBroadcast: () => {},
            },
          );
          expect(syncRes.status).toBe(200);
          await relayEntry.relay.reconcileSelection();
          relayEntry.relay.broadcastState(await relayEntry.relay.live());
        }
        return {
          session,
          relayEntry,
          ctx: {
            auth: {
              scope: canWrite ? ["vault:read", "vault:write"] : ["vault:read"],
            },
            props: { session, client: clientId, canWrite },
          },
        };
      },
    };
  }

  const rpc = async (method, params, ctx) => {
    const request = new Request("https://relay.test/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return (await apiHandler.fetch(request, env, ctx)).json();
  };

  const callTool = async (name, args, ctx) => {
    const reply = await rpc("tools/call", { name, arguments: args }, ctx);
    if (reply.error) return { rpcError: reply.error };
    const text = reply.result.content[0].text;
    let body = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Plain error text
    }
    return { isError: Boolean(reply.result.isError), body };
  };

  return {
    env,
    relays,
    cleanup,
    startSessionWithMockDevice,
    rpc,
    callTool,
  };
}

describe("MCP multi-vault discovery & session switching contract (#6702)", () => {
  const harnesses = [];
  afterEach(async () => {
    while (harnesses.length > 0) {
      await harnesses.pop().cleanup();
    }
  });

  it("hides discovery/switching tools and rejects direct calls with -32602 when MULTI_VAULT_ENABLED is false", async () => {
    const h = createSwitchingHarness(false);
    harnesses.push(h);

    const dev = h.startSessionWithMockDevice();
    const { ctx } = await dev.pair();

    const listRes = await h.rpc("tools/list", {}, ctx);
    const names = listRes.result.tools.map((t) => t.name);
    expect(names).not.toContain("list_vaults");
    expect(names).not.toContain("get_active_vault");
    expect(names).not.toContain("switch_vault");

    for (const [tool, args] of [
      ["list_vaults", {}],
      ["get_active_vault", {}],
      ["switch_vault", { vaultId: "demo" }],
    ]) {
      const res = await h.callTool(tool, args, ctx);
      expect(res.rpcError).toEqual({ code: -32602, message: "Unknown tool" });
    }
    dev.bridge.disconnect();
  });

  it("exposes tools for both read and read_write connections and switches demo -> publishing -> demo without dropping WS or mutating UI", async () => {
    const h = createSwitchingHarness(true);
    harnesses.push(h);

    const dev = h.startSessionWithMockDevice({
      uiOpenVaultId: "demo",
      canWrite: false,
      grants: [
        {
          grantId: "g-demo",
          vaultId: "demo",
          scope: "read",
          expiresAt: Date.now() + 60_000,
        },
        {
          grantId: "g-pub",
          vaultId: "publishing",
          scope: "read",
          expiresAt: Date.now() + 60_000,
        },
        {
          grantId: "g-expired",
          vaultId: "expired-vault",
          scope: "read",
          expiresAt: Date.now() - 10,
        },
      ],
    });
    const { ctx, relayEntry } = await dev.pair();

    // Read-only connection still gets list_vaults, get_active_vault, switch_vault
    const listTools = await h.rpc("tools/list", {}, ctx);
    const toolMap = new Map(
      listTools.result.tools.map((t) => [t.name, t.annotations]),
    );
    expect(toolMap.get("list_vaults")?.readOnlyHint).toBe(true);
    expect(toolMap.get("get_active_vault")?.readOnlyHint).toBe(true);
    expect(toolMap.get("switch_vault")?.readOnlyHint).toBe(false);

    // Starts at no_selection (multi-vault with no initialGrant)
    const initialActive = await h.callTool("get_active_vault", {}, ctx);
    expect(initialActive).toEqual({
      isError: false,
      body: {
        selected: false,
        vaultId: null,
        displayName: null,
        scope: null,
        state: "no_selection",
        reason: "No vault selected; call list_vaults then switch_vault.",
      },
    });

    // list_vaults returns only active non-expired grants and device display names (not stored in DO)
    const listed = await h.callTool("list_vaults", {}, ctx);
    expect(listed.isError).toBe(false);
    expect(listed.body).toEqual({
      vaults: [
        {
          vaultId: "demo",
          displayName: "Demo Campaign",
          scope: "read",
          availability: "ready",
          active: false,
          expiresAt: expect.any(Number),
        },
        {
          vaultId: "publishing",
          displayName: "Publishing World",
          scope: "read",
          availability: "ready",
          active: false,
          expiresAt: expect.any(Number),
        },
      ],
      activeVaultId: null,
      selectionState: "no_selection",
    });
    // Display names never stored in DO storage
    expect(JSON.stringify([...relayEntry.stored.entries()])).not.toContain(
      "Demo Campaign",
    );
    expect(JSON.stringify([...relayEntry.stored.entries()])).not.toContain(
      "Publishing World",
    );

    const closesBefore = dev.getCloseCount();

    // demo -> publishing -> demo
    const swDemo = await h.callTool("switch_vault", { vaultId: "demo" }, ctx);
    expect(swDemo).toEqual({
      isError: false,
      body: {
        switched: true,
        vaultId: "demo",
        displayName: "Demo Campaign",
        scope: "read",
        availability: "ready",
        selectionVersion: 1,
      },
    });

    const swPub = await h.callTool(
      "switch_vault",
      { vaultId: "publishing" },
      ctx,
    );
    expect(swPub).toEqual({
      isError: false,
      body: {
        switched: true,
        vaultId: "publishing",
        displayName: "Publishing World",
        scope: "read",
        availability: "ready",
        selectionVersion: 2,
      },
    });
    // Visible UI open vault never mutated; WS never dropped
    expect(dev.getOpenUiVault()).toBe("demo");
    expect(dev.getCloseCount()).toBe(closesBefore);

    const activePub = await h.callTool("get_active_vault", {}, ctx);
    expect(activePub).toEqual({
      isError: false,
      body: {
        selected: true,
        vaultId: "publishing",
        displayName: "Publishing World",
        scope: "read",
        state: "ready",
      },
    });

    const swBack = await h.callTool("switch_vault", { vaultId: "demo" }, ctx);
    expect(swBack.body).toMatchObject({
      switched: true,
      vaultId: "demo",
      selectionVersion: 3,
    });
    // Latest state broadcast includes selectedVaultId
    expect(dev.stateMessages.at(-1)?.selectedVaultId).toBe("demo");

    dev.bridge.disconnect();
  });

  it("rejects malformed vaultId with -32602 and returns identical vault_not_authorised for unknown/ungranted/revoked/expired/deleted", async () => {
    const h = createSwitchingHarness(true);
    harnesses.push(h);

    const dev = h.startSessionWithMockDevice({
      grants: [
        {
          grantId: "g-demo",
          vaultId: "demo",
          scope: "read_write",
          expiresAt: Date.now() + 60_000,
        },
        {
          grantId: "g-exp",
          vaultId: "expired-vault",
          scope: "read",
          expiresAt: Date.now() - 5,
        },
      ],
    });
    const { ctx } = await dev.pair();

    for (const bad of [
      {},
      { vaultId: "" },
      { vaultId: " demo" },
      { vaultId: "demo\n" },
      { vaultId: "demo\0" },
      { vaultId: "d".repeat(129) },
      { vaultId: "demo", extra: true },
    ]) {
      const res = await h.callTool("switch_vault", bad, ctx);
      expect(res.rpcError).toEqual({
        code: -32602,
        message: "Invalid arguments",
      });
    }

    const expectedError = {
      isError: true,
      body: {
        status: "unavailable",
        errorCode: "vault_not_authorised",
        message:
          "That vault is not available on this connection. Call list_vaults to see authorised vaults.",
      },
    };
    for (const id of [
      "totally-unknown",
      "unshared-secret",
      "revoked-vault",
      "expired-vault",
      "deleted-vault",
    ]) {
      expect(await h.callTool("switch_vault", { vaultId: id }, ctx)).toEqual(
        expectedError,
      );
    }

    dev.bridge.disconnect();
  });

  it("clears selectedVaultId to no_selection on revocation/expiry without falling back, and blocks data tools until switched", async () => {
    const h = createSwitchingHarness(true);
    harnesses.push(h);

    const dev = h.startSessionWithMockDevice({
      grants: [
        {
          grantId: "g-demo",
          vaultId: "demo",
          scope: "read_write",
          expiresAt: Date.now() + 60_000,
        },
        {
          grantId: "g-pub",
          vaultId: "publishing",
          scope: "read",
          expiresAt: Date.now() + 60_000,
        },
      ],
    });
    const { ctx, relayEntry } = await dev.pair();

    await h.callTool("switch_vault", { vaultId: "publishing" }, ctx);
    expect(relayEntry.stored.get("selection")).toEqual({
      selectedVaultId: "publishing",
      selectionVersion: 1,
    });

    // Revoke publishing while demo stays active
    await relayEntry.relay.grants.sync(
      {
        version: 3,
        grants: [
          {
            grantId: "g-demo",
            vaultId: "demo",
            scope: "read_write",
            expiresAt: Date.now() + 60_000,
          },
        ],
      },
      await relayEntry.relay.live(),
    );
    await relayEntry.relay.reconcileSelection();

    const active = await h.callTool("get_active_vault", {}, ctx);
    expect(active).toEqual({
      isError: false,
      body: {
        selected: false,
        vaultId: null,
        displayName: null,
        scope: null,
        state: "no_selection",
        reason: "No vault selected; call list_vaults then switch_vault.",
      },
    });
    expect(relayEntry.stored.get("selection")).toEqual({
      selectedVaultId: null,
      selectionVersion: 2,
    });

    // Switching back to publishing fails with vault_not_authorised; data tools fail with no_active_vault
    expect(
      await h.callTool("switch_vault", { vaultId: "publishing" }, ctx),
    ).toMatchObject({
      isError: true,
      body: { errorCode: "vault_not_authorised" },
    });
    expect(await h.callTool("get_entity", { id: "tavern" }, ctx)).toMatchObject(
      {
        isError: true,
        body: { errorCode: "no_active_vault" },
      },
    );

    dev.bridge.disconnect();
  });

  it("reports unavailable honestly pre-#6703 or when browser is offline, and preserves selection across reconnect and DO restart", async () => {
    const h = createSwitchingHarness(true);
    harnesses.push(h);

    const dev = h.startSessionWithMockDevice({
      uiOpenVaultId: "demo",
      useActiveOnlyStub: true,
      grants: [
        {
          grantId: "g-demo",
          vaultId: "demo",
          scope: "read_write",
          expiresAt: Date.now() + 60_000,
        },
        {
          grantId: "g-pub",
          vaultId: "publishing",
          scope: "read_write",
          expiresAt: Date.now() + 60_000,
        },
      ],
    });
    const { session, ctx, relayEntry } = await dev.pair();

    // Switching to inactive vault pre-#6703 updates selection but returns availability: "unavailable"
    const swPub = await h.callTool(
      "switch_vault",
      { vaultId: "publishing" },
      ctx,
    );
    expect(swPub).toEqual({
      isError: false,
      body: {
        switched: true,
        vaultId: "publishing",
        displayName: "Publishing World",
        scope: "read_write",
        availability: "unavailable",
        reason: "inactive_vault_access_disabled",
        selectionVersion: 1,
      },
    });

    // Pre-#6703 unmodified bridge that refuses vault_availability also stays honest
    const legacyBridgeDev = h.startSessionWithMockDevice({
      uiOpenVaultId: "demo",
      useLegacyBridgeWithoutProbe: true,
      grants: [
        {
          grantId: "g-demo",
          vaultId: "demo",
          scope: "read_write",
          expiresAt: Date.now() + 60_000,
        },
      ],
    });
    const { ctx: legacyProbeCtx } = await legacyBridgeDev.pair();
    const legacyListed = await h.callTool("list_vaults", {}, legacyProbeCtx);
    expect(legacyListed.body.vaults[0].availability).toBe("unavailable");
    expect(legacyListed.body.vaults[0].reason).toBe(
      "inactive_vault_access_disabled",
    );

    // Drop WebSocket and simulate DO eviction/re-instantiation from storage
    dev.dropSocket();
    relayEntry.sockets.length = 0;
    relayEntry.relay = new Relay(
      {
        storage: {
          get: async (key) => relayEntry.stored.get(key),
          put: async (key, value) => void relayEntry.stored.set(key, value),
          deleteAll: async () => relayEntry.stored.clear(),
          setAlarm: () => {},
          deleteAlarm: () => {},
        },
        getWebSockets: () => relayEntry.sockets,
        acceptWebSocket: (ws) => relayEntry.sockets.push(ws),
      },
      h.env,
    );

    // Reconnected/offline DO still remembers selectedVaultId = "publishing" and reports browser_offline
    const afterReconnect = await h.callTool("get_active_vault", {}, ctx);
    expect(afterReconnect).toEqual({
      isError: false,
      body: {
        selected: true,
        vaultId: "publishing",
        displayName: null,
        scope: "read_write",
        state: "unavailable",
        reason: "browser_offline",
      },
    });
    expect(relayEntry.stored.get("selection")).toEqual({
      selectedVaultId: "publishing",
      selectionVersion: 1,
    });
    expect(session).toBeTruthy();

    dev.bridge.disconnect();
    legacyBridgeDev.bridge.disconnect();
  });

  it("isolates sessions, serializes concurrent switch_vault calls, and preserves legacy single-vault compatibility", async () => {
    const h = createSwitchingHarness(true);
    harnesses.push(h);

    const devA = h.startSessionWithMockDevice({
      clientId: "client-a",
      grants: [
        {
          grantId: "g-demo-a",
          vaultId: "demo",
          scope: "read_write",
          expiresAt: Date.now() + 60_000,
        },
        {
          grantId: "g-pub-a",
          vaultId: "publishing",
          scope: "read_write",
          expiresAt: Date.now() + 60_000,
        },
      ],
    });
    const devB = h.startSessionWithMockDevice({
      clientId: "client-b",
      initialGrant: {
        grantId: "g-demo-b",
        vaultId: "demo",
        scope: "read",
        expiresAt: Date.now() + 60_000,
      },
    });
    // Also a legacy single-grant session without initialGrant (selectionVersion 0)
    const devLegacy = h.startSessionWithMockDevice({
      clientId: "client-legacy",
      grants: [
        {
          grantId: "g-demo-l",
          vaultId: "demo",
          scope: "read",
          expiresAt: Date.now() + 60_000,
        },
      ],
    });

    const [{ ctx: ctxA, relayEntry: entryA }, { ctx: ctxB }, { ctx: ctxL }] =
      await Promise.all([devA.pair(), devB.pair(), devLegacy.pair()]);

    // Concurrent switch_vault calls serialize deterministically
    const [r1, r2] = await Promise.all([
      h.callTool("switch_vault", { vaultId: "demo" }, ctxA),
      h.callTool("switch_vault", { vaultId: "publishing" }, ctxA),
    ]);
    expect([r1.body.selectionVersion, r2.body.selectionVersion].sort()).toEqual(
      [1, 2],
    );
    const winner =
      r1.body.selectionVersion === 2 ? r1.body.vaultId : r2.body.vaultId;
    expect(entryA.stored.get("selection")).toEqual({
      selectedVaultId: winner,
      selectionVersion: 2,
    });

    // Session B remains on demo regardless of Session A switching
    expect(await h.callTool("get_active_vault", {}, ctxB)).toEqual({
      isError: false,
      body: {
        selected: true,
        vaultId: "demo",
        displayName: "Demo Campaign",
        scope: "read",
        state: "ready",
      },
    });

    // Legacy single-grant session with selectionVersion 0 keeps implicit active vault
    expect(await h.callTool("get_active_vault", {}, ctxL)).toEqual({
      isError: false,
      body: {
        selected: true,
        vaultId: "demo",
        displayName: "Demo Campaign",
        scope: "read",
        state: "ready",
      },
    });

    devA.bridge.disconnect();
    devB.bridge.disconnect();
    devLegacy.bridge.disconnect();
  });

  it("does not retarget an in-flight pending request when switch_vault runs mid-flight", async () => {
    const h = createSwitchingHarness(true);
    harnesses.push(h);

    const dev = h.startSessionWithMockDevice({
      initialGrant: {
        grantId: "g-demo",
        vaultId: "demo",
        scope: "read_write",
        expiresAt: Date.now() + 60_000,
      },
      grants: [
        {
          grantId: "g-demo",
          vaultId: "demo",
          scope: "read_write",
          expiresAt: Date.now() + 60_000,
        },
        {
          grantId: "g-pub",
          vaultId: "publishing",
          scope: "read",
          expiresAt: Date.now() + 60_000,
        },
      ],
    });
    const { ctx, relayEntry } = await dev.pair();

    // Hold a read in relay pending map before it finishes
    let resolveDelayedRead;
    const origWebSocketMessage = relayEntry.relay.webSocketMessage.bind(
      relayEntry.relay,
    );
    let interceptedRead = null;
    const ws = relayEntry.sockets[0];
    const origSend = ws.send.bind(ws);
    ws.send = (data) => {
      const parsed = JSON.parse(data);
      if (parsed.type === "read" && parsed.name === "get_entity") {
        interceptedRead = parsed;
        resolveDelayedRead?.();
        return;
      }
      origSend(data);
    };

    const delayedPromise = new Promise((r) => {
      resolveDelayedRead = r;
    });
    const inFlightCall = h.callTool("get_entity", { id: "tavern" }, ctx);
    await delayedPromise;
    expect(interceptedRead.envelope.vaultId).toBe("demo");

    // Switch session to publishing while get_entity is pending
    const sw = await h.callTool("switch_vault", { vaultId: "publishing" }, ctx);
    expect(sw.body.vaultId).toBe("publishing");

    // Verify pending item in DO still holds its immutable demo envelope
    const pendingItem = [...relayEntry.relay.pending.values()].find(
      (item) => item.id === interceptedRead.id,
    );
    expect(pendingItem.envelope.vaultId).toBe("demo");

    // Complete the pending read
    origWebSocketMessage(
      ws,
      JSON.stringify({
        id: interceptedRead.id,
        text: JSON.stringify({ id: "tavern", title: "Tavern" }),
      }),
    );
    const readResult = await inFlightCall;
    expect(readResult.isError).toBe(false);
    expect(readResult.body.vaultId).toBe("demo");

    dev.bridge.disconnect();
  });
});
