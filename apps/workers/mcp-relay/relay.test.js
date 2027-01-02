import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiHandler } from "./mcp.js";
import { readThrough, Relay } from "./relay.js";

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const chatgpt = { id: "client-1", name: "ChatGPT" };
const writer = { ...chatgpt, canWrite: true };
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

function setup() {
  const stored = new Map();
  const sockets = [];
  const storage = {
    get: async (key) => stored.get(key),
    put: async (key, value) => void stored.set(key, value),
    deleteAll: async () => stored.clear(),
    setAlarm: vi.fn(),
    deleteAlarm: vi.fn(),
  };
  const relay = new Relay({
    storage,
    getWebSockets: () => sockets,
    acceptWebSocket: (ws) => sockets.push(ws),
  });
  const send = (path, body) =>
    relay.fetch(
      new Request("https://relay" + path, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );
  const read = (client = chatgpt.id) =>
    send("/read", { client, command: { name: "get_entity", value: "x" } });
  const makeTab = (awake = true) => {
    const tab = {
      readyState: 1,
      asked: [],
      close: vi.fn(() => {
        tab.readyState = 3;
      }),
      send(data) {
        const message = JSON.parse(data);
        if (message.type === "ended") tab.ended = message.reason;
        if (message.type === "state") tab.until = message.expiresAt;
        if (message.type !== "read") return;
        tab.asked.push(message);
        if (awake) tab.answer(message);
      },
      answer: ({ id, name }) =>
        relay.webSocketMessage(
          tab,
          JSON.stringify(
            name === "awake"
              ? { id, refused: true }
              : { id, text: "private note text" },
          ),
        ),
    };
    return tab;
  };
  const addTab = (awake) => {
    const tab = makeTab(awake);
    sockets.push(tab);
    return tab;
  };
  const adopt = (tab) => relay.adopt(tab, stored.get("session"));
  const hold = (name) =>
    relay.read({ client: chatgpt.id, command: { name, value: "x" } });
  const pair = async () => {
    await send("/open", { browser: "b", code: "c" });
    await send("/claim", { secret: "c", client: writer });
  };
  const names = (tab) => tab.asked.map((message) => message.name);
  return {
    relay,
    stored,
    storage,
    send,
    read,
    makeTab,
    addTab,
    adopt,
    hold,
    pair,
    names,
  };
}

/** Watches a held request without waiting for it. */
function watch(promise) {
  const state = { status: null };
  promise.then((response) => (state.status = response.status));
  return state;
}

describe("Relay", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("holds a whole batch, and says when there is no more room", async () => {
    const { pair, addTab, read, relay } = setup();
    await pair();
    const tab = addTab(false);
    const batch = Array.from({ length: 40 }, () => read());
    await tick();
    expect((await read()).status).toBe(429);
    for (const message of [...tab.asked]) tab.answer(message);
    const statuses = (await Promise.all(batch)).map(({ status }) => status);
    expect(statuses).toEqual(Array(40).fill(200));
    expect(relay.pending.size).toBe(0);
  });

  it("refuses a pairing code after ten minutes", async () => {
    const { send } = setup();
    await send("/open", { browser: "b", code: "c" });
    vi.advanceTimersByTime(10 * MINUTE + 1);
    const late = await send("/claim", { secret: "c", client: chatgpt });
    expect(late.status).toBe(403);
  });

  it("ends after 30 days without use, even without the alarm", async () => {
    const { send, read, addTab } = setup();
    await send("/open", { browser: "b", code: "c" });
    addTab();
    expect((await read()).status).toBe(403); // not paired yet
    await send("/claim", { secret: "c", client: chatgpt });
    expect(await (await read()).text()).toBe("private note text");
    vi.advanceTimersByTime(30 * DAY);
    expect((await read()).status).toBe(410);
  });

  it("lasts for as long as its client keeps using it", async () => {
    const { storage, pair, read, addTab } = setup();
    const tab = addTab();
    await pair();
    for (let day = 0; day < 60; day += 20) {
      vi.advanceTimersByTime(20 * DAY);
      expect((await read()).status).toBe(200);
      expect(tab.until).toBe(Date.now() + 30 * DAY);
      expect(storage.setAlarm).toHaveBeenLastCalledWith(tab.until);
    }
    // Once an hour is enough.
    const renewals = storage.setAlarm.mock.calls.length;
    vi.advanceTimersByTime(59 * MINUTE);
    await read();
    expect(storage.setAlarm).toHaveBeenCalledTimes(renewals);
  });

  it("is not kept alive by a stranger or by the browser", async () => {
    const { pair, read, send, addTab } = setup();
    const tab = addTab();
    await pair();
    const { until } = tab;
    vi.advanceTimersByTime(20 * DAY);
    expect((await read("client-2")).status).toBe(403);
    void send("/take", { secret: "b" });
    await tick();
    expect(tab.until).toBe(until);
    vi.advanceTimersByTime(10 * DAY);
    expect((await read()).status).toBe(410);
  });

  it("ends after four hours when no client pairs", async () => {
    const { send, storage } = setup();
    await send("/open", { browser: "b", code: "c" });
    expect(storage.setAlarm).toHaveBeenCalledWith(Date.now() + 240 * MINUTE);
    vi.advanceTimersByTime(240 * MINUTE);
    const late = await send("/take", { secret: "b" });
    expect(late.status).toBe(410);
  });

  it("refuses a browser key offered as a pairing code", async () => {
    const { send } = setup();
    await send("/open", { browser: "b", code: "c" });
    const swapped = await send("/claim", { secret: "b", client: chatgpt });
    expect(swapped.status).toBe(403);
  });

  it("refuses a different client holding the same session", async () => {
    const { send, read, addTab } = setup();
    await send("/open", { browser: "b", code: "c" });
    addTab();
    await send("/claim", { secret: "c", client: chatgpt });
    expect((await read("client-2")).status).toBe(403);
  });

  it("stores neither secrets nor note text, and clears itself on expiry", async () => {
    const { relay, stored, storage, send, read, addTab } = setup();
    await send("/open", { browser: "browser-secret", code: "code-secret" });
    const tab = addTab();
    await send("/claim", { secret: "code-secret", client: chatgpt });
    await read();
    const kept = JSON.stringify([...stored]);
    expect(kept).not.toMatch(/browser-secret|code-secret|note text/);
    expect(storage.setAlarm).toHaveBeenLastCalledWith(Date.now() + 30 * DAY);

    await relay.alarm();
    expect(stored.size).toBe(0);
    expect(tab.ended).toBe("Expired");
    expect(tab.close).toHaveBeenCalledWith(4001, "Expired");
  });

  it("answers a held read once the frozen tab thaws", async () => {
    const { pair, addTab, hold } = setup();
    await pair();
    const tab = addTab(false);
    const held = hold("get_entity");
    const state = watch(held);
    await tick(24_000);
    expect(state.status).toBeNull();
    tab.answer(tab.asked[0]);
    expect((await held).status).toBe(200);
    expect(tab.asked).toHaveLength(1);
  });

  it("holds a read without a tab and sends it to the next one", async () => {
    const { pair, makeTab, adopt, hold } = setup();
    await pair();
    const held = hold("get_entity");
    await tick(10_000);
    const tab = makeTab();
    adopt(tab);
    expect(await (await held).text()).toBe("private note text");
    expect(tab.asked).toHaveLength(1);
  });

  it("re-sends a read when its socket drops or is replaced", async () => {
    const { relay, pair, addTab, makeTab, adopt, hold } = setup();
    await pair();
    const first = addTab(false);
    const held = hold("get_entity");
    const state = watch(held);
    await tick();
    first.readyState = 3;
    relay.webSocketClose(first);
    const second = makeTab(false);
    adopt(second);
    const third = makeTab(false);
    adopt(third);
    expect(second.ended).toBe("Replaced");
    second.answer(second.asked[0]);
    await tick();
    expect(state.status).toBeNull();
    third.answer(third.asked[0]);
    expect((await held).status).toBe(200);
  });

  it("never gives a frozen tab the write itself", async () => {
    const { pair, addTab, hold, names } = setup();
    await pair();
    const tab = addTab(false);
    const held = hold("update_entity");
    await tick(25_000);
    expect((await held).status).toBe(503);
    tab.answer(tab.asked[0]);
    await tick();
    expect(names(tab)).toEqual(["awake"]);
  });

  it.each(["update_entity_labels", "update_entity_aliases", "move_entity"])(
    "probes before sending %s and never re-sends after send",
    async (toolName) => {
      const { relay, pair, addTab, makeTab, adopt, hold, names } = setup();
      await pair();
      const first = addTab(false);
      const held = hold(toolName);
      await tick();
      expect(names(first)).toEqual(["awake"]);
      first.answer(first.asked[0]);
      await tick();
      expect(names(first)).toEqual(["awake", toolName]);
      first.readyState = 3;
      relay.webSocketClose(first);
      const second = makeTab();
      adopt(second);
      expect((await held).status).toBe(504);
      expect(second.asked).toEqual([]);
    },
  );

  it("sends a held write once, to the tab that wakes", async () => {
    const { pair, addTab, makeTab, adopt, hold, names } = setup();
    await pair();
    const first = addTab(false);
    const held = hold("update_entity");
    await tick();
    const second = makeTab();
    adopt(second);
    expect((await held).status).toBe(200);
    first.answer(first.asked[0]);
    await tick();
    expect(names(first)).toEqual(["awake"]);
    expect(names(second)).toEqual(["awake", "update_entity"]);
  });

  it.each(["closes", "is replaced"])(
    "never re-sends a write that went out when the socket %s",
    async (how) => {
      const { relay, pair, addTab, makeTab, adopt, hold, names } = setup();
      await pair();
      const first = addTab(false);
      const held = hold("update_entity");
      await tick();
      first.answer(first.asked[0]);
      await tick();
      expect(names(first)).toEqual(["awake", "update_entity"]);
      const second = makeTab();
      if (how === "closes") {
        first.readyState = 3;
        relay.webSocketClose(first);
      }
      adopt(second);
      expect((await held).status).toBe(504);
      expect(second.asked).toEqual([]);
    },
  );

  it("checks permission again before a held write goes out", async () => {
    const { stored, pair, addTab, hold, names } = setup();
    await pair();
    const tab = addTab(false);
    const held = hold("update_entity");
    await tick();
    stored.set("session", { ...stored.get("session"), client: chatgpt });
    tab.answer(tab.asked[0]);
    expect((await held).status).toBe(403);
    expect(names(tab)).toEqual(["awake"]);
  });

  it("ends held requests at once on expiry", async () => {
    const { relay, pair, addTab, hold } = setup();
    await pair();
    const tab = addTab(false);
    const held = [
      hold("get_entity"),
      hold("update_entity"),
      hold("create_entity"),
    ];
    await tick();
    tab.answer(tab.asked[2]);
    await tick();
    await relay.alarm();
    const statuses = (await Promise.all(held)).map((r) => r.status);
    expect(statuses).toEqual([410, 410, 504]);
  });
});

describe("a write the tab did not report on", () => {
  const answer = async (fetch) => {
    const env = {
      SESSIONS: { idFromName: () => "id", get: () => ({ fetch }) },
    };
    const request = new Request("https://relay/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "create_entity",
          arguments: { title: "Market", requestId: "new" },
        },
      }),
    });
    const ctx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session: "s", client: chatgpt.id, canWrite: true },
    };
    return (await (await apiHandler.fetch(request, env, ctx)).json()).result;
  };
  const status = (code) => async () => new Response(null, { status: code });

  it.each([403, 404, 503])("says nothing changed after %i", async (code) => {
    const result = await answer(status(code));
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text)).toMatchObject({
      status: "unavailable",
      message: expect.stringMatching(/^Nothing was changed\./),
    });
  });

  it.each([
    ["a 504", status(504)],
    ["a lost object", () => Promise.reject(new Error("reset"))],
  ])("says it may have been saved after %s", async (_name, fetch) => {
    const result = await answer(fetch);
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text)).toMatchObject({
      status: "unknown",
      message: expect.stringMatching(/may have been saved/),
    });
  });

  it("tells a full queue apart from a page that is asleep", async () => {
    const result = await answer(status(429));
    expect(JSON.parse(result.content[0].text)).toMatchObject({
      status: "unavailable",
      message: expect.stringMatching(/^Nothing was changed\. Too many/),
    });
  });

  it("asks again for a read that a restart lost, but never a write", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("reset"))
      .mockResolvedValue(new Response("saved"));
    const env = {
      SESSIONS: { idFromName: (id) => id, get: () => ({ fetch }) },
    };
    const props = { session: "s", client: chatgpt.id };
    for (const command of [
      { name: "get_entity", value: "x" },
      { name: "list_labels", value: "{}" },
      { name: "list_entity_images", value: JSON.stringify({ id: "x" }) },
      { name: "audit_vault", value: "{}" },
      { name: "analyze_graph", value: "{}" },
      {
        name: "search_entities",
        value: JSON.stringify({ labels: ["publishing"] }),
      },
    ]) {
      fetch
        .mockReset()
        .mockRejectedValueOnce(new Error("reset"))
        .mockResolvedValue(new Response("saved"));
      expect((await readThrough(env, props, command)).status).toBe(200);
      expect(fetch).toHaveBeenCalledTimes(2);
    }
    const command = { name: "get_entity", value: "x" };
    fetch.mockReset().mockRejectedValue(new Error("reset"));
    expect((await readThrough(env, props, command)).status).toBe(503);
    fetch.mockClear();
    for (const write of [
      { name: "update_entity", value: "x" },
      { name: "update_entity_labels", value: "x" },
      { name: "update_entity_aliases", value: "x" },
      { name: "move_entity", value: "x" },
    ]) {
      fetch.mockClear();
      expect((await readThrough(env, props, write)).status).toBe(504);
      expect(fetch).toHaveBeenCalledOnce();
    }
  });

  it("permits list_labels, diagnostics, and JSON-encoded search_entities on read-only sessions", async () => {
    const { send, addTab } = setup();
    await send("/open", { browser: "b", code: "c" });
    const tab = addTab();
    await send("/claim", { secret: "c", client: chatgpt });
    const allowed = await send("/read", {
      client: chatgpt.id,
      command: { name: "list_labels", value: "{}" },
    });
    expect(allowed.status).toBe(200);
    const filteredAllowed = await send("/read", {
      client: chatgpt.id,
      command: {
        name: "search_entities",
        value: JSON.stringify({ labels: ["publishing"] }),
      },
    });
    expect(filteredAllowed.status).toBe(200);
    const imagesAllowed = await send("/read", {
      client: chatgpt.id,
      command: {
        name: "list_entity_images",
        value: JSON.stringify({ id: "x" }),
      },
    });
    expect(imagesAllowed.status).toBe(200);
    const auditAllowed = await send("/read", {
      client: chatgpt.id,
      command: { name: "audit_vault", value: "{}" },
    });
    expect(auditAllowed.status).toBe(200);
    const graphAllowed = await send("/read", {
      client: chatgpt.id,
      command: { name: "analyze_graph", value: "{}" },
    });
    expect(graphAllowed.status).toBe(200);
    const subgraphAllowed = await send("/read", {
      client: chatgpt.id,
      command: { name: "get_subgraph", value: '{"roots":["tavern"]}' },
    });
    expect(subgraphAllowed.status).toBe(200);
    const linksAllowed = await send("/read", {
      client: chatgpt.id,
      command: { name: "list_relationships", value: '{"id":"tavern"}' },
    });
    expect(linksAllowed.status).toBe(200);
    expect(tab.asked.map((m) => m.name)).toEqual([
      "list_labels",
      "search_entities",
      "list_entity_images",
      "audit_vault",
      "analyze_graph",
      "get_subgraph",
      "list_relationships",
    ]);

    for (const name of [
      "update_entity",
      "update_entity_labels",
      "update_entity_aliases",
      "move_entity",
      "update_relationship",
      "delete_relationship",
    ]) {
      const denied = await send("/read", {
        client: chatgpt.id,
        command: { name, value: "{}" },
      });
      expect(denied.status).toBe(403);
    }

    const fetch = vi.fn(
      async () => new Response('{"labels":[],"truncated":false}'),
    );
    const env = {
      SESSIONS: { idFromName: () => "id", get: () => ({ fetch }) },
    };
    const request = new Request("https://relay/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_labels" },
      }),
    });
    const ctx = {
      auth: { scope: ["vault:read"] },
      props: { session: "s", client: chatgpt.id },
    };
    const rpcReply = await (await apiHandler.fetch(request, env, ctx)).json();
    expect(rpcReply.result).toEqual({
      content: [{ type: "text", text: '{"labels":[],"truncated":false}' }],
    });
    expect(JSON.parse(fetch.mock.calls[0][1].body).command).toEqual({
      name: "list_labels",
      value: "{}",
    });

    const searchFetch = vi.fn(
      async () => new Response('{"results":[],"truncated":false}'),
    );
    const searchEnv = {
      SESSIONS: { idFromName: () => "id", get: () => ({ fetch: searchFetch }) },
    };
    const searchReq = new Request("https://relay/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "search_entities",
          arguments: { labels: ["publishing"] },
        },
      }),
    });
    const searchReply = await (
      await apiHandler.fetch(searchReq, searchEnv, ctx)
    ).json();
    expect(searchReply.result).toEqual({
      content: [{ type: "text", text: '{"results":[],"truncated":false}' }],
    });
    expect(JSON.parse(searchFetch.mock.calls[0][1].body).command).toEqual({
      name: "search_entities",
      value: '{"labels":["publishing"]}',
    });

    const imgPayload =
      '{"entityId":"tavern","imageRevision":"' +
      "a".repeat(64) +
      '","total":0,"truncated":false,"primaryImageId":null,"images":[]}';
    const imgFetch = vi.fn(async () => new Response(imgPayload));
    const imgEnv = {
      SESSIONS: { idFromName: () => "id", get: () => ({ fetch: imgFetch }) },
    };
    const imgReq = new Request("https://relay/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "list_entity_images",
          arguments: { id: "tavern", limit: 10, cursor: "0" },
        },
      }),
    });
    const imgReply = await (await apiHandler.fetch(imgReq, imgEnv, ctx)).json();
    expect(imgReply.result).toEqual({
      content: [{ type: "text", text: imgPayload }],
    });
    expect(JSON.parse(imgFetch.mock.calls[0][1].body).command).toEqual({
      name: "list_entity_images",
      value: '{"id":"tavern","limit":10,"cursor":"0"}',
    });

    const auditPayload =
      '{"draftPolicy":"exclude","includeContainment":false,"countMode":"edges","snapshotEntityCount":1,"scopedEntityCount":1,"counts":{"totalEntities":1,"missingImages":0,"missingDescriptions":0,"zeroConnections":0,"unlabelled":0,"incomplete":0},"truncated":false}';
    const auditFetch = vi.fn(async () => new Response(auditPayload));
    const auditEnv = {
      SESSIONS: { idFromName: () => "id", get: () => ({ fetch: auditFetch }) },
    };
    const auditReq = new Request("https://relay/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "audit_vault" },
      }),
    });
    const auditReply = await (
      await apiHandler.fetch(auditReq, auditEnv, ctx)
    ).json();
    expect(auditReply.result).toEqual({
      content: [{ type: "text", text: auditPayload }],
    });
    expect(JSON.parse(auditFetch.mock.calls[0][1].body).command).toEqual({
      name: "audit_vault",
      value: "{}",
    });

    const tooLargePayload = JSON.stringify({
      status: "unavailable",
      errorCode: "vault_too_large",
      resource: "entities",
      actual: 20001,
      limit: 20000,
      message: "Too large",
    });
    const graphFetch = vi.fn(async () => new Response(tooLargePayload));
    const graphEnv = {
      SESSIONS: { idFromName: () => "id", get: () => ({ fetch: graphFetch }) },
    };
    const graphReq = new Request("https://relay/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "analyze_graph",
          arguments: { sections: ["orphans"], limit: 5 },
        },
      }),
    });
    const graphReply = await (
      await apiHandler.fetch(graphReq, graphEnv, ctx)
    ).json();
    expect(graphReply.result).toEqual({
      isError: true,
      content: [{ type: "text", text: tooLargePayload }],
    });
    expect(JSON.parse(graphFetch.mock.calls[0][1].body).command).toEqual({
      name: "analyze_graph",
      value: '{"sections":["orphans"],"limit":5}',
    });
  });

  it.each([
    [
      "update_entity_labels",
      {
        id: "voice",
        revision: "rev-1",
        requestId: "req-1",
        add: ["publishing"],
      },
    ],
    [
      "update_entity_aliases",
      {
        id: "voice",
        revision: "rev-1",
        requestId: "req-alias-1",
        add: ["Lord Vane"],
      },
    ],
    [
      "move_entity",
      {
        id: "voice",
        newParentId: "ashford",
        revision: "rev-1",
        requestId: "req-move-1",
      },
    ],
  ])(
    "refuses %s in mcp.js when vault:write scope is missing even if props.canWrite is true",
    async (name, args) => {
      const fetch = vi.fn();
      const env = {
        SESSIONS: { idFromName: () => "id", get: () => ({ fetch }) },
      };
      const request = new Request("https://relay/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name,
            arguments: args,
          },
        }),
      });
      const ctx = {
        auth: { scope: ["vault:read"] },
        props: { session: "s", client: chatgpt.id, canWrite: true },
      };
      const reply = await (await apiHandler.fetch(request, env, ctx)).json();
      expect(reply.error).toEqual({ code: -32602, message: "Unknown tool" });
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("says the connection has ended after 410", async () => {
    const result = await answer(status(410));
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/has ended/);
  });

  it("treats get_image_transfer_status as read-only and request_image_transfer as write-scoped (#6593)", async () => {
    const { relay, send, addTab } = setup();
    await send("/open", { browser: "b", code: "c" });
    addTab();
    await send("/claim", { secret: "c", client: chatgpt }); // read-only client

    expect(
      (
        await send("/read", {
          client: chatgpt.id,
          command: {
            name: "get_image_transfer_status",
            value: '{"transferId":"tr_123"}',
          },
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await send("/read", {
          client: chatgpt.id,
          command: {
            name: "request_image_transfer",
            value: '{"requestId":"r1","entityId":"king","intent":"add"}',
          },
        })
      ).status,
    ).toBe(403);
    expect(relay.pending.size).toBe(0);
  });
});
