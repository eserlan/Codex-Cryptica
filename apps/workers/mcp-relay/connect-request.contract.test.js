import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
// Test only: proves the app's half and this Worker agree on a sign-in.
// fallow-ignore-next-line boundary-violation
import { ChatBridgeConnection, ConnectRequests } from "chat-bridge-engine";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { unstable_dev } from "wrangler";
import { ConnectRequest } from "./connect-request.js";
import { codeForm, offerApp } from "./consent.js";

const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const app = "https://app.example.org";
const password = randomBytes(32).toString("hex");
const file = (name) => fileURLToPath(new URL(name, import.meta.url));
let base;
let worker;
let client;

async function availablePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

// The real rate limits apply: at most ten calls to /authorize and /pair here.
beforeAll(async () => {
  const port = await availablePort();
  base = `http://127.0.0.1:${port}`;
  worker = await unstable_dev(file("index.js"), {
    config: file("wrangler.toml"),
    env: "staging",
    ip: "127.0.0.1",
    port,
    local: true,
    persist: false,
    logLevel: "error",
    vars: {
      ORIGIN: base,
      CALLBACK: callback,
      PILOT_SECRET: password,
      APP_ORIGIN: app,
    },
    experimental: { disableExperimentalWarning: true, testMode: true },
  });
  const registered = await fetch(base + "/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Chat <b>",
      redirect_uris: [callback],
      token_endpoint_auth_method: "none",
    }),
  });
  client = (await registered.json()).client_id;
}, 60_000);
afterAll(() => worker?.stop());

const as = (origin) => (url, init) =>
  fetch(url, { ...init, headers: { origin } });
const requestsFrom = (origin = app) =>
  new ConnectRequests({ relayUrl: base, fetch: as(origin) });

/** Opens the sign-in page the way ChatGPT does. */
async function signInPage() {
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    client_id: client,
    redirect_uri: callback,
    response_type: "code",
    scope: "vault:read vault:write",
    state: "their-state",
    resource: base + "/mcp",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  const response = await fetch(base + "/authorize?" + query);
  const html = await response.text();
  const ticket = html.match(/#connect=([^"]+)"/)[1];
  return {
    html,
    ticket,
    verifier,
    csp: response.headers.get("content-security-policy"),
  };
}

/** A CC tab that shares a vault, up to the point where it has a code. */
async function shareVault() {
  const bridge = new ChatBridgeConnection({
    relayUrl: base,
    source: {
      activeVaultId: () => "vault",
      list: () => [],
      read: async () => null,
    },
    commitNote: async () => "saved",
    fetch: as(app),
    createSocket: (url, protocols) =>
      new WebSocket(url, { protocols, headers: { origin: app } }),
  });
  await bridge.start(password);
  return bridge;
}

const exchange = (address, verifier) =>
  fetch(base + "/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client,
      redirect_uri: callback,
      code: new URL(address).searchParams.get("code"),
      code_verifier: verifier,
      resource: base + "/mcp",
    }),
  });

describe("allowing a sign-in from the app", () => {
  it("connects the vault without showing a code, and only once", async () => {
    const { ticket, verifier } = await signInPage();
    const requests = requestsFrom();
    const shown = await requests.show(ticket);
    expect(shown).toMatchObject({ ok: true, value: { client: "Chat <b>" } });
    expect(shown.value.expiresAt).toBeGreaterThan(Date.now());

    const bridge = await shareVault();
    const { pairingCode } = bridge.state;
    const approved = await requests.approve(ticket, pairingCode);
    expect(approved.ok).toBe(true);
    const address = new URL(approved.value);
    expect(address.origin + address.pathname).toBe(callback);
    expect(address.searchParams.get("state")).toBe("their-state");
    await vi.waitFor(() =>
      expect(bridge.state).toMatchObject({
        status: "paired",
        client: "Chat <b>",
        canWrite: true,
      }),
    );
    expect((await exchange(approved.value, verifier)).status).toBe(200);

    const expired = { ok: false, reason: "expired" };
    expect(await requests.show(ticket)).toEqual(expired);
    expect(await requests.approve(ticket, pairingCode)).toEqual(expired);
    expect(await requests.decline(ticket)).toEqual(expired);
    bridge.disconnect();
  });

  it("tells the client when the user says no", async () => {
    const { ticket } = await signInPage();
    const requests = requestsFrom();
    const declined = await requests.decline(ticket);
    expect(Object.fromEntries(new URL(declined.value).searchParams)).toEqual({
      error: "access_denied",
      state: "their-state",
      iss: base,
    });
    expect(await requests.approve(ticket, "x")).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("refuses a wrong code, and does not accept a second try", async () => {
    const { ticket } = await signInPage();
    const requests = requestsFrom();
    const wrong = crypto.randomUUID() + "." + "0".repeat(64);
    expect(await requests.approve(ticket, wrong)).toEqual({
      ok: false,
      reason: "refused",
    });
    expect((await requests.show(ticket)).ok).toBe(false);
  });

  it("answers the app only, and only for a real ticket", async () => {
    const { ticket } = await signInPage();
    for (const origin of ["https://example.org", base]) {
      const response = await as(origin)(base + "/request", {
        method: "POST",
        body: new URLSearchParams({ request: ticket }),
      });
      expect(response.status).toBe(403);
      expect(response.headers.has("access-control-allow-origin")).toBe(false);
      expect((await requestsFrom(origin).decline(ticket)).ok).toBe(false);
    }
    const [id] = ticket.split(".");
    for (const bad of ["", "nonsense", id + "." + "0".repeat(64)])
      expect(await requestsFrom().show(bad)).toEqual({
        ok: false,
        reason: "expired",
      });
    // None of that used it up, and a ticket is not a browser key either.
    const revoked = await as(app)(base + "/revoke", {
      method: "POST",
      body: new URLSearchParams({ key: ticket }),
    });
    expect(revoked.status).toBe(403);
    expect((await requestsFrom().show(ticket)).ok).toBe(true);
  });
});

describe("the sign-in page", () => {
  it("goes on only when the app sends the client's own address", async () => {
    const { html, ticket, csp } = await signInPage();
    expect(html).toContain(
      `<a class="main" target="_blank" rel="opener" href="${app}/#connect=${ticket}">`,
    );
    // The app comes first, and the code is folded away behind a question.
    expect(html).toMatch(/class="main".*<details><summary>.*name="code"/s);
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).not.toContain("<b>");
    const [, nonce, script] = html.match(
      /<script nonce="([^"]+)">(.*?)<\/script>/,
    );
    expect(csp).toContain(`script-src 'nonce-${nonce}'`);
    expect(csp).toContain(`style-src 'nonce-${nonce}'`);
    expect(html).toContain(`<style nonce="${nonce}">`);
    expect(csp).toContain("frame-ancestors 'none'");

    let listener;
    const replace = vi.fn();
    new Function("addEventListener", "location", script)(
      (_type, added) => (listener = added),
      { replace },
    );
    const good = callback + "?code=c";
    listener({ origin: "https://example.org", data: { codexConnect: good } });
    for (const data of [
      null,
      good,
      { codexConnect: 7 },
      { codexConnect: "javascript:alert(1)" },
      { codexConnect: "https://chatgpt.com.example.org/?code=c" },
    ])
      listener({ origin: app, data });
    expect(replace).not.toHaveBeenCalled();
    listener({ origin: app, data: { codexConnect: good } });
    expect(replace).toHaveBeenCalledExactlyOnceWith(good);
  });
});

describe("offering the app", () => {
  const offer = (answer, origin = app) =>
    offerApp(
      {
        APP_ORIGIN: origin,
        CALLBACK: callback,
        SESSIONS: { idFromName: (id) => id, get: () => ({ fetch: answer }) },
      },
      {},
      "Chat",
      "n",
    );

  it("leaves only the pairing code when the sign-in cannot be stored", async () => {
    const stored = async () => new Response(null, { status: 204 });
    expect(await offer(stored)).toContain(app + "/#connect=");
    expect(await offer(stored, "")).toBe("");
    expect(await offer(async () => new Response(null, { status: 500 }))).toBe(
      "",
    );
    const broken = async () => {
      throw new Error("object unavailable");
    };
    expect(await offer(broken)).toBe("");
    expect(codeForm(false)).toContain('name="code"');
    expect(codeForm(false)).not.toContain("<details>");
  });
});

describe("a stored sign-in", () => {
  function setup() {
    const stored = new Map();
    const request = new ConnectRequest({
      get: async (key) => stored.get(key),
      put: async (key, value) => void stored.set(key, value),
      deleteAll: async () => stored.clear(),
      setAlarm: async () => {},
      deleteAlarm: async () => {},
    });
    return { request, stored };
  }
  const details = { secret: "s", request: { state: "x" }, name: "Chat" };

  it("goes to the first of two answers that arrive together", async () => {
    const { request, stored } = setup();
    await request.open(details);
    const answers = await Promise.all([
      request.take({ secret: "s" }),
      request.take({ secret: "s" }),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 410]);
    expect(stored.size).toBe(0);
  });

  it("is gone after ten minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { request } = setup();
      await request.open(details);
      vi.advanceTimersByTime(10 * 60 * 1000);
      expect((await request.show({ secret: "s" })).status).toBe(410);
      expect((await request.take({ secret: "s" })).status).toBe(410);
    } finally {
      vi.useRealTimers();
    }
  });
});
