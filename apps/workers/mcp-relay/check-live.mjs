// Checks a relay that runs, up to the point where a person must act. Connects
// nothing, and leaves three unused registrations that expire. Usage: bun check-live.mjs <relay origin> <app origin>
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

const [relay, app] = process.argv.slice(2);
assert(relay && app, "Usage: bun check-live.mjs <relay origin> <app origin>");
const CALLBACKS = {
  ChatGPT: "https://chatgpt.com/connector_platform_oauth_redirect",
  Claude: "https://claude.ai/api/mcp/auth_callback",
  "Claude Code": "http://localhost:3118/callback",
};

const call = (path, init) =>
  fetch(relay + path, {
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
    ...init,
  });
const post = (path, fields, origin = app) =>
  call(path, {
    method: "POST",
    headers: { origin },
    body: new URLSearchParams(fields),
  });
const register = (callback) =>
  call("/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Live check",
      redirect_uris: [callback],
      token_endpoint_auth_method: "none",
    }),
  });
const signInPage = (client, callback) =>
  call(
    "/authorize?" +
      new URLSearchParams({
        client_id: client,
        redirect_uri: callback,
        response_type: "code",
        scope: "vault:read vault:write",
        state: "live-check",
        resource: relay + "/mcp",
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(randomBytes(32).toString("base64url"))
          .digest("base64url"),
      }),
  );

/** Goes as far as the link to the app, and returns its ticket. */
async function openSignIn(callback) {
  const registered = await register(callback);
  assert.equal(registered.status, 201);
  const { client_id: client } = await registered.json();
  const page = await signInPage(client, callback);
  assert.equal(page.status, 200);
  const ticket = (await page.text())
    .split(app + "/#connect=")[1]
    ?.split('"')[0];
  assert(ticket, "no link to the app");
  return ticket;
}
/** The app sees this name, whatever the client calls itself. */
async function nameOf(ticket) {
  const shown = await post("/request", { request: ticket });
  assert.equal(shown.headers.get("access-control-allow-origin"), app);
  return (await shown.json()).client;
}

let ticket;
const checks = {
  "is set up for this address": async () => {
    const found = await call("/.well-known/oauth-authorization-server");
    assert.equal(found.status, 200);
    const { issuer, registration_endpoint: endpoint } = await found.json();
    assert.equal(issuer, relay);
    assert.equal(endpoint, relay + "/register");
  },
  "asks a client without a token to sign in": async () =>
    assert.equal((await call("/mcp", { method: "POST" })).status, 401),
  "can wake the app, and answers no other site": async () => {
    const key = (origin) => call("/push-key", { headers: { origin } });
    assert.equal((await key(app)).status, 200);
    assert.equal((await key("https://example.com")).status, 404);
  },
  "starts no connection without proof": async () =>
    assert.equal((await post("/pair", { turnstile: "made-up" })).status, 403),
  "registers no unknown client": async () =>
    assert.equal((await register("https://example.com/callback")).status, 400),
  "shows ChatGPT a sign-in page that opens the app": async () => {
    ticket = await openSignIn(CALLBACKS.ChatGPT);
  },
  "lets only the app answer, and only once": async () => {
    const request = { request: ticket };
    const elsewhere = await post("/request", request, "https://example.com");
    assert.equal(elsewhere.status, 403);
    assert.equal(await nameOf(ticket), "ChatGPT");
    const { redirectTo } = await (await post("/decline", request)).json();
    const { searchParams } = new URL(redirectTo);
    assert.equal(searchParams.get("error"), "access_denied");
    assert.equal(searchParams.get("iss"), relay);
    assert.equal((await post("/decline", request)).status, 410);
  },
  // Fails where ALLOW_CLAUDE is off.
  "shows Claude a sign-in page under its own name": async () => {
    const claudeTicket = await openSignIn(CALLBACKS.Claude);
    assert.equal(await nameOf(claudeTicket), "Claude");
    await post("/decline", { request: claudeTicket });
  },
  "shows Claude Code one too": async () => {
    const codeTicket = await openSignIn(CALLBACKS["Claude Code"]);
    assert.equal(await nameOf(codeTicket), "Claude Code");
    await post("/decline", { request: codeTicket });
  },
};

for (const [name, check] of Object.entries(checks)) {
  try {
    await check();
    console.log("ok  ", name);
  } catch (error) {
    console.log("FAIL", name + ":", error.message);
    process.exitCode = 1;
  }
}
