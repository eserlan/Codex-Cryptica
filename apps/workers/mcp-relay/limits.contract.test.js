import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
// Test only: proves that the app understands every answer of this Worker.
// fallow-ignore-next-line boundary-violation
import { ChatBridgeConnection } from "chat-bridge-engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unstable_dev } from "wrangler";
import { callerOf, countToday, overLimit } from "./limits.js";
import { apiHandler } from "./mcp.js";
import { passesTurnstile, TURNSTILE_ACTION } from "./turnstile.js";

const app = "https://app.example.org";
const secret = "turnstile-secret";
const file = (name) => fileURLToPath(new URL(name, import.meta.url));

/** Stands in for Cloudflare. A token works once, as the real ones do. */
const answers = new Map();
const asked = [];
let turnstile;
let verifyUrl;
const token = (overrides = {}) => {
  const value = randomBytes(8).toString("hex");
  answers.set(value, {
    success: true,
    action: TURNSTILE_ACTION,
    hostname: "app.example.org",
    ...overrides,
  });
  return value;
};

beforeAll(async () => {
  turnstile = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const form = Object.fromEntries(new URLSearchParams(body));
    asked.push(form);
    const answer = answers.get(form.response) ?? { success: false };
    answers.delete(form.response);
    response.end(JSON.stringify(answer));
  });
  await new Promise((resolve) => turnstile.listen(0, "127.0.0.1", resolve));
  verifyUrl = `http://127.0.0.1:${turnstile.address().port}/`;
});
afterAll(() => turnstile.close());

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** The real Worker as production runs it: Turnstile, and no password. */
async function startRelay(vars = {}) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const worker = await unstable_dev(file("index.js"), {
    config: file("wrangler.toml"),
    env: "staging",
    ip: "127.0.0.1",
    port,
    local: true,
    persist: false,
    logLevel: "error",
    vars: {
      ORIGIN: base,
      APP_ORIGIN: app,
      TURNSTILE_SECRET_KEY: secret,
      TURNSTILE_VERIFY_URL: verifyUrl,
      ...vars,
    },
    experimental: { disableExperimentalWarning: true, testMode: true },
  });
  const pair = (fields, address = "192.0.2.1", origin = app) =>
    fetch(base + "/pair", {
      method: "POST",
      headers: { origin, "CF-Connecting-IP": address },
      body: new URLSearchParams(fields),
    });
  return { base, pair, stop: () => worker.stop() };
}

describe("a relay without a password", () => {
  let relay;
  beforeAll(async () => {
    relay = await startRelay({ MAX_NEW_PER_DAY: "3" });
  }, 60_000);
  afterAll(() => relay?.stop());

  it("refuses everybody without a fresh token made for this in our app", async () => {
    const used = token();
    expect((await relay.pair({ turnstile: used })).status).toBe(200);
    for (const fields of [
      {},
      { secret: "" },
      { secret: "undefined" },
      { turnstile: used },
      { turnstile: "made-up" },
      { turnstile: token({ action: "publish_snapshot" }) },
      { turnstile: token({ hostname: "evil.example" }) },
    ])
      expect((await relay.pair(fields, "192.0.2.2")).status).toBe(403);
    const elsewhere = await relay.pair(
      { turnstile: token() },
      "192.0.2.2",
      "https://evil.example",
    );
    expect(elsewhere.status).toBe(403);
  });

  it("has no test page", async () => {
    expect((await fetch(relay.base + "/fixture")).status).toBe(404);
  });

  it("slows one caller down and still serves another", async () => {
    const flood = await Promise.all(
      Array.from({ length: 25 }, () => relay.pair({}, "192.0.2.3")),
    );
    const refused = flood.filter(({ status }) => status === 429);
    expect(refused.length).toBeGreaterThan(0);
    expect(refused[0].headers.get("retry-after")).toBe("60");
    expect(refused[0].headers.get("access-control-allow-origin")).toBe(app);
    const other = await relay.pair({ turnstile: token() }, "192.0.2.4");
    expect(other.status).toBe(200);
  });

  it("counts transfers by caller, whatever their ID", async () => {
    const flood = async (path, method, address) => {
      const replies = await Promise.all(
        Array.from({ length: 260 }, () =>
          fetch(relay.base + path + randomBytes(16).toString("hex"), {
            method,
            headers: { origin: app, "CF-Connecting-IP": address },
          }),
        ),
      );
      return replies.some(({ status }) => status === 429);
    };
    expect(await flood("/transfer/tr_", "GET", "192.0.2.7")).toBe(true);
    expect(await flood("/outbound/ex_", "POST", "192.0.2.7")).toBe(true);
    const other = await fetch(relay.base + "/transfer/tr_" + "a".repeat(32), {
      headers: { origin: app, "CF-Connecting-IP": "192.0.2.8" },
    });
    expect(other.status).toBe(403);
    // Over 500 real requests, next to every other suite in CI.
  }, 30_000);

  it("stops new connections at the daily cap, and keeps the existing ones", async () => {
    const last = await relay.pair({ turnstile: token() }, "192.0.2.5");
    const { browserKey } = await last.json();
    const over = await relay.pair({ turnstile: token() }, "192.0.2.6");
    expect(over.status).toBe(503);
    expect(await over.json()).toEqual({ reason: "full" });
    expect(over.headers.get("access-control-allow-origin")).toBe(app);
    // Only the holder of a live session may end it.
    const ended = await fetch(relay.base + "/revoke", {
      method: "POST",
      headers: { origin: app },
      body: new URLSearchParams({ key: browserKey }),
    });
    expect(ended.status).toBe(204);
  });
});

describe("configuration", () => {
  const statusOf = async (vars, path = "/fixture") => {
    const relay = await startRelay(vars);
    try {
      const page = await fetch(relay.base + path);
      const pair = await relay.pair({ turnstile: token() });
      return [page.status, pair.status];
    } finally {
      await relay.stop();
    }
  };

  it("starts no connections while that is switched off", async () => {
    expect(await statusOf({ ACCEPT_NEW: "false" })).toEqual([404, 503]);
  }, 60_000);

  it("holds the test page to the same switch and cap", async () => {
    const password = randomBytes(32).toString("hex");
    const open = async (vars) => {
      const relay = await startRelay({ PILOT_SECRET: password, ...vars });
      try {
        const page = await fetch(relay.base + "/fixture", {
          method: "POST",
          headers: { origin: relay.base },
          body: new URLSearchParams({ secret: password }),
        });
        return page.status;
      } finally {
        await relay.stop();
      }
    };
    expect(await open({})).toBe(200);
    expect(await open({ ACCEPT_NEW: "false" })).toBe(503);
    expect(await open({ MAX_NEW_PER_DAY: "0" })).toBe(503);
  }, 60_000);

  it("answers nobody without a way to check callers, or with a weak password", async () => {
    expect(await statusOf({ TURNSTILE_SECRET_KEY: "" })).toEqual([403, 403]);
    expect(await statusOf({ PILOT_SECRET: "short" })).toEqual([403, 403]);
  }, 60_000);
});

describe("telling callers apart", () => {
  it("counts an IPv6 home network as one caller", () => {
    expect(callerOf("192.0.2.1")).toBe("192.0.2.1");
    expect(callerOf("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2");
    expect(callerOf("2001:0db8:1:2::9")).toBe("2001:db8:1:2");
    expect(callerOf("2001:db8::1")).toBe("2001:db8:0:0");
    expect(callerOf("::1")).toBe("0:0:0:0");
    expect(callerOf(null)).toBe("unknown");
  });

  it("counts token requests by session, and leaves the body readable", async () => {
    const keys = [];
    const env = {
      LIMITER: {
        limit: async ({ key }) => (keys.push(key), { success: true }),
      },
    };
    const session = crypto.randomUUID();
    const refresh = (fields) =>
      new Request("https://relay.example/token", {
        method: "POST",
        headers: { "CF-Connecting-IP": "192.0.2.1" },
        body: new URLSearchParams(fields),
      });
    const request = refresh({ refresh_token: session + ":grant:secret" });
    await overLimit(request, env);
    await overLimit(refresh({ code: session + ":grant:secret" }), env);
    await overLimit(refresh({ refresh_token: "nonsense" }), env);
    expect(keys).toEqual([
      "/token " + session,
      "/token " + session,
      "/token none",
    ]);
    expect(await request.text()).toContain(session);
  });

  it("tells one busy connection to wait, and still answers another", async () => {
    const env = {
      CONNECTION_LIMITER: {
        limit: async ({ key }) => ({ success: key !== "/mcp busy" }),
      },
    };
    const call = async (session, method) => {
      const response = await apiHandler.fetch(
        new Request("https://relay.example/mcp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method }),
        }),
        env,
        { auth: { scope: ["vault:read"] }, props: { session } },
      );
      return response.json();
    };
    expect(await call("busy", "tools/call")).toMatchObject({
      result: {
        isError: true,
        content: [{ text: expect.stringContaining("not carried out") }],
      },
    });
    expect((await call("busy", "ping")).error.message).toContain("Wait");
    expect((await call("calm", "ping")).result).toEqual({});
  });
});

describe("the daily count", () => {
  const memory = (started) => {
    const values = new Map([["started", started]]);
    return {
      get: async (key) => values.get(key),
      put: async (key, value) => void values.set(key, value),
    };
  };
  const today = () => new Date().toISOString().slice(0, 10);

  it("starts again on a new day", async () => {
    const storage = memory({ day: "2020-01-01", count: 9 });
    expect((await countToday(storage, { max: 1 })).status).toBe(204);
    expect((await countToday(storage, { max: 1 })).status).toBe(503);
    expect(await storage.get("started")).toEqual({ day: today(), count: 1 });
  });

  it("lets nobody in without a usable cap", async () => {
    for (const max of [null, undefined, "many"])
      expect((await countToday(memory(), { max })).status).toBe(503);
  });
});

describe("asking Turnstile", () => {
  it("never uses the stand-in outside this machine, and treats silence as a no", async () => {
    const env = {
      ORIGIN: "https://mcp.example.org",
      APP_ORIGIN: app,
      TURNSTILE_SECRET_KEY: secret,
      TURNSTILE_VERIFY_URL: verifyUrl,
    };
    const before = asked.length;
    const real = globalThis.fetch;
    const urls = [];
    globalThis.fetch = async (url) => {
      urls.push(url);
      throw new Error("offline");
    };
    try {
      expect(await passesTurnstile(env, token(), "192.0.2.1")).toBe(false);
    } finally {
      globalThis.fetch = real;
    }
    expect(urls).toEqual([
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    ]);
    expect(asked).toHaveLength(before);
  });

  it("sends the secret, the token and the caller's address", async () => {
    const env = {
      ORIGIN: "http://127.0.0.1:1",
      APP_ORIGIN: app,
      TURNSTILE_SECRET_KEY: secret,
      TURNSTILE_VERIFY_URL: verifyUrl,
    };
    const value = token();
    expect(await passesTurnstile(env, value, "192.0.2.1")).toBe(true);
    expect(asked.at(-1)).toEqual({
      secret,
      response: value,
      remoteip: "192.0.2.1",
    });
    expect(await passesTurnstile(env, "x".repeat(2049), null)).toBe(false);
  });
});

describe("the app without a password", () => {
  /** What the page of the app ends up with, seen as a browser would. */
  async function connect(relay, turnstile) {
    const answers = [];
    const bridge = new ChatBridgeConnection({
      relayUrl: relay.base,
      source: {
        activeVaultId: () => "vault",
        findNotes: async () => [],
        connectionsOf: () => [],
        readNote: async () => null,
      },
      fetch: async (url, init) => {
        const response = await fetch(url, {
          ...init,
          headers: { origin: app },
        });
        answers.push(response.headers.get("access-control-allow-origin"));
        return response;
      },
      createSocket: () => ({ send() {}, close() {} }),
    });
    await bridge.start(async () => ({ turnstile }));
    const { pairingCode, endReason } = bridge.state;
    // Without this header a browser hides the answer, and so the reason.
    expect(answers).toEqual([app]);
    return { pairingCode, endReason };
  }

  it("connects with a token, and learns why it cannot", async () => {
    const [relay, closed] = await Promise.all([
      startRelay({ MAX_NEW_PER_DAY: "1" }),
      startRelay({ ACCEPT_NEW: "false" }),
    ]);
    try {
      const refused = await connect(relay, "made-up");
      expect(refused).toEqual({ pairingCode: null, endReason: "refused" });
      const first = await connect(relay, token());
      expect(first.pairingCode).toBeTruthy();
      expect(first.endReason).toBeNull();
      expect((await connect(relay, token())).endReason).toBe("full");
      expect((await connect(closed, token())).endReason).toBe("closed");
    } finally {
      await Promise.all([relay.stop(), closed.stop()]);
    }
  }, 60_000);
});
