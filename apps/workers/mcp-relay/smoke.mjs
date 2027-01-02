// Run only against the isolated local Worker. Never send test credentials to staging.
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { chromium } from "@playwright/test";
import { answerSignIn } from "./sign-in.harness.js";
const base = "http://127.0.0.1:8791";
const password = process.env.PILOT_SECRET;
assert(password?.length >= 32);
const redirect = "https://chatgpt.com/connector_platform_oauth_redirect";
const post = (path, body, headers = {}) =>
  fetch(base + path, { method: "POST", body, headers, redirect: "manual" });
const register = (url) =>
  post(
    "/register",
    JSON.stringify({
      client_name: "Pilot",
      redirect_uris: [url],
      token_endpoint_auth_method: "none",
    }),
    { "content-type": "application/json" },
  );
const challenge = await post("/mcp", "{}");
assert.equal(challenge.status, 401);
assert.match(challenge.headers.get("www-authenticate"), /resource_metadata/);
const discovery = await (
  await fetch(base + "/.well-known/oauth-authorization-server")
).json();
assert.equal(discovery.registration_endpoint, base + "/register");
assert(discovery.code_challenge_methods_supported.includes("S256"));
assert.equal((await fetch(base + "/connect")).status, 403);
assert.equal((await register("https://example.org/callback")).status, 400);
const registration = await register(redirect);
assert.equal(registration.status, 201);
const { client_id } = await registration.json();
const verifier = randomBytes(32).toString("base64url");
const params = new URLSearchParams({
  client_id,
  redirect_uri: redirect,
  response_type: "code",
  scope: "vault:read vault:write",
  state: "test-state",
  resource: base + "/mcp",
  code_challenge_method: "S256",
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
});
// The --var APP_ORIGIN that the README starts the local Worker with.
const app = "https://app.example.org";
const consent = (code, origin = app) =>
  answerSignIn({ base, path: "/authorize?" + params, app, code, origin });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
async function openFixture() {
  const page = await browser.newPage();
  await page.goto(base + "/fixture");
  await page.locator("input").fill(password);
  await page.locator("button").click();
  await page.getByText("Connected", { exact: true }).waitFor({ timeout: 5000 });
  return { page, code: await page.locator("code").textContent() };
}
try {
  const { page, code } = await openFixture();
  assert.equal((await consent("incorrect")).status, 403);
  assert.equal((await consent(code, "https://example.org")).status, 403);
  const res = await consent(code);
  assert.equal(res.status, 200);
  assert.equal((await consent(code)).status, 403);
  await page.getByText("Paired with ChatGPT").waitFor({ timeout: 5000 });
  const location = new URL(res.redirectTo);
  assert.equal(location.searchParams.get("state"), "test-state");
  const exchange = (code_verifier) =>
    post(
      "/token",
      new URLSearchParams({
        grant_type: "authorization_code",
        client_id,
        redirect_uri: redirect,
        code: location.searchParams.get("code"),
        code_verifier,
        resource: base + "/mcp",
      }),
    );
  const token = await exchange(verifier);
  assert.equal(token.status, 200);
  const { access_token } = await token.json();
  let seq = 0;
  async function rpc(method, params = {}) {
    const response = await post(
      "/mcp",
      JSON.stringify({ id: ++seq, jsonrpc: "2.0", method, params }),
      {
        authorization: "Bearer " + access_token,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
    );
    assert.equal(response.status, 200);
    return response.json();
  }
  assert.equal(
    (await rpc("initialize", { protocolVersion: "2025-03-26" })).result
      .protocolVersion,
    "2025-03-26",
  );
  assert.deepEqual(
    (await rpc("tools/list")).result.tools.map((t) => t.name),
    [
      "search_entities",
      "get_entity",
      "list_relationships",
      "get_entity_field",
      "list_labels",
      "list_entity_images",
      "get_image_transfer_status",
      "get_entity_image_preview",
      "export_entity_image",
      "list_entity_maps",
      "get_map_preview",
      "export_map_image",
      "audit_vault",
      "analyze_graph",
      "get_subgraph",
      "get_vault_context",
      "list_vaults",
      "get_active_vault",
      "switch_vault",
      "update_entity",
      "patch_entity_field",
      "update_entity_labels",
      "update_entity_aliases",
      "move_entity",
      "create_entity",
      "create_relationship",
      "update_relationship",
      "delete_relationship",
      "request_image_transfer",
      "add_entity_image",
      "update_entity_image",
      "detach_entity_image",
      "set_entity_map_image",
    ],
  );
  const call = async (name, args) =>
    await rpc("tools/call", { name, arguments: args });
  const read = () => call("get_entity", { id: "voice" });
  // A second tab is a separate session, so it changes nothing here.
  const second = await openFixture();
  assert.notEqual(second.code, code);
  const hit = await call("search_entities", { query: "Voice" });
  assert.match(hit.result.content[0].text, /Writing Voice/);
  const topic = await call("search_entities", {
    query: "writing voice humour",
  });
  assert.match(topic.result.content[0].text, /Writing Voice/);
  const miss = await call("search_entities", { query: "dragons" });
  assert.equal(miss.result.content[0].text, "[]");
  assert.match((await read()).result.content[0].text, /Humour/);
  assert((await call("get_entity", { id: "private" })).result.isError);
  assert((await call("get_entity", { id: "voice", vault: "other" })).error);
  assert((await call("update_entity", { id: "voice" })).error);
  assert((await call("update_entity_labels", { id: "voice" })).error);
  assert(
    (
      await call("update_entity_labels", {
        id: "voice",
        revision: "r",
        requestId: "q",
        add: ["Publishing"],
        remove: [" publishing "],
      })
    ).error,
  );
  assert((await call("update_entity_aliases", { id: "voice" })).error);
  assert(
    (
      await call("update_entity_aliases", {
        id: "voice",
        revision: "r",
        requestId: "q",
        add: ["The Shadow"],
        remove: ["  the  shadow "],
      })
    ).error,
  );
  assert(
    (
      await call("move_entity", {
        id: "voice",
        revision: "r",
        requestId: "q",
      })
    ).error,
  );
  assert(
    (
      await call("move_entity", {
        id: "voice",
        newParentId: "voice",
        revision: "r",
        requestId: "q",
      })
    ).error,
  );
  assert(
    (
      await call("move_entity", {
        id: "voice",
        newParentId: "Voice",
        revision: "r",
        requestId: "q",
      })
    ).error,
  );
  await page.close();
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert((await read()).result.isError);
} finally {
  await browser.close();
}
console.log("OAuth, MCP, relay and browser fixture checks passed");
