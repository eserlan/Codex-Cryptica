import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Relay } from "./relay.js";

const MINUTE = 60_000;
const chatgpt = { id: "client-1", name: "ChatGPT" };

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
  const relay = new Relay({ storage, getWebSockets: () => sockets });
  const send = (path, body) =>
    relay.fetch(
      new Request("https://relay" + path, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );
  const read = (client = chatgpt.id) =>
    send("/read", { client, command: { name: "get_entity", value: "x" } });
  const addTab = () => {
    const tab = {
      readyState: 1,
      close: vi.fn(),
      send(data) {
        const { type, id, reason } = JSON.parse(data);
        if (type === "ended") tab.ended = reason;
        if (type === "read")
          relay.webSocketMessage(
            tab,
            JSON.stringify({ id, text: "private note text" }),
          );
      },
    };
    sockets.push(tab);
    return tab;
  };
  return { relay, stored, storage, send, read, addTab };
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
});
