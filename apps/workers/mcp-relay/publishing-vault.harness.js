import { readFileSync } from "node:fs";
import { expect } from "vitest";
import { isPlayerSafeEntity, normalizeEntityLabels } from "schema";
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
  revokeSession,
} from "./relay.js";

const {
  aggregateLabels,
  applyLabelMutation,
  ChatBridgeConnection,
  connectionsOf,
  toSharedNote,
} = engine;

export const publishingFixture = JSON.parse(
  readFileSync(
    new URL("../../../fixtures/mcp/publishing-vault.json", import.meta.url),
    "utf8",
  ),
);

export function createRelayHarness() {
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
      publishingFixture.entities.map((e) => [
        e.id,
        {
          ...e,
          labels: [...e.labels],
          connections: e.connections.map((c) => ({ ...c })),
        },
      ]),
    );
    const isSecret = (entry) =>
      !isPlayerSafeEntity(entry, publishingFixture.defaultVisibility);
    const source = {
      activeVaultId: () => publishingFixture.vaultId,
      readNote: async (id) => {
        const entry = entries.get(id);
        return entry ? toSharedNote(entry, entry, isSecret(entry)) : null;
      },
      findNotes: async (query, limit) => {
        const lower = query.toLowerCase();
        return [...entries.values()]
          .filter(
            (e) =>
              e.title.toLowerCase().includes(lower) ||
              e.content.toLowerCase().includes(lower) ||
              e.lore.toLowerCase().includes(lower),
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
      listLabels: async () =>
        aggregateLabels(
          [...entries.values()].map((e) => ({
            labels: e.labels,
            hidden: isSecret(e),
          })),
        ),
      listNotes: async () =>
        [...entries.values()].map((e) => ({
          id: e.id,
          title: e.title,
          type: e.type,
          labels: normalizeEntityLabels(e.labels),
          hidden: isSecret(e),
        })),
    };
    const commitNote = async (before, edit, current) => {
      if (!current()) return "unavailable";
      const live = entries.get(before.id);
      if (
        !live ||
        live.title !== before.title ||
        live.content !== before.content
      )
        return "conflict";
      if (edit.field === "content") live.content = edit.body;
      else if (edit.field === "gmOnlyLore") live.lore = edit.body;
      else live.title = edit.body;
      return "saved";
    };
    const commitLabels = async (before, edit, current) => {
      if (!current()) return { status: "unavailable" };
      const live = entries.get(before.id);
      if (
        !live ||
        live.title !== before.title ||
        live.content !== before.content
      )
        return { status: "conflict" };
      const next = applyLabelMutation(live.labels, edit);
      live.labels = next;
      return { status: "saved", id: live.id, labels: next };
    };
    const createRecord = async (cmd, current) => {
      if (!current()) return { status: "unavailable" };
      if (cmd.name !== "create_entity") return { status: "invalid" };
      const id = cmd.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      if (entries.has(id)) return { status: "conflict" };
      entries.set(id, {
        id,
        title: cmd.title,
        type: cmd.type ?? "note",
        labels: normalizeEntityLabels(cmd.labels),
        visibility: cmd.hidden ? "hidden" : publishingFixture.defaultVisibility,
        content: cmd.content ?? "",
        lore: cmd.gmOnlyLore ?? "",
        connections: [],
      });
      return { status: "saved", id };
    };
    return { entries, source, commitNote, commitLabels, createRecord };
  }

  function startForegroundBridge(vault, { canWrite = true } = {}) {
    const bridge = new ChatBridgeConnection({
      relayUrl: "https://relay.test",
      source: vault.source,
      commitNote: vault.commitNote,
      commitLabels: vault.commitLabels,
      createRecord: vault.createRecord,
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
      pair: async () => {
        await bridge.start(async () => ({ secret: "secret" }));
        await new Promise((r) => setTimeout(r, 0));
        const session = await claimSession(env, bridge.state.pairingCode, {
          id: "client-1",
          name: "ChatGPT",
          canWrite,
        });
        await new Promise((r) => setTimeout(r, 0));
        return session;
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
      // Plain error message string (e.g. refused/unreadable)
    }
    return { isError: Boolean(reply.result.isError), body };
  };

  return {
    env,
    cleanup,
    createVaultState,
    startForegroundBridge,
    rpc,
    callTool,
  };
}

export async function paginateRpc(callTool, name, baseArgs, field, ctx) {
  const collected = [];
  let cursor;
  for (let i = 0; i < 20; i++) {
    const args = cursor ? { ...baseArgs, cursor } : baseArgs;
    const res = await callTool(name, args, ctx);
    expect(res.isError).toBe(false);
    collected.push(...res.body[field]);
    if (!res.body.truncated) {
      expect(res.body.nextCursor).toBeUndefined();
      return collected;
    }
    expect(typeof res.body.nextCursor).toBe("string");
    cursor = res.body.nextCursor;
  }
  throw new Error(`Exceeded pagination guard for ${name}`);
}

export async function startBackgroundRelay(h, more = {}) {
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
    grant: {
      vaultId: publishingFixture.vaultId,
      expiresAt: Date.now() + 60_000,
    },
    ...more,
  };
  const texts = new Map(
    publishingFixture.entities.map((e) => [
      e.id,
      { content: e.content, lore: e.lore },
    ]),
  );
  const entries = publishingFixture.entities.map((e) => ({
    ...e,
    labels: [...e.labels],
    connections: e.connections.map((c) => ({ ...c })),
  }));
  const changes = [];
  const stop = new AbortController();
  const abortableFetch = (url, init = {}) => {
    const cred = parseCredential(share.key);
    const body = Object.fromEntries(new URLSearchParams(init.body));
    delete body.key;
    const ask = askSession(h.env, cred, new URL(url).pathname, body);
    return Promise.race([
      ask,
      new Promise((_, reject) => {
        const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
        if (init.signal?.aborted) return onAbort();
        init.signal?.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
  };
  const running = engine.answerInBackground({
    loadShare: async () => share,
    forgetShare: async () => {},
    renewShare: async () => {},
    openVault: async () => ({
      entries,
      texts,
      changes: [...changes],
      isSecret: (entry) =>
        !isPlayerSafeEntity(entry, publishingFixture.defaultVisibility),
    }),
    addChange: async (_share, change) => {
      changes.push(change);
      return "added";
    },
    onStored: async () => {},
    onWaitingWrite: async () => {},
    fetch: (url, init) => abortableFetch(url, { ...init, signal: stop.signal }),
  });
  return { ctx, stop, running, changes };
}
