import { afterEach, describe, expect, it } from "vitest";
import { computeScopedImageRevision } from "schema";
// fallow-ignore-next-line boundary-violation
import * as engine from "chat-bridge-engine";
import { apiHandler } from "./mcp.js";
import {
  askSession,
  claimSession,
  openSession,
  parseCredential,
  Relay,
  revokeSession,
} from "./relay.js";

const { ChatBridgeConnection, InMemoryTransferSessionStore, toSharedNote } =
  engine;

function createMultiVaultHarness(multiVaultEnabled = true) {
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

  function makeIdenticalVault(vaultId) {
    const entries = new Map([
      [
        "tavern",
        {
          id: "tavern",
          title: "The Rusty Anchor",
          type: "location",
          labels: ["port"],
          visibility: "visible",
          content: "Identical prose.",
          lore: "Identical secret.",
          image: "assets/tavern.webp",
          connections: [],
        },
      ],
      [
        "dock",
        {
          id: "dock",
          title: "North Dock",
          type: "location",
          labels: ["harbor"],
          visibility: "visible",
          content: "Busy rusty pier.",
          lore: "",
          connections: [],
        },
      ],
    ]);
    let currentVault = vaultId;
    const source = {
      activeVaultId: () => currentVault,
      setActiveVaultId: (next) => {
        currentVault = next;
      },
      readNote: async (id) => {
        const entry = entries.get(id);
        return entry ? toSharedNote(entry, entry, false) : null;
      },
      findNotes: async (query, limit) => {
        const lower = query.toLowerCase();
        return [...entries.values()]
          .filter(
            (e) =>
              e.title.toLowerCase().includes(lower) ||
              e.content.toLowerCase().includes(lower),
          )
          .slice(0, limit)
          .map((e) => e.id);
      },
      connectionsOf: () => [],
      listLabels: async () => [
        { label: "port", count: 1, hiddenCount: 0 },
        { label: "harbor", count: 1, hiddenCount: 0 },
      ],
      listNotes: async () =>
        [...entries.values()].map((e) => ({
          id: e.id,
          title: e.title,
          type: e.type,
          labels: [...e.labels],
          hidden: false,
        })),
      readEntityImages: async (id) => {
        const entry = entries.get(id);
        if (!entry) return null;
        return {
          id: entry.id,
          hidden: false,
          image: entry.image,
        };
      },
    };
    const commitNote = async (before, edit, current) => {
      if (!current()) return "unavailable";
      const live = entries.get(before.id);
      if (!live || live.content !== before.content) return "conflict";
      if (edit.field === "content") live.content = edit.body;
      else if (edit.field === "gmOnlyLore") live.lore = edit.body;
      else live.title = edit.body;
      return "saved";
    };
    const commitLabels = async (before, edit, current) => {
      if (!current()) return { status: "unavailable" };
      const live = entries.get(before.id);
      live.labels = [...live.labels, ...(edit.add ?? [])];
      return { status: "saved", id: live.id, labels: live.labels };
    };
    const createRecord = async (cmd, current) => {
      if (!current()) return { status: "unavailable" };
      if (cmd.name !== "create_entity") return { status: "invalid" };
      const id = cmd.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      if (entries.has(id)) return { status: "conflict" };
      entries.set(id, {
        id,
        title: cmd.title,
        type: cmd.type ?? "note",
        labels: [...(cmd.labels ?? [])],
        visibility: "visible",
        content: cmd.content ?? "",
        lore: cmd.gmOnlyLore ?? "",
        connections: [],
      });
      return { status: "saved", id };
    };
    const commitEntityImage = {
      prepareEntity: async (entityId, current) => {
        if (!current()) {
          return {
            ok: false,
            outcome: "unavailable",
            message: "Inactive share.",
          };
        }
        const entry = entries.get(entityId);
        if (!entry) {
          return { ok: false, outcome: "invalid", message: "Missing entity." };
        }
        return {
          ok: true,
          snapshot: {
            id: entry.id,
            title: entry.title,
            hidden: false,
            image: entry.image,
          },
        };
      },
      commitAdd: async () => {
        throw new Error("unused");
      },
      commitDetach: async (snapshot, command, current) => {
        if (!current()) {
          return {
            outcome: "unavailable",
            message: "Inactive share.",
          };
        }
        const entry = entries.get(snapshot.id);
        delete entry.image;
        return {
          outcome: "saved",
          entityId: snapshot.id,
          detachedImageId: command.imageId,
          clearedPrimary: true,
          imageRevision: await computeScopedImageRevision(currentVault, entry),
          remainingCount: 0,
        };
      },
    };
    return {
      entries,
      source,
      commitNote,
      commitLabels,
      createRecord,
      commitEntityImage,
    };
  }

  function startBridge(vault, { vaultId, grantId, canWrite = true }) {
    const transfers = new InMemoryTransferSessionStore();
    const bridge = new ChatBridgeConnection({
      relayUrl: "https://relay.test",
      source: vault.source,
      transfers,
      commitNote: vault.commitNote,
      commitLabels: vault.commitLabels,
      createRecord: vault.createRecord,
      commitEntityImage: vault.commitEntityImage,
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
          send: (data) =>
            queueMicrotask(() => clientSocket.onmessage?.({ data })),
          close: () => {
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
      transfers,
      pair: async (initialGrant) => {
        await bridge.start(async () => ({ secret: "secret" }));
        await new Promise((r) => setTimeout(r, 0));
        const session = await claimSession(
          env,
          bridge.state.pairingCode,
          { id: "client-1", name: "ChatGPT", canWrite },
          initialGrant ??
            (multiVaultEnabled
              ? {
                  grantId,
                  vaultId,
                  scope: "read_write",
                  expiresAt: Date.now() + 60_000,
                }
              : null),
        );
        await new Promise((r) => setTimeout(r, 0));
        return {
          session,
          cred: parseCredential(bridge.state.grant ? undefined : ""),
          browserKey: bridge.state,
          relayEntry: relays.get(session),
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

  const callTool = async (name, args, ctx, meta) => {
    const reply = await rpc(
      "tools/call",
      { name, arguments: args, ...(meta ? { _meta: meta } : {}) },
      ctx,
    );
    if (reply.error) return { rpcError: reply.error };
    const text = reply.result.content[0].text;
    let body = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Plain error string
    }
    return { isError: Boolean(reply.result.isError), body };
  };

  return {
    env,
    relays,
    cleanup,
    makeIdenticalVault,
    startBridge,
    rpc,
    callTool,
  };
}

describe("MCP multi-vault immutable scope contract (#6701)", () => {
  const harnesses = [];
  afterEach(async () => {
    while (harnesses.length > 0) {
      await harnesses.pop().cleanup();
    }
  });

  it("enforces the named vault, vaultId in responses, scoped tokens, and cross-vault rejection for two identical vaults", async () => {
    const h = createMultiVaultHarness(true);
    harnesses.push(h);

    const vaultA = h.makeIdenticalVault("vault-a");
    const { bridge, pair } = h.startBridge(vaultA, {
      vaultId: "vault-a",
      grantId: "grant-a",
    });
    const { session, relayEntry } = await pair();
    const ctx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };

    // Sync two active grants (vault-a and vault-b) onto the DO
    await relayEntry.relay.grants.sync(
      {
        version: 2,
        grants: [
          {
            grantId: "grant-a",
            vaultId: "vault-a",
            scope: "read_write",
            expiresAt: Date.now() + 60_000,
          },
          {
            grantId: "grant-b",
            vaultId: "vault-b",
            scope: "read_write",
            expiresAt: Date.now() + 60_000,
          },
        ],
      },
      await relayEntry.relay.live(),
    );

    // 1. Read tools return vaultId and scoped v2: tokens in multi-vault mode
    const readA = await h.callTool("get_entity", { id: "tavern" }, ctx);
    expect(readA.isError).toBe(false);
    expect(readA.body.vaultId).toBe("vault-a");
    expect(readA.body.revision).toMatch(/^v2:[0-9a-f]{16}:[0-9a-f]{64}$/);

    const imgsA = await h.callTool("list_entity_images", { id: "tavern" }, ctx);
    expect(imgsA.isError).toBe(false);
    expect(imgsA.body.vaultId).toBe("vault-a");
    expect(imgsA.body.imageRevision).toMatch(/^v2:[0-9a-f]{16}:[0-9a-f]{64}$/);

    const searchA = await h.callTool(
      "search_entities",
      { query: "Rusty", limit: 1 },
      ctx,
    );
    expect(searchA.isError).toBe(false);
    expect(searchA.body.vaultId).toBe("vault-a");
    expect(searchA.body.nextCursor).toMatch(/^v2:/);

    // 2. With two vaults, a mutation that names none fails with expected_vault_required before any side effect
    const missingExpected = await h.callTool(
      "update_entity",
      {
        id: "tavern",
        revision: readA.body.revision,
        requestId: "r-no-vault",
        field: "content",
        body: "Changed without naming a vault",
      },
      ctx,
    );
    expect(missingExpected.rpcError).toMatchObject({
      code: -32602,
      data: { errorCode: "expected_vault_required", vaultId: "vault-a" },
    });
    expect(missingExpected.rpcError.message).toMatch(/list_vaults/);
    expect(vaultA.entries.get("tavern").content).toBe("Identical prose.");

    // The name used between the relay and the app is not for clients
    const internalName = await h.callTool(
      "create_entity",
      { requestId: "c-name", title: "Internal", expectedVaultId: "vault-a" },
      ctx,
    );
    expect(internalName.rpcError.code).toBe(-32602);
    expect(vaultA.entries.has("internal")).toBe(false);

    for (const vaultId of [null, "", 5, ["vault-a"], "bad\nid"]) {
      const invalid = await h.callTool(
        "create_entity",
        { requestId: "c-invalid", title: "Invalid", vaultId },
        ctx,
      );
      expect(invalid.rpcError.code).toBe(-32602);
    }
    expect(vaultA.entries.has("invalid")).toBe(false);

    // 3. Naming a vault that is not selected fails with vault_mismatch before any side effect
    const mismatch = await h.callTool(
      "create_entity",
      {
        requestId: "c-mismatch",
        title: "Forbidden",
        vaultId: "vault-b",
      },
      ctx,
    );
    expect(mismatch).toEqual({
      isError: true,
      body: expect.objectContaining({
        status: "invalid",
        errorCode: "vault_mismatch",
        vaultId: "vault-a",
      }),
    });
    expect(vaultA.entries.has("forbidden")).toBe(false);

    // 4. Bare numeric cursor is rejected in multi-vault mode
    const bareCursor = await h.callTool(
      "list_labels",
      { limit: 1, cursor: "1" },
      ctx,
    );
    expect(bareCursor).toEqual({
      isError: true,
      body: expect.objectContaining({
        status: "invalid",
        errorCode: "invalid_cursor",
        vaultId: "vault-a",
      }),
    });

    // 5. Cross-vault token reuse: switch active vault context to vault-b with identical entity
    const vaultB = h.makeIdenticalVault("vault-b");
    vaultA.source.setActiveVaultId("vault-b");
    bridge.checkVault("vault-b");
    // Simulate vault-b connection/bridge taking over active context on DO
    await relayEntry.relay.setActiveVaultId("vault-b");
    // Point bridge source/grant to vault-b for this check
    const hB = createMultiVaultHarness(true);
    harnesses.push(hB);
    const { bridge: bridgeB, pair: pairB } = hB.startBridge(vaultB, {
      vaultId: "vault-b",
      grantId: "grant-b",
    });
    const { session: sessionB } = await pairB();
    const ctxB = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session: sessionB, client: "client-1", canWrite: true },
    };

    // Vault-A's revision rejected on Vault-B (even with identical entity content!)
    const crossRevEdit = await hB.callTool(
      "update_entity",
      {
        id: "tavern",
        revision: readA.body.revision,
        requestId: "cross-rev-1",
        vaultId: "vault-b",
        field: "content",
        body: "Hijack",
      },
      ctxB,
    );
    expect(crossRevEdit).toEqual({
      isError: true,
      body: expect.objectContaining({
        status: "conflict",
        vaultId: "vault-b",
      }),
    });
    expect(vaultB.entries.get("tavern").content).toBe("Identical prose.");

    // The revision that the relay looks up itself is the right vault's (#6647)
    const labels = { id: "tavern", add: ["inn"] };
    const elsewhere = await hB.callTool(
      "update_entity_labels",
      { ...labels, vaultId: "vault-a" },
      ctxB,
    );
    expect(elsewhere.body).toMatchObject({
      errorCode: "vault_mismatch",
      vaultId: "vault-b",
    });
    expect(vaultB.entries.get("tavern").labels).not.toContain("inn");
    // This connection has one vault, so there is no need to name it
    const unnamed = await hB.callTool("update_entity_labels", labels, ctxB);
    expect(unnamed.body).toMatchObject({ status: "saved", vaultId: "vault-b" });
    expect(vaultB.entries.get("tavern").labels).toContain("inn");
    const named = await hB.callTool(
      "create_entity",
      { requestId: "named-1", title: "Named", vaultId: "vault-b" },
      ctxB,
    );
    expect(named.body).toMatchObject({ status: "saved", vaultId: "vault-b" });

    // Vault-A's imageRevision rejected on Vault-B
    const crossImgDetach = await hB.callTool(
      "detach_entity_image",
      {
        entityId: "tavern",
        imageId: "legacy-primary",
        expectedImageRevision: imgsA.body.imageRevision,
        requestId: "cross-img-1",
        vaultId: "vault-b",
      },
      ctxB,
    );
    expect(crossImgDetach).toEqual({
      isError: true,
      body: expect.objectContaining({
        outcome: "conflict",
        vaultId: "vault-b",
      }),
    });
    expect(vaultB.entries.get("tavern").image).toBe("assets/tavern.webp");

    // Vault-A's cursor rejected on Vault-B
    const crossCursorSearch = await hB.callTool(
      "search_entities",
      { query: "Rusty", limit: 1, cursor: searchA.body.nextCursor },
      ctxB,
    );
    expect(crossCursorSearch).toEqual({
      isError: true,
      body: expect.objectContaining({
        status: "invalid",
        errorCode: "invalid_cursor",
        vaultId: "vault-b",
      }),
    });

    // Vault-B's own scoped edit succeeds with vaultId: "vault-b"
    const readB = await hB.callTool("get_entity", { id: "tavern" }, ctxB);
    expect(readB.body.revision).not.toBe(readA.body.revision);
    const validB = await hB.callTool(
      "update_entity",
      {
        id: "tavern",
        revision: readB.body.revision,
        requestId: "valid-b-1",
        vaultId: "vault-b",
        field: "content",
        body: "Updated B only.",
      },
      ctxB,
    );
    expect(validB).toEqual({
      isError: false,
      body: { status: "saved", vaultId: "vault-b" },
    });
    expect(vaultB.entries.get("tavern").content).toBe("Updated B only.");
    expect(vaultA.entries.get("tavern").content).toBe("Identical prose.");
    bridgeB.disconnect();
    bridge.disconnect();
  });

  it("blocks read-only grants from mutating and prevents context switch from retargeting in-flight items", async () => {
    const h = createMultiVaultHarness(true);
    harnesses.push(h);
    const vaultA = h.makeIdenticalVault("vault-a");
    let releaseRead = () => {};
    const origRead = vaultA.source.readNote;
    let holdNext = false;
    vaultA.source.readNote = async (id) => {
      if (holdNext) {
        await new Promise((r) => {
          releaseRead = r;
        });
      }
      return origRead(id);
    };

    const { bridge, pair } = h.startBridge(vaultA, {
      vaultId: "vault-a",
      grantId: "grant-a",
      canWrite: true,
    });
    const { session, relayEntry } = await pair({
      grantId: "grant-a",
      vaultId: "vault-a",
      scope: "read",
      expiresAt: Date.now() + 60_000,
    });
    const ctx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };

    // Read-only vault grant refuses write tools with insufficient_scope
    const roMutation = await h.callTool(
      "create_entity",
      {
        requestId: "ro-1",
        title: "Blocked",
        vaultId: "vault-a",
      },
      ctx,
    );
    expect(roMutation).toEqual({
      isError: true,
      body: expect.objectContaining({
        status: "unavailable",
        errorCode: "insufficient_scope",
        vaultId: "vault-a",
      }),
    });

    // Mid-flight vault switch never retargets an in-flight read to vault-b
    holdNext = true;
    const inFlightRead = h.callTool("get_entity", { id: "tavern" }, ctx);
    await new Promise((r) => setTimeout(r, 15));
    vaultA.source.setActiveVaultId("vault-b");
    bridge.checkVault("vault-b");
    await relayEntry.relay.setActiveVaultId("vault-b");
    releaseRead();

    const result = await inFlightRead;
    expect(result.isError).toBe(true);
    expect(result.body.vaultId).toBe("vault-a");
    expect(result.body.errorCode).toBe("vault_paused");
  });

  it("blocks queued service worker writes once grant is revoked after enqueue", async () => {
    const h = createMultiVaultHarness(true);
    harnesses.push(h);

    const opened = await openSession(h.env);
    const session = await claimSession(
      h.env,
      opened.pairingCode,
      { id: "client-1", name: "ChatGPT", canWrite: true },
      {
        grantId: "grant-a",
        vaultId: "vault-a",
        scope: "read_write",
        expiresAt: Date.now() + 60_000,
      },
    );
    const relayEntry = h.relays.get(session);
    const ctx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };

    const changes = [];
    const share = {
      key: opened.browserKey,
      relayUrl: "https://relay.test",
      grant: {
        vaultId: "vault-a",
        grantId: "grant-a",
        expiresAt: Date.now() + 60_000,
      },
    };
    const vaultA = h.makeIdenticalVault("vault-a");
    let currentGrantRevoked = false;

    const cred = parseCredential(share.key);
    const abort = new AbortController();
    const bgPromise = engine.answerInBackground({
      loadShare: async () => (currentGrantRevoked ? null : share),
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => ({
        entries: [...vaultA.entries.values()],
        texts: new Map(
          [...vaultA.entries.values()].map((e) => [
            e.id,
            { content: e.content, lore: e.lore },
          ]),
        ),
        changes: [...changes],
        isSecret: () => false,
      }),
      addChange: async (_s, change) => {
        if (currentGrantRevoked) return "ended";
        changes.push(change);
        return "added";
      },
      onStored: async () => {},
      onWaitingWrite: async () => {},
      fetch: (url, init = {}) => {
        const body = Object.fromEntries(new URLSearchParams(init.body));
        delete body.key;
        const ask = askSession(h.env, cred, new URL(url).pathname, body);
        return Promise.race([
          ask,
          new Promise((_, reject) => {
            if (abort.signal.aborted)
              return reject(new DOMException("Aborted", "AbortError"));
            abort.signal.addEventListener(
              "abort",
              () => reject(new DOMException("Aborted", "AbortError")),
              { once: true },
            );
          }),
        ]);
      },
    });

    // Enqueue one valid mutation while active
    const created = await h.callTool(
      "create_entity",
      {
        requestId: "bg-1",
        title: "Harbor",
        vaultId: "vault-a",
      },
      ctx,
    );
    expect(created).toMatchObject({
      isError: false,
      body: { status: "stored", vaultId: "vault-a" },
    });
    expect(changes).toHaveLength(1);

    // Revoke grant on DO via /grants/sync with empty grants list
    currentGrantRevoked = true;
    const syncRes = await relayEntry.relay.grants.sync(
      { version: 2, grants: [] },
      await relayEntry.relay.live(),
    );
    expect(syncRes.status).toBe(200);

    // Subsequent mutation is refused immediately at relay admission with grant_revoked
    const blocked = await h.callTool(
      "create_entity",
      {
        requestId: "bg-2",
        title: "BlockedAfterRevoke",
        vaultId: "vault-a",
      },
      ctx,
    );
    expect(blocked).toEqual({
      isError: true,
      body: expect.objectContaining({
        status: "unavailable",
        errorCode: "grant_revoked",
        vaultId: "vault-a",
      }),
    });
    expect(changes).toHaveLength(1);

    abort.abort();
    await h.cleanup();
    await bgPromise.catch(() => {});
  });

  it("preserves single-vault legacy compatibility when MULTI_VAULT_ENABLED is false", async () => {
    const h = createMultiVaultHarness(false);
    harnesses.push(h);
    const vaultA = h.makeIdenticalVault("vault-a");
    const { bridge, pair } = h.startBridge(vaultA, {
      vaultId: "vault-a",
      grantId: "grant-a",
    });
    const { session } = await pair();
    const ctx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };

    // Legacy read returns unscoped v1 revision and bare array search
    const readLegacy = await h.callTool("get_entity", { id: "tavern" }, ctx);
    expect(readLegacy.isError).toBe(false);
    expect(readLegacy.body.vaultId).toBeUndefined();
    expect(readLegacy.body.revision).toMatch(/^[0-9a-f]{64}$/);

    const legacySearch = await h.callTool(
      "search_entities",
      { query: "Rusty" },
      ctx,
    );
    expect(Array.isArray(legacySearch.body)).toBe(true);

    // Legacy mutation that names no vault succeeds unchanged
    const legacyEdit = await h.callTool(
      "update_entity",
      {
        id: "tavern",
        revision: readLegacy.body.revision,
        requestId: "legacy-e1",
        field: "content",
        body: "Legacy update.",
      },
      ctx,
    );
    expect(legacyEdit).toEqual({
      isError: false,
      body: { status: "saved" },
    });

    // There is no vault to choose, so naming one is not part of the tools
    const named = await h.callTool(
      "create_entity",
      { requestId: "legacy-c1", title: "Named", vaultId: "vault-a" },
      ctx,
    );
    expect(named.rpcError.code).toBe(-32602);
    expect(vaultA.entries.has("named")).toBe(false);
    bridge.disconnect();
  });

  it("offers the vault on every tool that changes one, and only in multi-vault mode", async () => {
    const listTools = async (flag) => {
      const response = await apiHandler.fetch(
        new Request("https://relay.test/mcp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        }),
        { MULTI_VAULT_ENABLED: flag },
        {
          auth: { scope: ["vault:read", "vault:write"] },
          props: { session: "s", client: "client-1", canWrite: true },
        },
      );
      return (await response.json()).result.tools;
    };
    const naming = (tools) =>
      tools
        .filter((tool) => tool.inputSchema.properties?.vaultId)
        .map((tool) => tool.name);

    const off = await listTools("false");
    const on = await listTools("true");
    expect(naming(off)).toEqual([]);
    expect(naming(on)).toEqual([
      "export_entity_image",
      "export_map_image",
      "switch_vault",
      ...off
        .filter((tool) => !tool.annotations.readOnlyHint)
        .map((tool) => tool.name),
    ]);
    for (const tool of on.filter((t) => t.name !== "switch_vault"))
      expect(tool.inputSchema.required ?? []).not.toContain("vaultId");
    expect(JSON.stringify([off, on])).not.toContain("expectedVaultId");
  });
});
