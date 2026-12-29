// Checks a relay that runs, up to the point where a person must act. Connects
// nothing, and leaves one unused registration that expires. Usage: bun check-live.mjs <relay origin> <app origin>
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

const [relay, app] = process.argv.slice(2);
assert(relay && app, "Usage: bun check-live.mjs <relay origin> <app origin>");
const CALLBACK = "https://chatgpt.com/connector_platform_oauth_redirect";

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
const signInPage = (client) =>
  call(
    "/authorize?" +
      new URLSearchParams({
        client_id: client,
        redirect_uri: CALLBACK,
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
  "registers no client that is not ChatGPT": async () =>
    assert.equal((await register("https://example.com/callback")).status, 400),
  "shows ChatGPT a sign-in page that opens the app": async () => {
    const registered = await register(CALLBACK);
    assert.equal(registered.status, 201);
    const page = await signInPage((await registered.json()).client_id);
    assert.equal(page.status, 200);
    ticket = (await page.text()).split(app + "/#connect=")[1]?.split('"')[0];
    assert(ticket, "no link to the app");
  },
  "lets only the app answer, and only once": async () => {
    const request = { request: ticket };
    const elsewhere = await post("/request", request, "https://example.com");
    assert.equal(elsewhere.status, 403);
    const shown = await post("/request", request);
    assert.equal(shown.headers.get("access-control-allow-origin"), app);
    assert.equal((await shown.json()).client, "Live check");
    const { redirectTo } = await (await post("/decline", request)).json();
    const { searchParams } = new URL(redirectTo);
    assert.equal(searchParams.get("error"), "access_denied");
    assert.equal(searchParams.get("iss"), relay);
    assert.equal((await post("/decline", request)).status, 410);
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
