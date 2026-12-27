import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unstable_dev } from "wrangler";

// The Worker accepts plain HTTP on this one loopback origin only.
const base = "http://127.0.0.1:8791";
const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const password = randomBytes(32).toString("hex");
const file = (name) => fileURLToPath(new URL(name, import.meta.url));
const tabScript = readFileSync(file("fixture.txt"), "utf8");

let worker;
let token;
const sockets = [];

beforeAll(async () => {
  worker = await unstable_dev(file("index.js"), {
    config: file("wrangler.toml"),
    env: "staging",
    ip: "127.0.0.1",
    port: 8791,
    local: true,
    persist: false,
    logLevel: "error",
    vars: { ORIGIN: base, CALLBACK: callback, PILOT_SECRET: password },
    experimental: { disableExperimentalWarning: true, testMode: true },
  });
  token = await signIn();
}, 60_000);

afterAll(async () => {
  for (const socket of sockets) socket.close();
  await worker?.stop();
});

const post = (path, body, headers = {}) =>
  fetch(base + path, { method: "POST", body, headers, redirect: "manual" });
const submitPassword = (path, secret, origin = base) =>
  post(path, new URLSearchParams({ secret }), { origin });
const register = (redirect) =>
  post(
    "/register",
    JSON.stringify({
      client_name: "Test",
      redirect_uris: [redirect],
      token_endpoint_auth_method: "none",
    }),
    { "content-type": "application/json" },
  );

async function authorizePath(overrides = {}) {
  const { client_id } = await (await register(callback)).json();
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    client_id,
    redirect_uri: callback,
    response_type: "code",
    scope: "vault:read",
    state: "s",
    resource: base + "/mcp",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    ...overrides,
  });
  return { client_id, verifier, path: "/authorize?" + query };
}

async function signIn() {
  const { client_id, verifier, path } = await authorizePath();
  const consent = await submitPassword(path, password);
  const code = new URL(consent.headers.get("location")).searchParams.get(
    "code",
  );
  const response = await post(
    "/token",
    new URLSearchParams({
      grant_type: "authorization_code",
      client_id,
      redirect_uri: callback,
      code,
      code_verifier: verifier,
      resource: base + "/mcp",
    }),
  );
  return (await response.json()).access_token;
}

const mcp = (body, headers = {}) =>
  post("/mcp", JSON.stringify(body), {
    authorization: "Bearer " + token,
    "content-type": "application/json",
    ...headers,
  });
const rpc = async (method, params) =>
  (await mcp({ jsonrpc: "2.0", id: 1, method, params })).json();
const call = (name, args) => rpc("tools/call", { name, arguments: args });
const textOf = (reply) => reply.result.content[0].text;

/** Runs the real tab script with a real socket and an in-memory file. */
async function openTab() {
  const response = await submitPassword("/fixture", password);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  let stored = "";
  const handle = {
    createWritable: async () => ({
      write: async (value) => void (stored = value),
      close: async () => {},
    }),
    getFile: async () => ({ text: async () => stored }),
  };
  const output = {};
  const storage = {
    getDirectory: async () => ({ getFileHandle: async () => handle }),
  };
  class TabSocket extends WebSocket {
    constructor(path) {
      super(base.replace("http", "ws") + path, {
        headers: { cookie, origin: base },
      });
      sockets.push(this);
    }
  }
  new Function("document", "navigator", "WebSocket", tabScript)(
    { querySelector: () => output },
    { storage },
    TabSocket,
  );
  await expect
    .poll(() => output.textContent, { timeout: 5000 })
    .toMatch(/connected/i);
  return { cookie, status: output.textContent };
}

describe("sign-in", () => {
  it("issues a token for the exact callback, PKCE and password", () => {
    expect(token).toEqual(expect.any(String));
  });

  it("refuses a client with any other callback", async () => {
    expect((await register("https://example.org/callback")).status).toBe(400);
  });

  it("refuses a wrong password and a post from another site", async () => {
    const { path } = await authorizePath();
    expect((await submitPassword(path, "wrong")).status).toBe(403);
    expect(
      (await submitPassword(path, password, "https://example.org")).status,
    ).toBe(403);
    expect((await submitPassword("/fixture", "wrong")).status).toBe(403);
  });

  it("refuses a request without S256 or the read scope", async () => {
    for (const bad of [
      { code_challenge_method: "plain" },
      { scope: "vault:write" },
    ]) {
      const { path } = await authorizePath(bad);
      expect((await submitPassword(path, password)).status).toBe(403);
    }
  });
});

describe("/mcp", () => {
  it("refuses missing or invalid tokens and foreign origins", async () => {
    expect((await post("/mcp", "{}")).status).toBe(401);
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    expect((await mcp(ping, { authorization: "Bearer nope" })).status).toBe(
      401,
    );
    expect((await mcp(ping, { origin: "https://example.org" })).status).toBe(
      403,
    );
  });

  it("offers only the two read tools", async () => {
    const { result } = await rpc("tools/list");
    expect(result.tools.map((tool) => tool.name)).toEqual([
      "search_entities",
      "get_entity",
    ]);
    expect((await call("update_entity", { id: "voice" })).error.code).toBe(
      -32602,
    );
    expect((await rpc("resources/list")).error.code).toBe(-32601);
  });

  it("rejects extra, empty and oversized arguments", async () => {
    for (const args of [
      { id: "voice", vault: "other" },
      { id: " " },
      { id: "x".repeat(101) },
      undefined,
    ])
      expect((await call("get_entity", args)).error.code).toBe(-32602);
  });
});

// These run in order: the tab is closed, then open for the rest.
describe("the browser tab", () => {
  it("reports the note unavailable while no tab is open", async () => {
    expect((await call("get_entity", { id: "voice" })).result.isError).toBe(
      true,
    );
  });

  it("refuses a connection without a ticket", async () => {
    expect((await fetch(base + "/connect")).status).toBe(403);
  });

  it("reads and searches the note once a tab connects", async () => {
    const tab = await openTab();
    expect(tab.status).toBe("Connected");
    expect(textOf(await call("get_entity", { id: "voice" }))).toMatch(/Humour/);
    for (const query of ["Voice", "writing voice humour"])
      expect(textOf(await call("search_entities", { query }))).toMatch(
        /Writing Voice/,
      );
    expect(textOf(await call("search_entities", { query: "dragons" }))).toBe(
      "[]",
    );
    expect((await call("get_entity", { id: "private" })).result.isError).toBe(
      true,
    );
  });

  it("refuses a second tab", async () => {
    expect((await openTab()).status).toMatch(/^Disconnected/);
  });
});

// Last, because it uses up the minute's allowance for /register.
describe("rate limits", () => {
  it("stops a flood of sign-ups without blocking the other routes", async () => {
    // Over twice the limit, so a minute boundary mid-flood cannot hide it.
    const replies = await Promise.all(
      Array.from({ length: 25 }, () =>
        register("https://example.org/callback"),
      ),
    );
    const refused = replies.filter((reply) => reply.status === 429);
    expect(refused.length).toBeGreaterThan(0);
    expect(refused[0].headers.get("retry-after")).toBe("60");
    expect((await fetch(base + "/fixture")).status).toBe(200);
    expect((await rpc("tools/list")).result.tools).toHaveLength(2);
  });

  it("limits the two password pages as well", async () => {
    for (const path of ["/authorize", "/fixture"]) {
      const replies = await Promise.all(
        Array.from({ length: 25 }, () => submitPassword(path, "wrong")),
      );
      expect(replies.some((reply) => reply.status === 429)).toBe(true);
    }
  });
});
