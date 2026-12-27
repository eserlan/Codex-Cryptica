import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiHandler } from "./mcp.js";
import { Relay } from "./relay.js";

const MINUTE = 60_000;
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

  it("refuses a pairing code after ten minutes", async () => {
    const { send } = setup();
    await send("/open", { browser: "b", code: "c" });
    vi.advanceTimersByTime(10 * MINUTE + 1);
    const late = await send("/claim", { secret: "c", client: chatgpt });
    expect(late.status).toBe(403);
  });

  it("reads until four hours pass, then refuses without the alarm", async () => {
    const { send, read, addTab } = setup();
    await send("/open", { browser: "b", code: "c" });
    addTab();
    expect((await read()).status).toBe(403); // not paired yet
    await send("/claim", { secret: "c", client: chatgpt });
    expect(await (await read()).text()).toBe("private note text");
    vi.advanceTimersByTime(240 * MINUTE);
    expect((await read()).status).toBe(410);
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
    expect(storage.setAlarm).toHaveBeenCalledWith(Date.now() + 240 * MINUTE);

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

  it("refuses a ninth request while eight are held", async () => {
    const { pair, addTab, hold } = setup();
    await pair();
    const tab = addTab(false);
    const held = Array.from({ length: 8 }, () => hold("get_entity"));
    await tick();
    expect((await hold("update_entity")).status).toBe(503);
    expect(tab.asked).toHaveLength(8);
    await tick(25_000);
    await Promise.all(held);
    const next = hold("get_entity");
    await tick();
    tab.answer(tab.asked[8]);
    expect((await next).status).toBe(200);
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

  it("says the connection has ended after 410", async () => {
    const result = await answer(status(410));
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/has ended/);
  });
});
