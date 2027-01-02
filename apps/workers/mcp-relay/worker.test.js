import { apiHandler } from "./mcp.js";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
// Test only: proves the app's half and this Worker agree on the messages.
// fallow-ignore-next-line boundary-violation
import * as engine from "chat-bridge-engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unstable_dev } from "wrangler";
import { answerSignIn } from "./sign-in.harness.js";

const { answerInBackground, ChatBridgeConnection } = engine;
// The Worker accepts plain HTTP on this one loopback origin only.
let base;
const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const password = randomBytes(32).toString("hex");
const file = (name) => fileURLToPath(new URL(name, import.meta.url));
const tabScript = readFileSync(file("fixture.txt"), "utf8");

const app = "https://app.example.org";

// The real rate limits apply: at most ten requests to each limited path before
// the flood tests at the end.
let worker;
let client;
let paired;
let tab;
let token;
/** A second pairing, whose page never answers. The rate limit allows few. */
let sleeper;
const sockets = [];
const refreshTokens = new Map();
const pushKey = JSON.stringify(
  generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({
    format: "jwk",
  }),
);

// These tests make hundreds of tool calls on one connection. Past the real limit
// each would fail for that reason, which limits.contract.test.js covers.
const configFolder = mkdtempSync(join(tmpdir(), "cc-relay-"));
function roomyConfig() {
  const real = readFileSync(file("wrangler.toml"), "utf8");
  const roomy = real.replace("limit = 120", "limit = 100000");
  if (roomy === real) throw new Error("The tool limit has moved");
  const path = join(configFolder, "wrangler.toml");
  writeFileSync(path, roomy);
  return path;
}

async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  if (!address || typeof address === "string") {
    throw new Error(
      "Could not find an available loopback port for the worker test",
    );
  }
  return address.port;
}

beforeAll(async () => {
  const port = await availablePort();
  base = `http://127.0.0.1:${port}`;
  worker = await unstable_dev(file("index.js"), {
    config: roomyConfig(),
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
      PUSH_KEY: pushKey,
    },
    experimental: { disableExperimentalWarning: true, testMode: true },
  });
  client = await newClient("Test <b>");
  paired = await openPair();
  tab = await openTab(paired.browserKey, () => ({ text: "Vault A" }));
  token = await signIn(paired.pairingCode);
  sleeper = await openPair();
  sleeper.bearer = await signIn(sleeper.pairingCode);
}, 60_000);

afterAll(async () => {
  for (const socket of sockets) socket.close();
  await worker?.stop();
  rmSync(configFolder, { recursive: true, force: true });
});

const post = (path, body, headers = {}) =>
  fetch(base + path, { method: "POST", body, headers, redirect: "manual" });
const submit = (path, fields, origin = base) =>
  post(path, new URLSearchParams(fields), { origin });
const responseJson = async (response) => {
  if (!response.ok) {
    throw new Error(
      `${response.url} returned ${response.status}: ${await response.text()}`,
    );
  }
  return response.json();
};
const register = (redirect, name = "Test") =>
  post(
    "/register",
    JSON.stringify({
      client_name: name,
      redirect_uris: [redirect],
      token_endpoint_auth_method: "none",
    }),
    { "content-type": "application/json" },
  );
const newClient = async (name) =>
  (await responseJson(await register(callback, name))).client_id;
const openPair = async () =>
  responseJson(await submit("/pair", { secret: password }, app));

function authorizePath(overrides = {}) {
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    client_id: client,
    redirect_uri: callback,
    response_type: "code",
    scope: "vault:read vault:write",
    state: "s",
    resource: base + "/mcp",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    ...overrides,
  });
  return { verifier, path: "/authorize?" + query };
}

async function signIn(
  code,
  client_id = client,
  scope = "vault:read vault:write",
) {
  const { verifier, path } = authorizePath({ client_id, scope });
  const { redirectTo } = await answerSignIn({ base, path, app, code });
  const response = await post(
    "/token",
    new URLSearchParams({
      grant_type: "authorization_code",
      client_id,
      redirect_uri: callback,
      code: new URL(redirectTo).searchParams.get("code"),
      code_verifier: verifier,
      resource: base + "/mcp",
    }),
  );
  const { access_token, refresh_token } = await responseJson(response);
  refreshTokens.set(access_token, refresh_token);
  return access_token;
}

class TabSocket extends WebSocket {
  constructor(path, protocols, origin = base) {
    super(base.replace("http", "ws") + path, {
      protocols,
      headers: { origin },
    });
    sockets.push(this);
  }
}

/** A stand-in for the CC tab, answering reads with `reply`. */
function openTab(key, reply, origin = app) {
  return new Promise((resolve, reject) => {
    const socket = new TabSocket("/connect", ["cc-relay", key], origin);
    const states = [];
    let end;
    const ended = new Promise((done) => (end = done));
    socket.onerror = () => reject(new Error("refused"));
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === "state") {
        states.push(message);
        return resolve({ socket, states, ended });
      }
      if (message.type === "ended") return end(message.reason);
      const answer = reply(message);
      if (answer) socket.send(JSON.stringify({ id: message.id, ...answer }));
    };
  });
}

const mcp = (body, headers = {}, bearer = token) =>
  post("/mcp", JSON.stringify(body), {
    authorization: "Bearer " + bearer,
    "content-type": "application/json",
    ...headers,
  });
const rpc = async (method, params, bearer) =>
  (await mcp({ jsonrpc: "2.0", id: 1, method, params }, {}, bearer)).json();
const call = (name, args, bearer) =>
  rpc("tools/call", { name, arguments: args }, bearer);
const readNote = async (bearer) =>
  (await call("get_entity", { id: "voice" }, bearer)).result;
const textOf = (reply) => reply.result.content[0].text;

describe("pairing", () => {
  it("shares a session only with the app, and only for the password", async () => {
    const ok = await submit("/pair", { secret: password }, app);
    expect(ok.headers.get("access-control-allow-origin")).toBe(app);
    expect((await submit("/pair", { secret: "wrong" }, app)).status).toBe(403);
    const foreign = await submit(
      "/pair",
      { secret: password },
      "https://example.org",
    );
    expect(foreign.status).toBe(403);
    expect(foreign.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("tells the tab which client was paired, and until when", () => {
    expect(tab.states.map((state) => state.client)).toEqual([null, "ChatGPT"]);
    // Pairing starts the 30 days that each use begins again.
    const days = (tab.states[1].expiresAt - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
  });

  it("lets the client renew its own access", async () => {
    const response = await post(
      "/token",
      new URLSearchParams({
        grant_type: "refresh_token",
        client_id: client,
        refresh_token: refreshTokens.get(token),
        resource: base + "/mcp",
      }),
    );
    const { access_token } = await response.json();
    expect(access_token).not.toBe(token);
    expect((await readNote(access_token)).isError).toBeFalsy();
  });

  it("shows the client's own name safely on the consent page", async () => {
    const page = await (await fetch(base + authorizePath().path)).text();
    expect(page).toContain("wants to read and edit your vault");
    expect(page).toContain("Connect ChatGPT");
    expect(page).not.toContain("Test");
  });

  it("refuses a used code, and a code posted to the page itself", async () => {
    const { path } = authorizePath();
    const { pairingCode: code } = paired;
    // Another site is refused in connect-request.contract.test.js. Each call
    // counts towards the real rate limit.
    expect(await answerSignIn({ base, path, app, code })).toEqual({
      status: 403,
      redirectTo: null,
    });
    const { pairingCode } = await openPair();
    expect((await submit(path, { code: pairingCode })).status).toBe(403);
  });

  it("refuses other callbacks, plain PKCE and incomplete scopes", async () => {
    expect((await register("https://example.org/callback")).status).toBe(400);
    for (const bad of [
      { code_challenge_method: "plain" },
      { scope: "vault:read" },
    ])
      expect((await fetch(base + authorizePath(bad).path)).status).toBe(403);
  });
});

async function legacy(method, params) {
  const request = new Request(base + "/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return (
    await apiHandler.fetch(
      request,
      {},
      { auth: { scope: ["vault:read"] }, props: { session: "old" } },
    )
  ).json();
}

describe("/mcp", () => {
  it("keeps existing read grants read-only", async () => {
    expect(
      (await legacy("tools/list")).result.tools.map((t) => t.name),
    ).toEqual([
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
    ]);
    const deniedImg = await legacy("tools/call", {
      name: "add_entity_image",
      arguments: {
        entityId: "voice",
        transferId: "tr_1",
        expectedImageRevision: "a".repeat(64),
        requestId: "ro-img",
        role: "portrait",
      },
    });
    expect(deniedImg.error).toEqual({ code: -32602, message: "Unknown tool" });
    for (const [toolName, args] of [
      [
        "update_entity_image",
        {
          entityId: "voice",
          imageId: "img_1",
          expectedImageRevision: "a".repeat(64),
          requestId: "ro-upd",
          role: "portrait",
        },
      ],
      [
        "detach_entity_image",
        {
          entityId: "voice",
          imageId: "img_1",
          expectedImageRevision: "a".repeat(64),
          requestId: "ro-det",
        },
      ],
      [
        "set_entity_map_image",
        { entityId: "voice", imageId: "img_1", requestId: "ro-map" },
      ],
    ]) {
      const deniedManage = await legacy("tools/call", {
        name: toolName,
        arguments: args,
      });
      expect(deniedManage.error).toEqual({
        code: -32602,
        message: "Unknown tool",
      });
    }
    const denied = await legacy("tools/call", {
      name: "update_entity_labels",
      arguments: {
        id: "voice",
        revision: "rev-1",
        requestId: "ro-lbl",
        add: ["publishing"],
      },
    });
    expect(denied.error).toEqual({ code: -32602, message: "Unknown tool" });
    const deniedMove = await legacy("tools/call", {
      name: "move_entity",
      arguments: {
        id: "voice",
        newParentId: "ashford",
        revision: "rev-1",
        requestId: "ro-move",
      },
    });
    expect(deniedMove.error).toEqual({ code: -32602, message: "Unknown tool" });
  });
  it("requests both scopes in the challenge and resource metadata", async () => {
    const challenge = (await post("/mcp", "{}")).headers.get(
      "www-authenticate",
    );
    expect(challenge).toContain('scope="vault:read vault:write"');
    const url = challenge.match(/resource_metadata="([^"]+)"/)[1];
    expect((await (await fetch(url)).json()).scopes_supported).toEqual([
      "vault:read",
      "vault:write",
    ]);
  });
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

  it("offers every tool after consent", async () => {
    const { result } = await rpc("tools/list");
    expect(result.tools.map((tool) => tool.name)).toEqual([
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
    ]);
    // OpenAI's listing rules: all three hints on every tool, and destructive
    // for whatever can overwrite or remove something (#6647).
    // Claude's directory also wants a title on every tool (#6649).
    for (const { name, title, description, annotations } of result.tools) {
      expect(title, `${name} title`).toMatch(/^[A-Z]/);
      expect(description, name).toBeTruthy();
      for (const hint of ["readOnlyHint", "destructiveHint", "openWorldHint"])
        expect(annotations?.[hint], `${name} ${hint}`).toBeTypeOf("boolean");
    }
    // The review also asks why a tool wants each value, so each has to say it.
    for (const name of [
      "update_entity",
      "patch_entity_field",
      "update_entity_labels",
      "update_entity_aliases",
      "move_entity",
      "audit_vault",
      "analyze_graph",
      "get_subgraph",
    ]) {
      const { inputSchema } = result.tools.find((tool) => tool.name === name);
      for (const [input, schema] of Object.entries(inputSchema.properties))
        expect(schema.description, `${name} ${input}`).toBeTruthy();
    }
    const namesWith = (hint) =>
      result.tools.filter((t) => t.annotations[hint]).map((t) => t.name);
    const titles = result.tools.map((tool) => tool.title);
    expect(new Set(titles).size).toBe(titles.length);
    expect(namesWith("destructiveHint")).toEqual([
      "update_entity",
      "patch_entity_field",
      "update_entity_labels",
      "update_entity_aliases",
      "move_entity",
      "update_relationship",
      "delete_relationship",
      "add_entity_image",
      "update_entity_image",
      "detach_entity_image",
      "set_entity_map_image",
    ]);
    expect(namesWith("openWorldHint")).toEqual([]);
    const getTool = result.tools.find((tool) => tool.name === "get_entity");
    expect(getTool.description).toMatch(/parentId/i);
    const listImagesTool = result.tools.find(
      (tool) => tool.name === "list_entity_images",
    );
    expect(listImagesTool.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    });
    expect(listImagesTool.inputSchema.additionalProperties).toBe(false);
    expect(listImagesTool.inputSchema.required).toEqual(["id"]);
    expect(Object.keys(listImagesTool.inputSchema.properties)).toEqual([
      "id",
      "limit",
      "cursor",
    ]);
    const listLabelsTool = result.tools.find(
      (tool) => tool.name === "list_labels",
    );
    expect(listLabelsTool.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    });
    expect(listLabelsTool.inputSchema.additionalProperties).toBe(false);
    const searchTool = result.tools.find(
      (tool) => tool.name === "search_entities",
    );
    expect(searchTool.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    });
    expect(searchTool.inputSchema.additionalProperties).toBe(false);
    expect(Object.keys(searchTool.inputSchema.properties)).toEqual([
      "query",
      "labels",
      "labelMatch",
      "type",
      "limit",
      "cursor",
      "minConnections",
      "maxConnections",
      "connectionTypes",
      "connectedTo",
      "connectionDirection",
      "includeContainment",
      "includeConnectionCount",
      "countMode",
      "missingDescription",
      "missingSummary",
      "missingImage",
      "missingLabels",
      "incomplete",
      "draftPolicy",
    ]);
    const auditTool = result.tools.find((tool) => tool.name === "audit_vault");
    expect(auditTool.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(auditTool.inputSchema.additionalProperties).toBe(false);
    expect(Object.keys(auditTool.inputSchema.properties)).toEqual([
      "draftPolicy",
      "includeContainment",
      "countMode",
      "type",
      "labels",
      "labelMatch",
      "categories",
      "limit",
      "cursor",
    ]);
    const graphTool = result.tools.find(
      (tool) => tool.name === "analyze_graph",
    );
    expect(graphTool.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(graphTool.inputSchema.additionalProperties).toBe(false);
    expect(Object.keys(graphTool.inputSchema.properties)).toEqual([
      "draftPolicy",
      "includeContainment",
      "countMode",
      "sections",
      "limit",
      "cursor",
      "underconnectedMaxDegree",
      "componentSort",
      "includeIsolatedComponents",
      "reachabilityFrom",
    ]);
    const aliasesTool = result.tools.find(
      (tool) => tool.name === "update_entity_aliases",
    );
    expect(aliasesTool.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
    expect(aliasesTool.inputSchema.additionalProperties).toBe(false);
    expect(aliasesTool.inputSchema.required).toEqual(["id"]);
    expect(Object.keys(aliasesTool.inputSchema.properties)).toEqual([
      "id",
      "add",
      "remove",
      "vaultId",
    ]);
    const labelsTool = result.tools.find(
      (tool) => tool.name === "update_entity_labels",
    );
    expect(labelsTool.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
    expect(labelsTool.inputSchema.additionalProperties).toBe(false);
    expect(labelsTool.inputSchema.required).toEqual(["id"]);
    expect(Object.keys(labelsTool.inputSchema.properties)).toEqual([
      "id",
      "add",
      "remove",
      "vaultId",
    ]);
    expect(labelsTool.description).toMatch(/hidden.*revealed/i);
    expect(labelsTool.description).toMatch(/visibility.*hidden/i);
    const moveTool = result.tools.find((tool) => tool.name === "move_entity");
    expect(moveTool.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
    expect(moveTool.inputSchema.additionalProperties).toBe(false);
    expect(moveTool.inputSchema.required).toEqual(["id", "newParentId"]);
    expect(Object.keys(moveTool.inputSchema.properties)).toEqual([
      "id",
      "newParentId",
      "vaultId",
    ]);
    expect(moveTool.inputSchema.properties.newParentId.type).toEqual([
      "string",
      "null",
    ]);
    expect(
      result.tools.find((tool) => tool.name === "add_entity_image")
        ?.annotations,
    ).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
    expect(
      result.tools.find((tool) => tool.name === "update_entity_image")
        ?.annotations,
    ).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
    expect(
      result.tools.find((tool) => tool.name === "detach_entity_image")
        ?.annotations,
    ).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
    expect((await call("update_entity", { id: "voice" })).error.code).toBe(
      -32602,
    );
    expect(
      (await rpc("resources/list")).result.resources.map((r) => r.uri),
    ).toEqual(["ui://codex-cryptica/image-viewer.html"]);
    expect((await rpc("prompts/list")).error.code).toBe(-32601);
  });

  it("rejects extra, empty and oversized arguments", async () => {
    for (const args of [
      { id: "voice", vault: "other" },
      { id: " " },
      { id: "x".repeat(301) },
      undefined,
    ])
      expect((await call("get_entity", args)).error.code).toBe(-32602);

    for (const args of [
      {},
      undefined,
      null,
      [],
      { id: " " },
      { id: "x".repeat(301) },
      { id: "voice", vault: "other" },
      { id: "voice", limit: 0 },
      { id: "voice", limit: 51 },
      { id: "voice", limit: 1.5 },
      { id: "voice", limit: "10" },
      { id: "voice", cursor: "01" },
      { id: "voice", cursor: "-1" },
    ])
      expect((await call("list_entity_images", args)).error.code).toBe(-32602);

    for (const args of [
      { vault: "other" },
      { limit: 0 },
      { limit: 201 },
      { limit: 1.5 },
      { limit: "10" },
      { cursor: "-1" },
      { cursor: "01" },
      { cursor: "abc" },
      { cursor: "" },
      null,
      [],
      "invalid",
    ])
      expect((await call("list_labels", args)).error.code).toBe(-32602);

    await Promise.all(
      [
        {},
        undefined,
        null,
        [],
        { limit: 5 },
        { cursor: "0" },
        { labelMatch: "any" },
        { query: "king", labelMatch: "any" },
        { labels: [] },
        { labels: "npc" },
        { labels: [""] },
        { labels: ["bad\nlabel"] },
        { labels: ["x".repeat(65)] },
        { labels: Array.from({ length: 21 }, () => "a") },
        { labels: ["a"], labelMatch: "some" },
        { labelMatch: "some" },
        { type: "" },
        { type: "  " },
        { type: "a\nb" },
        { type: "x".repeat(65) },
        { limit: 0 },
        { limit: 51 },
        { limit: 1.5 },
        { limit: "10" },
        { cursor: "-1" },
        { cursor: "01" },
        { cursor: "abc" },
        { query: "x", vault: "other" },
        { query: "   " },
        { query: "x".repeat(301), labels: ["a"] },
        { includeConnectionCount: true },
        { draftPolicy: "exclude" },
        { draftPolicy: "include" },
        { draftPolicy: "all" },
        { includeContainment: true, includeConnectionCount: true },
        { minConnections: -1 },
        { minConnections: 100001 },
        { minConnections: 1.5 },
        { minConnections: "0" },
        { maxConnections: -1 },
        { maxConnections: 100001 },
        { maxConnections: 1.5 },
        { maxConnections: "0" },
        { minConnections: 5, maxConnections: 2 },
        { connectionTypes: [] },
        { connectionTypes: [""] },
        { connectionTypes: ["  "] },
        { connectionTypes: ["bad\ntype"] },
        { connectionTypes: ["x".repeat(65)] },
        { connectionTypes: Array.from({ length: 21 }, () => "a") },
        { connectionTypes: "ally" },
        { connectedTo: "" },
        { connectedTo: "   " },
        { connectedTo: "bad\nid" },
        { connectedTo: "x".repeat(301) },
        { connectedTo: 123 },
        { connectionDirection: "both" },
        { query: "king", connectionDirection: "incoming" },
        { minConnections: 1, connectionDirection: "sideways" },
        { query: "king", countMode: "neighbors" },
        { query: "king", includeConnectionCount: true, countMode: "nodes" },
        { query: "king", includeContainment: true },
        { missingDescription: "true" },
        { missingSummary: 1 },
        { missingImage: null },
        { missingLabels: "false" },
        { incomplete: 0 },
        { includeContainment: "yes", maxConnections: 0 },
        { includeConnectionCount: 1, maxConnections: 0 },
        { maxConnections: 0, visibility: "visible" },
        { maxConnections: 0, includeHiddenConnections: false },
        { maxConnections: 0, ignoreSelfLoops: true },
      ].map(async (args) => {
        expect((await call("search_entities", args)).error.code).toBe(-32602);
      }),
    );

    await Promise.all(
      [
        null,
        [],
        "invalid",
        { vault: "other" },
        { vaultId: "other" },
        { visibility: "visible" },
        { includeHiddenConnections: false },
        { ignoreSelfLoops: true },
        { draftPolicy: "all" },
        { includeContainment: "yes" },
        { countMode: "nodes" },
        { type: "" },
        { type: "   " },
        { type: "bad\ntype" },
        { type: "x".repeat(65) },
        { labels: [] },
        { labels: "npc" },
        { labels: [""] },
        { labels: ["bad\nlabel"] },
        { labels: ["x".repeat(65)] },
        { labels: Array.from({ length: 21 }, () => "a") },
        { labelMatch: "any" },
        { labels: ["a"], labelMatch: "some" },
        { categories: [] },
        { categories: "zeroConnections" },
        { categories: ["unknownCategory"] },
        { categories: ["zeroConnections", "zeroConnections"] },
        { limit: -1 },
        { limit: 51 },
        { limit: 1.5 },
        { limit: "10" },
        { cursor: "0" },
        { categories: ["zeroConnections", "unlabelled"], cursor: "0" },
        { categories: ["zeroConnections"], limit: 0, cursor: "0" },
        { categories: ["zeroConnections"], cursor: "01" },
        { categories: ["zeroConnections"], cursor: "-1" },
        { categories: ["zeroConnections"], cursor: "abc" },
        { categories: ["zeroConnections"], cursor: "v2:" },
      ].map(async (args) => {
        expect((await call("audit_vault", args)).error.code).toBe(-32602);
      }),
    );

    await Promise.all(
      [
        null,
        [],
        "invalid",
        { vault: "other" },
        { vaultId: "other" },
        { visibility: "visible" },
        { includeHiddenConnections: false },
        { ignoreSelfLoops: true },
        { draftPolicy: "all" },
        { includeContainment: "yes" },
        { countMode: "nodes" },
        { sections: [] },
        { sections: "orphans" },
        { sections: ["unknownSection"] },
        { sections: ["orphans", "orphans"] },
        { limit: 0 },
        { limit: 51 },
        { limit: 1.5 },
        { limit: "10" },
        { cursor: "0" },
        { sections: ["orphans", "hubs"], cursor: "0" },
        { sections: ["degreeDistribution"], cursor: "0" },
        { sections: ["directedStats"], cursor: "0" },
        { sections: ["orphans"], cursor: "01" },
        { sections: ["orphans"], cursor: "abc" },
        { underconnectedMaxDegree: 0 },
        { underconnectedMaxDegree: 100001 },
        { underconnectedMaxDegree: 1.5 },
        { sections: ["orphans"], underconnectedMaxDegree: 2 },
        { componentSort: "medium" },
        { sections: ["orphans"], componentSort: "smallest" },
        { includeIsolatedComponents: "true" },
        { sections: ["orphans"], includeIsolatedComponents: true },
        { reachabilityFrom: "" },
        { reachabilityFrom: "   " },
        { reachabilityFrom: "bad\nid" },
        { reachabilityFrom: "x".repeat(301) },
        { sections: ["orphans"], reachabilityFrom: "king" },
      ].map(async (args) => {
        expect((await call("analyze_graph", args)).error.code).toBe(-32602);
      }),
    );

    for (const args of [
      undefined,
      null,
      [],
      "invalid",
      {},
      { id: "voice", revision: "rev-1", requestId: "req-1" },
      {
        id: "voice",
        revision: "rev-1",
        requestId: "req-1",
        add: [],
        remove: [],
      },
      { id: " ", revision: "rev-1", requestId: "req-1", add: ["a"] },
      { id: " voice", revision: "rev-1", requestId: "req-1", add: ["a"] },
      { id: "voice\n", revision: "rev-1", requestId: "req-1", add: ["a"] },
      {
        id: "x".repeat(301),
        revision: "rev-1",
        requestId: "req-1",
        add: ["a"],
      },
      { id: "voice", revision: " ", requestId: "req-1", add: ["a"] },
      { id: "voice", revision: "rev-1", requestId: " ", add: ["a"] },
      {
        id: "voice",
        revision: "rev-1",
        requestId: "req-1",
        add: ["a"],
        vault: "other",
      },
      { id: "voice", revision: "rev-1", requestId: "req-1", add: "publishing" },
      {
        id: "voice",
        revision: "rev-1",
        requestId: "req-1",
        remove: "publishing",
      },
      { id: "voice", revision: "rev-1", requestId: "req-1", add: [123] },
      { id: "voice", revision: "rev-1", requestId: "req-1", add: [""] },
      { id: "voice", revision: "rev-1", requestId: "req-1", add: ["  "] },
      {
        id: "voice",
        revision: "rev-1",
        requestId: "req-1",
        add: ["bad\nlabel"],
      },
      {
        id: "voice",
        revision: "rev-1",
        requestId: "req-1",
        remove: ["bad\0label"],
      },
      {
        id: "voice",
        revision: "rev-1",
        requestId: "req-1",
        add: ["x".repeat(65)],
      },
      {
        id: "voice",
        revision: "rev-1",
        requestId: "req-1",
        add: Array.from({ length: 65 }, (_, i) => `l-${i}`),
      },
      {
        id: "voice",
        revision: "rev-1",
        requestId: "req-1",
        remove: Array.from({ length: 65 }, (_, i) => `l-${i}`),
      },
      {
        id: "voice",
        revision: "rev-1",
        requestId: "req-1",
        add: ["Publishing"],
        remove: [" publishing "],
      },
    ])
      expect((await call("update_entity_labels", args)).error.code).toBe(
        -32602,
      );

    for (const args of [
      undefined,
      null,
      [],
      "invalid",
      {},
      { id: "voice", revision: "rev-1", requestId: "req-1" },
      { newParentId: "ashford", revision: "rev-1", requestId: "req-1" },
      {
        id: "voice",
        newParentId: "ashford",
        revision: "rev-1",
        requestId: "req-1",
        vault: "other",
      },
      {
        id: " ",
        newParentId: "ashford",
        revision: "rev-1",
        requestId: "req-1",
      },
      {
        id: " voice",
        newParentId: "ashford",
        revision: "rev-1",
        requestId: "req-1",
      },
      {
        id: "voice\n",
        newParentId: "ashford",
        revision: "rev-1",
        requestId: "req-1",
      },
      {
        id: "voice\0",
        newParentId: "ashford",
        revision: "rev-1",
        requestId: "req-1",
      },
      {
        id: "x".repeat(301),
        newParentId: "ashford",
        revision: "rev-1",
        requestId: "req-1",
      },
      {
        id: "voice",
        newParentId: "ashford",
        revision: " ",
        requestId: "req-1",
      },
      {
        id: "voice",
        newParentId: "ashford",
        revision: "rev-1",
        requestId: " ",
      },
      { id: "voice", newParentId: 123, revision: "rev-1", requestId: "req-1" },
      { id: "voice", newParentId: "", revision: "rev-1", requestId: "req-1" },
      { id: "voice", newParentId: " ", revision: "rev-1", requestId: "req-1" },
      {
        id: "voice",
        newParentId: "Ashford",
        revision: "rev-1",
        requestId: "req-1",
      },
      {
        id: "voice",
        newParentId: "ash ford",
        revision: "rev-1",
        requestId: "req-1",
      },
      {
        id: "voice",
        newParentId: " ashford",
        revision: "rev-1",
        requestId: "req-1",
      },
      {
        id: "voice",
        newParentId: "ashford\n",
        revision: "rev-1",
        requestId: "req-1",
      },
      {
        id: "voice",
        newParentId: "ashford\0",
        revision: "rev-1",
        requestId: "req-1",
      },
      {
        id: "voice",
        newParentId: "x".repeat(301),
        revision: "rev-1",
        requestId: "req-1",
      },
      {
        id: "voice",
        newParentId: "voice",
        revision: "rev-1",
        requestId: "req-1",
      },
      {
        id: "Voice",
        newParentId: "voice",
        revision: "rev-1",
        requestId: "req-1",
      },
    ])
      expect((await call("move_entity", args)).error.code).toBe(-32602);
  }, 20_000);
});

describe("the browser tab", () => {
  it("answers through its own session only", async () => {
    const other = await openPair();
    let reply = "Vault B";
    const unpaired = await openTab(other.browserKey, () => ({ text: reply }));
    expect(textOf({ result: await readNote() })).toBe("Vault A");

    const otherToken = await signIn(other.pairingCode);
    expect(textOf({ result: await readNote(otherToken) })).toBe("Vault B");
    expect(textOf({ result: await readNote() })).toBe("Vault A");

    // An empty answer is an error, never an entry without any text.
    for (reply of ["{}", ""]) {
      const empty = await readNote(otherToken);
      expect(empty.isError).toBe(true);
      expect(empty.content[0].text).toMatch(/empty answer/);
    }

    // A request held for the other vault must never reach this one's tab.
    unpaired.socket.close();
    const held = readNote(otherToken);
    await openTab(other.browserKey, () => ({ text: "Vault B again" }));
    expect(textOf({ result: await held })).toBe("Vault B again");
    expect(textOf({ result: await readNote() })).toBe("Vault A");
  });

  it("refuses a pairing code and a foreign origin", async () => {
    const reply = () => null;
    for (const [key, origin] of [
      [paired.pairingCode, app],
      [paired.browserKey, "https://example.org"],
      ["nonsense", app],
    ])
      await expect(openTab(key, reply, origin)).rejects.toThrow("refused");
  });

  it("runs the synthetic page from password to answer", async () => {
    const wrong = await submit("/fixture", { secret: "wrong" });
    expect(wrong.status).toBe(403);
    const html = await (await submit("/fixture", { secret: password })).text();
    const key = /BROWSER_KEY="([^"]+)"/.exec(html)[1];
    const code = /<code>([^<]+)</.exec(html)[1];
    let stored = "";
    const handle = {
      createWritable: async () => ({
        write: async (value) => void (stored = value),
        close: async () => {},
      }),
      getFile: async () => ({ text: async () => stored }),
    };
    const storage = {
      getDirectory: async () => ({ getFileHandle: async () => handle }),
    };
    const output = {};
    new Function(
      "document",
      "navigator",
      "WebSocket",
      "BROWSER_KEY",
      tabScript,
    )({ querySelector: () => output }, { storage }, TabSocket, key);
    await expect.poll(() => output.textContent).toBe("Connected");
    const bearer = await signIn(code);
    await expect.poll(() => output.textContent).toBe("Paired with ChatGPT");

    expect(textOf({ result: await readNote(bearer) })).toMatch(/Humour/);
    const find = async (query) =>
      textOf(await call("search_entities", { query }, bearer));
    expect(await find("writing voice humour")).toMatch(/Writing Voice/);
    expect(await find("dragons")).toBe("[]");
    const hidden = await call("get_entity", { id: "private" }, bearer);
    expect(hidden.result.isError).toBe(true);
  });

  it("carries the app's own sharing rules end to end", async () => {
    let vault = "vault-a";
    let live;
    let saved;
    const entry = (id, content, lore = "", labels = undefined, extra = {}) =>
      engine.toSharedNote(
        {
          id,
          title: id,
          type: "note",
          aliases: [],
          ...(labels ? { labels } : {}),
          ...extra,
        },
        { content, lore },
        false,
      );
    const kingExtra = {
      type: "note",
      image: "images/king_ext.webp",
      images: [
        {
          id: "img_ext",
          image: "images/king_ext.webp",
          role: "exterior",
          label: "Keep exterior",
          visibility: "visible",
          createdAt: 10,
          updatedAt: 20,
        },
        {
          id: "img_fp1",
          image: "images/king_fp1.webp",
          role: "floorplan",
          label: "Ground floor",
          visibility: "visible",
          createdAt: 11,
          updatedAt: 21,
        },
        {
          id: "img_handout",
          image: "images/king_handout.webp",
          role: "handout",
          label: "Secret Ledger",
          visibility: "hidden",
          provenance: {
            kind: "generated",
            generator: "gemini",
            internalNotes: "Secret prompt",
          },
          createdAt: 12,
          updatedAt: 22,
        },
      ],
    };
    const rawEntries = {
      guide: { id: "guide", title: "guide", type: "note" },
      king: { id: "king", title: "king", ...kingExtra },
    };
    const notes = {
      guide: entry("guide", "Tone. ".repeat(6000)),
      king: entry(
        "king",
        "Nothing to see.",
        "He poisoned his brother.",
        ["Royalty", "royalty"],
        kingExtra,
      ),
    };
    const created = [];
    const transfers = new engine.InMemoryTransferSessionStore();
    const bridge = new ChatBridgeConnection({
      createRecord: async (cmd, current) => {
        if (!current()) return { status: "unavailable" };
        created.push(cmd);
        if (cmd.name === "create_entity") {
          const id = cmd.title.toLowerCase();
          rawEntries[id] = { id, title: id, type: "note" };
          notes[id] = entry(
            id,
            cmd.content ?? "",
            cmd.gmOnlyLore ?? "",
            cmd.labels,
          );
          return { status: "saved", id };
        }
        return { status: "saved", id: cmd.sourceId };
      },
      commitNote: async (before, edit, current) => {
        if (!current() || before.id !== "king") return "conflict";
        if (edit.field === "title" && edit.preserveOldTitleAsAlias) {
          const planned = engine.planTitleRenameAliases(
            before,
            edit.body,
            true,
          );
          if (!planned.ok) return "invalid";
          notes.king.aliases = planned.aliases;
        }
        notes.king[edit.field === "title" ? "title" : "lore"] = edit.body;
        return "saved";
      },
      relayUrl: base,
      source: {
        activeVaultId: () => vault,
        findNotes: async () => Object.keys(notes),
        readNote: async (id) => notes[id] ?? null,
        readEntityImages: async (id) =>
          rawEntries[id]
            ? engine.toEntityImageDiscoverySource(rawEntries[id], false)
            : null,
        connectionsOf: (id) =>
          id === "king"
            ? [
                {
                  ...notes.guide,
                  direction: "to",
                  relation: "neutral",
                  hidden: true,
                },
              ]
            : [],
        listLabels: async () => engine.aggregateLabels(Object.values(notes)),
        listNotes: async () =>
          Object.values(notes).map((note) => ({
            id: note.id,
            title: note.title,
            type: note.type,
            labels: note.labels ?? [],
            hidden: note.hidden,
          })),
      },
      transfers,
      appOrigin: app,
      fetch: (url, init) => fetch(url, { ...init, headers: { origin: app } }),
      createSocket: (_url, protocols) =>
        (live = new TabSocket("/connect", protocols, app)),
      remember: (share) => (saved = share),
    });
    await bridge.start(async () => ({ secret: password }));
    await expect.poll(() => bridge.state.status).toBe("waiting-for-client");
    const bearer = await signIn(
      bridge.state.pairingCode,
      client,
      "vault:read vault:write",
    );
    await expect.poll(() => bridge.state.client).toBe("ChatGPT");

    const found = await call("search_entities", { query: "tone" }, bearer);
    expect(JSON.parse(textOf(found))).toMatchObject([
      { id: "guide", labels: [] },
    ]);
    expect(
      JSON.parse(
        textOf(
          await call(
            "search_entities",
            { query: "", labels: ["Royalty"] },
            bearer,
          ),
        ),
      ),
    ).toEqual({
      results: [
        {
          id: "king",
          title: "king",
          type: "note",
          aliases: [],
          labels: ["royalty"],
          excerpt: "Nothing to see.",
        },
      ],
      truncated: false,
    });
    expect(
      JSON.parse(
        textOf(
          await call(
            "search_entities",
            {
              query: "poisoned",
              labels: ["royalty", "unknown"],
              labelMatch: "any",
              type: "note",
            },
            bearer,
          ),
        ),
      ),
    ).toEqual({
      results: [
        {
          id: "king",
          title: "king",
          type: "note",
          aliases: [],
          labels: ["royalty"],
          gmOnlyExcerpt: "He poisoned his brother.",
        },
      ],
      truncated: false,
    });
    expect(
      JSON.parse(
        textOf(await call("search_entities", { labels: ["unknown"] }, bearer)),
      ),
    ).toEqual({ results: [], truncated: false });
    const guidePage1 = JSON.parse(
      textOf(await call("search_entities", { type: "note", limit: 1 }, bearer)),
    );
    expect(guidePage1).toMatchObject({
      results: [{ id: "guide" }],
      truncated: true,
      nextCursor: "1",
    });
    const guidePage2 = JSON.parse(
      textOf(
        await call(
          "search_entities",
          { type: "note", limit: 1, cursor: guidePage1.nextCursor },
          bearer,
        ),
      ),
    );
    expect(guidePage2).toMatchObject({
      results: [{ id: "king" }],
      truncated: false,
    });
    const guide = await call("get_entity", { id: "guide" }, bearer);
    expect(JSON.parse(textOf(guide))).toMatchObject({
      truncated: true,
      labels: [],
      hasImage: false,
      imageCount: 0,
    });
    const king = await call("get_entity", { id: "king" }, bearer);
    expect(JSON.parse(textOf(king))).toMatchObject({
      text: "Nothing to see.",
      gmOnlyLore: "He poisoned his brother.",
      labels: ["royalty"],
      hasImage: true,
      imageCount: 3,
      hiddenImageCount: 1,
      connections: [
        { id: "guide", relation: "neutral", hiddenFromPlayers: true },
      ],
    });
    const imgPage1Raw = textOf(
      await call("list_entity_images", { id: "king", limit: 2 }, bearer),
    );
    const imgPage1 = JSON.parse(imgPage1Raw);
    expect(imgPage1).toMatchObject({
      entityId: "king",
      total: 3,
      truncated: true,
      nextCursor: "2",
      primaryImageId: "img_ext",
    });
    expect(imgPage1.images.map((i) => i.id)).toEqual(["img_ext", "img_fp1"]);
    const imgPage2Raw = textOf(
      await call(
        "list_entity_images",
        { id: "king", limit: 2, cursor: imgPage1.nextCursor },
        bearer,
      ),
    );
    const imgPage2 = JSON.parse(imgPage2Raw);
    expect(imgPage2).toMatchObject({
      entityId: "king",
      imageRevision: imgPage1.imageRevision,
      total: 3,
      truncated: false,
    });
    expect(imgPage2.images).toEqual([
      expect.objectContaining({
        id: "img_handout",
        role: "handout",
        visibility: "hidden",
        hiddenFromPlayers: true,
        provenance: { kind: "generated", generator: "gemini" },
      }),
    ]);
    expect(imgPage1Raw + imgPage2Raw).not.toContain("images/king_");
    expect(imgPage2Raw).not.toContain("Secret prompt");
    expect(
      (await call("list_entity_images", { id: "missing" }, bearer)).result
        .isError,
    ).toBe(true);
    // ChatGPT shows an answer with a field of this name as {} (#6516).
    expect(JSON.parse(textOf(king))).not.toHaveProperty("content");
    const listedLabels = await call("list_labels", {}, bearer);
    expect(JSON.parse(textOf(listedLabels))).toEqual({
      labels: [{ label: "royalty", count: 1 }],
      truncated: false,
    });
    expect(
      JSON.parse(textOf(await call("list_labels", undefined, bearer))),
    ).toEqual({
      labels: [{ label: "royalty", count: 1 }],
      truncated: false,
    });
    const missing = await call("get_entity", { id: "missing" }, bearer);
    expect(textOf(missing)).toMatch(/No entry/);

    const fgAuditRaw = textOf(
      await call(
        "audit_vault",
        { categories: ["missingImages", "unlabelled"], limit: 10 },
        bearer,
      ),
    );
    const fgAudit = JSON.parse(fgAuditRaw);
    expect(fgAudit).toMatchObject({
      draftPolicy: "exclude",
      includeContainment: false,
      countMode: "edges",
      snapshotEntityCount: 2,
      scopedEntityCount: 2,
      counts: {
        totalEntities: 2,
        missingImages: 2,
        missingDescriptions: 0,
        unlabelled: 1,
      },
      truncated: false,
    });
    expect(fgAudit.findings.missingImages.items.map((i) => i.id)).toEqual([
      "guide",
      "king",
    ]);
    expect(fgAuditRaw).not.toContain("He poisoned his brother");
    expect(fgAuditRaw).not.toContain("Nothing to see");
    expect(fgAuditRaw).not.toContain("images/king_");

    const fgGraphRaw = textOf(
      await call(
        "analyze_graph",
        { sections: ["orphans", "degreeDistribution"], limit: 10 },
        bearer,
      ),
    );
    const fgGraph = JSON.parse(fgGraphRaw);
    expect(fgGraph).toMatchObject({
      snapshotEntityCount: 2,
      edgeCount: 0,
      truncated: false,
      orphans: { total: 2, returned: 2, truncated: false },
    });
    expect(fgGraphRaw).not.toContain("He poisoned his brother");
    expect(fgGraphRaw).not.toContain("images/king_");

    expect(
      (await rpc("tools/list", {}, bearer)).result.tools.map((t) => t.name),
    ).toContain("update_entity");
    const edit = {
      id: "king",
      field: "gmOnlyLore",
      requestId: "req",
      revision: JSON.parse(textOf(king)).revision,
      body: "Canon",
    };
    expect(edit.revision).toBeTruthy();
    expect(
      (await legacy("tools/call", { name: "update_entity", arguments: edit }))
        .error,
    ).toBeTruthy();
    expect(
      (await call("update_entity", { ...edit, field: "labels" }, bearer)).error,
    ).toBeTruthy();
    expect(textOf(await call("update_entity", edit, bearer))).toContain(
      "saved",
    );
    expect(notes.king.lore).toBe("Canon");
    expect(notes.king.content).toBe("Nothing to see.");
    const after = await call("get_entity", { id: "king" }, bearer);
    expect(JSON.parse(textOf(after))).toMatchObject({
      text: "Nothing to see.",
      gmOnlyLore: "Canon",
    });
    const stale = { ...edit, requestId: "again", body: "Stale" };
    expect(textOf(await call("update_entity", stale, bearer))).toContain(
      "conflict",
    );
    expect(notes.king.lore).toBe("Canon");
    const rename = {
      ...edit,
      field: "title",
      requestId: "rename",
      revision: JSON.parse(textOf(after)).revision,
      body: "Agatha Whitcombe",
    };
    const renaming = { name: "update_entity", arguments: rename };
    expect((await legacy("tools/call", renaming)).error).toBeTruthy();
    for (const body of ["", " ", "Two\nlines", "x".repeat(181)])
      expect(
        (await call("update_entity", { ...rename, body }, bearer)).error,
      ).toBeTruthy();
    expect(notes.king.title).toBe("king");
    expect(textOf(await call("update_entity", rename, bearer))).toContain(
      "saved",
    );
    const renamed = await call("get_entity", { id: "king" }, bearer);
    expect(JSON.parse(textOf(renamed))).toMatchObject({
      id: "king",
      title: "Agatha Whitcombe",
      text: "Nothing to see.",
      gmOnlyLore: "Canon",
    });
    expect(
      textOf(await call("search_entities", { query: "agatha" }, bearer)),
    ).toContain("Agatha Whitcombe");

    // preserveOldTitleAsAlias validation & backward compatibility (#6750)
    const updateToolDef = (
      await rpc("tools/list", {}, bearer)
    ).result.tools.find((t) => t.name === "update_entity");
    expect(
      updateToolDef.inputSchema.properties.preserveOldTitleAsAlias,
    ).toMatchObject({
      type: "boolean",
    });
    expect(updateToolDef.description).toContain("preserveOldTitleAsAlias");

    // Reject preserveOldTitleAsAlias on non-title fields and non-boolean values
    for (const bad of [
      { ...edit, preserveOldTitleAsAlias: true },
      { ...edit, preserveOldTitleAsAlias: false },
      { ...rename, preserveOldTitleAsAlias: "true" },
      { ...rename, preserveOldTitleAsAlias: 1 },
      { ...rename, preserveOldTitleAsAlias: null },
    ]) {
      expect((await call("update_entity", bad, bearer)).error?.code).toBe(
        -32602,
      );
    }

    // Rename with preserveOldTitleAsAlias: true preserves previous title as alias
    const renameKeep = {
      id: "king",
      field: "title",
      requestId: "rename-keep",
      revision: JSON.parse(textOf(renamed)).revision,
      body: "Agatha Marchbank",
      preserveOldTitleAsAlias: true,
    };
    expect(textOf(await call("update_entity", renameKeep, bearer))).toContain(
      "saved",
    );
    const afterKeep = await call("get_entity", { id: "king" }, bearer);
    expect(JSON.parse(textOf(afterKeep))).toMatchObject({
      id: "king",
      title: "Agatha Marchbank",
      aliases: ["Agatha Whitcombe"],
      text: "Nothing to see.",
      gmOnlyLore: "Canon",
    });
    const aliasSearch = JSON.parse(
      textOf(
        await call("search_entities", { query: "Agatha Whitcombe" }, bearer),
      ),
    );
    const aliasHits = Array.isArray(aliasSearch)
      ? aliasSearch
      : (aliasSearch.matches ?? aliasSearch.results ?? aliasSearch.entries);
    expect(aliasHits[0]).toMatchObject({
      id: "king",
      matchedBy: "alias",
      matchedAlias: "Agatha Whitcombe",
    });

    // Idempotent replay with same requestId succeeds; flipping flag conflicts
    expect(textOf(await call("update_entity", renameKeep, bearer))).toContain(
      "saved",
    );
    expect(
      textOf(
        await call(
          "update_entity",
          { ...renameKeep, preserveOldTitleAsAlias: false },
          bearer,
        ),
      ),
    ).toContain("conflict");

    // preserveOldTitleAsAlias: false omits flag and leaves aliases unchanged
    const renamePlain = {
      id: "king",
      field: "title",
      requestId: "rename-plain",
      revision: JSON.parse(textOf(afterKeep)).revision,
      body: "Agatha Thorne",
      preserveOldTitleAsAlias: false,
    };
    expect(textOf(await call("update_entity", renamePlain, bearer))).toContain(
      "saved",
    );
    const afterPlain = await call("get_entity", { id: "king" }, bearer);
    expect(JSON.parse(textOf(afterPlain))).toMatchObject({
      id: "king",
      title: "Agatha Thorne",
      aliases: ["Agatha Whitcombe"],
    });
    const args = {
      title: "Market",
      requestId: "new",
      content: "Plan",
      gmOnlyLore: "Budget",
    };
    const rel = {
      sourceId: "market",
      targetId: "king",
      relation: "related_to",
      requestId: "link",
    };
    for (const [name, input] of [
      ["create_entity", args],
      ["create_relationship", rel],
    ]) {
      expect(
        (await legacy("tools/call", { name, arguments: input })).error,
      ).toBeTruthy();
      expect(
        (await call(name, { ...input, vault: "foreign" }, bearer)).error,
      ).toBeTruthy();
      const responses = await Promise.all([
        call(name, input, bearer),
        call(name, input, bearer),
      ]);
      for (const response of responses) {
        expect(response.result.isError).toBe(false);
        expect(JSON.parse(textOf(response))).toEqual({
          status: "saved",
          id: "market",
        });
      }
    }
    expect(created).toEqual([
      { ...args, name: "create_entity" },
      { ...rel, name: "create_relationship" },
    ]);
    expect(
      JSON.parse(textOf(await call("get_entity", { id: "market" }, bearer))),
    ).toMatchObject({ text: "Plan", gmOnlyLore: "Budget" });

    // Cross-layer #6593 image transfer contract test through live Worker -> Relay -> ChatBridgeConnection
    expect(
      (
        await legacy("tools/call", {
          name: "request_image_transfer",
          arguments: { requestId: "ro-img", entityId: "king", intent: "add" },
        })
      ).error,
    ).toEqual({ code: -32602, message: "Unknown tool" });
    expect(
      (
        await call(
          "request_image_transfer",
          {
            requestId: "bad-add",
            entityId: "king",
            intent: "add",
            targetImageId: "img_1",
          },
          bearer,
        )
      ).error.code,
    ).toBe(-32602);
    const transferRes = await call(
      "request_image_transfer",
      {
        requestId: "img-req-1",
        entityId: "king",
        intent: "add",
        roleHint: "portrait",
        labelHint: "Royal portrait",
      },
      bearer,
    );
    expect(transferRes.result.isError).toBe(false);
    const transferReply = JSON.parse(textOf(transferRes));
    expect(transferReply).toMatchObject({
      status: "saved",
      transferState: "awaiting_upload",
      entityId: "king",
      maxInputBytes: 10 * 1024 * 1024,
      maxStoredBytes: 5 * 1024 * 1024,
      maxPixels: 25_000_000,
    });
    expect(transferReply).not.toHaveProperty("content");

    // Validate PNG locally via binary intake validator -> ready status read back over MCP
    const png = new Uint8Array(32);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const pngView = new DataView(png.buffer);
    pngView.setUint32(8, 13, false);
    png.set([0x49, 0x48, 0x44, 0x52], 12);
    pngView.setUint32(16, 1024, false);
    pngView.setUint32(20, 768, false);
    const submitted = await engine.submitTransferBytes(
      transfers,
      transferReply.transferId,
      png,
    );
    expect(submitted.ok).toBe(true);

    const statusRes = await call(
      "get_image_transfer_status",
      { transferId: transferReply.transferId },
      bearer,
    );
    const statusReply = JSON.parse(textOf(statusRes));
    expect(statusReply).toMatchObject({
      transferId: transferReply.transferId,
      transferState: "ready",
      entityId: "king",
      intent: "add",
      asset: {
        mimeType: "image/png",
        bytes: 32,
        width: 1024,
        height: 768,
      },
    });
    expect(statusReply.asset.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(statusReply).not.toHaveProperty("content");

    // Spoofed SVG fails validation and marks transfer failed
    const svgReq = JSON.parse(
      textOf(
        await call(
          "request_image_transfer",
          { requestId: "img-req-svg", entityId: "king", intent: "add" },
          bearer,
        ),
      ),
    );
    await engine.submitTransferBytes(
      transfers,
      svgReq.transferId,
      new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"),
    );
    const failedStatus = JSON.parse(
      textOf(
        await call(
          "get_image_transfer_status",
          { transferId: svgReq.transferId },
          bearer,
        ),
      ),
    );
    expect(failedStatus).toMatchObject({
      transferId: svgReq.transferId,
      transferState: "failed",
      errorCode: "unsupported_mime",
    });

    const readGuide = async () =>
      textOf(await call("get_entity", { id: "guide" }, bearer));
    // A frozen tab gets only the probe, and the write once it has thawed.
    const thaw = live.onmessage;
    const queued = [];
    live.onmessage = (event) => queued.push(event);
    const frozen = call(
      "create_entity",
      { title: "Harbour", requestId: "frozen" },
      bearer,
    );
    await expect.poll(() => queued.length).toBe(1);
    expect(queued[0].data).not.toContain("Harbour");
    live.onmessage = thaw;
    queued.forEach((event) => thaw(event));
    expect(textOf(await frozen)).toContain("saved");

    // Requests made while the tab reconnects wait for its new socket.
    const fresh = await call("get_entity", { id: "king" }, bearer);
    const late = {
      ...edit,
      requestId: "late",
      revision: JSON.parse(textOf(fresh)).revision,
      body: "Late",
    };
    live.close();
    await expect.poll(() => bridge.state.status).toBe("reconnecting");
    const [guideAfter, heldCreate, heldUpdate] = await Promise.all([
      readGuide(),
      call("create_entity", { title: "Docks", requestId: "held" }, bearer),
      call("update_entity", late, bearer),
    ]);
    expect(guideAfter).toMatch(/Tone/);
    expect(textOf(heldCreate)).toContain("saved");
    // The entry has not changed, so its revision outlives the old socket.
    expect(textOf(heldUpdate)).toContain("saved");
    const again = { ...late, requestId: "again", body: "Later" };
    expect(textOf(await call("update_entity", again, bearer))).toContain(
      "conflict",
    );
    expect(created.map((cmd) => cmd.requestId)).toEqual([
      "new",
      "link",
      "frozen",
      "held",
    ]);
    expect(notes.king.lore).toBe("Late");
    await expect
      .poll(() => bridge.state.status, { timeout: 4000 })
      .toBe("paired");

    for (const badLabels of [
      "publishing",
      [123],
      [""],
      ["  "],
      ["bad\nlabel"],
      ["x".repeat(65)],
      Array.from({ length: 65 }, (_, i) => `l-${i}`),
    ]) {
      expect(
        (
          await call(
            "create_entity",
            {
              title: "Invalid",
              requestId: "bad-labels",
              labels: badLabels,
            },
            bearer,
          )
        ).error.code,
      ).toBe(-32602);
    }
    const taggedCreate = await call(
      "create_entity",
      {
        title: "Cove",
        requestId: "tagged",
        labels: ["  Publishing ", "publishing", "World-Building"],
      },
      bearer,
    );
    expect(JSON.parse(textOf(taggedCreate))).toEqual({
      status: "saved",
      id: "cove",
    });
    expect(created.at(-1)).toMatchObject({
      name: "create_entity",
      title: "Cove",
      labels: ["publishing", "world-building"],
    });
    expect(
      JSON.parse(textOf(await call("get_entity", { id: "cove" }, bearer))),
    ).toMatchObject({ labels: ["publishing", "world-building"] });

    // A reloaded tab takes over from the socket it left behind.
    const reloaded = new ChatBridgeConnection(bridge.deps);
    reloaded.resume(saved);
    await expect.poll(() => reloaded.state.client).toBe("ChatGPT");
    await expect.poll(() => bridge.state.endReason).toBe("opened-elsewhere");
    expect(await readGuide()).toMatch(/Tone/);

    vault = "vault-b";
    reloaded.checkVault();
    expect(textOf(await call("get_entity", { id: "guide" }, bearer))).toMatch(
      /another vault is open/,
    );
    reloaded.disconnect();
    await expect
      .poll(async () =>
        textOf(await call("get_entity", { id: "guide" }, bearer)),
      )
      .toMatch(/has ended/);
  }, 15_000);

  it("forwards graph, completeness, and draftPolicy search_entities calls through the relay to chat-bridge-engine", async () => {
    const graphNotes = {
      keep: {
        id: "keep",
        title: "Keep",
        type: "location",
        aliases: [],
        labels: ["stronghold"],
        content: "Main fortress.",
        lore: "",
        hidden: false,
        image: "images/keep.webp",
        connections: [{ target: "envoy", type: "friendly" }],
      },
      envoy: {
        id: "envoy",
        title: "Envoy",
        type: "character",
        aliases: [],
        labels: ["npc"],
        content: "",
        lore: "Envoy secret.",
        hidden: false,
        connections: [{ target: "keep", type: "friendly" }],
      },
      crypt: {
        id: "crypt",
        title: "Crypt",
        type: "location",
        aliases: [],
        labels: ["crypt"],
        parentId: "keep",
        content: "",
        lore: "Vault lore.",
        hidden: false,
        image: "images/crypt.webp",
        connections: [],
      },
      hermit: {
        id: "hermit",
        title: "Hermit",
        type: "character",
        aliases: [],
        labels: [],
        content: "",
        lore: "",
        hidden: false,
        connections: [],
      },
      "draft-note": {
        id: "draft-note",
        title: "Draft Note",
        type: "note",
        aliases: [],
        labels: ["wip"],
        status: "draft",
        content: "",
        lore: "",
        hidden: false,
        connections: [{ target: "keep", type: "friendly" }],
      },
    };
    const summaries = [
      {
        id: "keep",
        title: "Keep",
        type: "location",
        labels: ["stronghold"],
        aliases: [],
        hidden: false,
        image: "images/keep.webp",
        content: "Main fortress.",
        lore: "",
        textLoaded: true,
        connections: [{ target: "envoy", type: "friendly" }],
      },
      {
        id: "envoy",
        title: "Envoy",
        type: "character",
        labels: ["npc"],
        aliases: [],
        hidden: false,
        content: "",
        lore: "Envoy secret.",
        textLoaded: true,
        connections: [{ target: "keep", type: "friendly" }],
      },
      {
        id: "crypt",
        title: "Crypt",
        type: "location",
        labels: ["crypt"],
        aliases: [],
        hidden: false,
        image: "images/crypt.webp",
        parent: "keep",
        contentPreview: "Vault lore.",
        textLoaded: false,
        connections: [],
      },
      {
        id: "hermit",
        title: "Hermit",
        type: "character",
        labels: [],
        aliases: [],
        hidden: false,
        content: "",
        lore: "",
        textLoaded: true,
        connections: [],
      },
      {
        id: "draft-note",
        title: "Draft Note",
        type: "note",
        labels: ["wip"],
        aliases: [],
        hidden: false,
        status: "draft",
        content: "",
        lore: "",
        textLoaded: true,
        connections: [{ target: "keep", type: "friendly" }],
      },
    ];
    const readCalls = [];
    const bridge = new ChatBridgeConnection({
      relayUrl: base,
      source: {
        activeVaultId: () => "vault-graph",
        findNotes: async () => Object.keys(graphNotes),
        readNote: async (id) => {
          readCalls.push(id);
          return graphNotes[id] ?? null;
        },
        connectionsOf: () => [],
        listNotes: async () => summaries,
      },
      appOrigin: app,
      fetch: (url, init) => fetch(url, { ...init, headers: { origin: app } }),
      createSocket: (_url, protocols) =>
        new TabSocket("/connect", protocols, app),
    });
    await bridge.start(async () => ({ secret: password }));
    await expect.poll(() => bridge.state.status).toBe("waiting-for-client");
    const bearer = await signIn(bridge.state.pairingCode);
    await expect.poll(() => bridge.state.client).toBe("ChatGPT");

    try {
      const orphansWithContain = JSON.parse(
        textOf(
          await call(
            "search_entities",
            { maxConnections: 0, includeContainment: true, limit: 50 },
            bearer,
          ),
        ),
      );
      expect(orphansWithContain.results.map((r) => r.id)).toEqual(["hermit"]);
      expect(orphansWithContain.totalMatches).toBe(1);

      const orphansNoContain = JSON.parse(
        textOf(
          await call(
            "search_entities",
            { maxConnections: 0, includeContainment: false, limit: 50 },
            bearer,
          ),
        ),
      );
      expect(orphansNoContain.results.map((r) => r.id)).toEqual([
        "crypt",
        "hermit",
      ]);

      readCalls.length = 0;
      const missingSummary = JSON.parse(
        textOf(await call("search_entities", { missingSummary: true }, bearer)),
      );
      expect(missingSummary.results.map((r) => r.id)).toEqual([
        "crypt",
        "envoy",
        "hermit",
      ]);
      expect(missingSummary.totalMatches).toBe(3);
      expect(readCalls).toEqual(["crypt", "envoy", "hermit"]);

      const missingDesc = JSON.parse(
        textOf(
          await call("search_entities", { missingDescription: true }, bearer),
        ),
      );
      expect(missingDesc.results.map((r) => r.id)).toEqual(["hermit"]);

      const keepNeighbors = JSON.parse(
        textOf(
          await call(
            "search_entities",
            {
              query: "Keep",
              includeConnectionCount: true,
              includeContainment: true,
              countMode: "neighbors",
            },
            bearer,
          ),
        ),
      );
      expect(keepNeighbors.results[0]).toMatchObject({
        id: "keep",
        connectionCount: { inbound: 2, outbound: 1, total: 2 },
      });

      const draftsOnly = JSON.parse(
        textOf(
          await call(
            "search_entities",
            { draftPolicy: "only", includeConnectionCount: true },
            bearer,
          ),
        ),
      );
      expect(draftsOnly).toMatchObject({
        results: [
          {
            id: "draft-note",
            connectionCount: { inbound: 0, outbound: 0, total: 0 },
          },
        ],
        truncated: false,
        totalMatches: 1,
      });

      const parentLinks = JSON.parse(
        textOf(
          await call(
            "search_entities",
            {
              connectedTo: "keep",
              connectionTypes: ["parent"],
              includeContainment: true,
            },
            bearer,
          ),
        ),
      );
      expect(parentLinks.results.map((r) => r.id)).toEqual(["crypt"]);
    } finally {
      bridge.disconnect();
    }
  }, 15_000);

  it("lets the app's service worker answer for a sleeping page", async () => {
    const { browserKey: key, pairingCode, bearer } = sleeper;
    await openTab(key, () => null);
    const reading = readNote(bearer);

    const taken = await submit("/take", { key }, app);
    expect(taken.headers.get("access-control-allow-origin")).toBe(app);
    expect(taken.headers.get("access-control-allow-credentials")).toBe("true");
    expect(taken.headers.get("cache-control")).toBe("no-store");
    const { reads, writes } = await taken.json();
    expect(writes).toBe(0);
    expect(reads).toEqual([
      { id: expect.any(String), name: "get_entity", value: "voice" },
    ]);
    const answer = { id: reads[0].id, text: "From the worker" };

    // Another session, another site and the pairing code all get nothing.
    for (const [fields, origin, status] of [
      [{ key: paired.browserKey, ...answer }, app, 404],
      [{ key, ...answer }, "https://example.org", 403],
      [{ key: pairingCode, ...answer }, app, 403],
    ]) {
      const response = await submit("/answer", fields, origin);
      expect(response.status).toBe(status);
      expect(response.headers.has("access-control-allow-credentials")).toBe(
        origin === app,
      );
    }

    expect((await submit("/answer", { key, ...answer }, app)).status).toBe(204);
    expect(textOf({ result: await reading })).toBe("From the worker");
  });

  it("takes a change stored by the service worker as done", async () => {
    const { browserKey: key, bearer } = sleeper;
    await openTab(key, () => null);
    const args = { requestId: "r2", title: "Sleepier" };
    for (const [status, isError] of [
      ["stored", false],
      ["conflict", true],
    ]) {
      const saving = call("create_entity", args, bearer);
      const taken = await submit("/take", { key, changes: "true" }, app);
      const { changes } = await taken.json();
      expect(changes).toEqual([
        {
          id: expect.any(String),
          name: "create_entity",
          value: JSON.stringify(args),
        },
      ]);
      const text = JSON.stringify({ status, id: "sleepier" });
      await submit("/answer", { key, id: changes[0].id, text }, app);
      expect((await saving).result).toMatchObject({
        isError,
        content: [{ text }],
      });
    }

    const labelSaving = call(
      "update_entity_labels",
      {
        id: "voice",
        revision: "rev-1",
        requestId: "r-lbl-sw",
        add: ["  Publishing ", "publishing"],
        remove: ["Draft"],
      },
      bearer,
    );
    const labelTaken = await submit("/take", { key, changes: "true" }, app);
    const { changes: labelChanges } = await labelTaken.json();
    expect(labelChanges).toEqual([
      {
        id: expect.any(String),
        name: "update_entity_labels",
        value: JSON.stringify({
          id: "voice",
          revision: "rev-1",
          requestId: "r-lbl-sw",
          add: ["publishing"],
          remove: ["draft"],
        }),
      },
    ]);
    const labelText = JSON.stringify({
      status: "stored",
      id: "voice",
      labels: ["publishing"],
      message: "Stored",
    });
    await submit(
      "/answer",
      { key, id: labelChanges[0].id, text: labelText },
      app,
    );
    expect((await labelSaving).result).toMatchObject({
      isError: false,
      content: [{ text: labelText }],
    });
  }, 15_000);

  it("takes a move_entity change stored by the service worker as done", async () => {
    const { browserKey: key, bearer } = sleeper;
    await openTab(key, () => null);
    for (const [status, isError, message] of [
      ["stored", false, "Saved on device"],
      ["conflict", true, undefined],
    ]) {
      const moveArgs = {
        id: "crooked-copper",
        newParentId: "winebridge",
        revision: "rev-1",
        requestId: `r-mv-${status}`,
      };
      const moveSaving = call("move_entity", moveArgs, bearer);
      const moveTaken = await submit("/take", { key, changes: "true" }, app);
      const { changes: moveChanges } = await moveTaken.json();
      expect(moveChanges).toEqual([
        {
          id: expect.any(String),
          name: "move_entity",
          value: JSON.stringify(moveArgs),
        },
      ]);
      const moveText = JSON.stringify({
        status,
        id: "crooked-copper",
        oldParentId: "ashford",
        newParentId: "winebridge",
        ...(message ? { message } : {}),
      });
      await submit(
        "/answer",
        { key, id: moveChanges[0].id, text: moveText },
        app,
      );
      expect((await moveSaving).result).toMatchObject({
        isError,
        content: [{ text: moveText }],
      });
    }
  }, 10_000);

  it("probes and forwards move_entity to an awake tab", async () => {
    const { browserKey: key, bearer } = sleeper;
    const seen = [];
    await openTab(key, (message) => {
      seen.push({ name: message.name, value: message.value });
      if (message.name === "awake") return { refused: true };
      const payload = JSON.parse(message.value);
      if (payload.revision === "stale") {
        return {
          text: JSON.stringify({
            status: "conflict",
            reason: "stale_revision",
          }),
        };
      }
      return {
        text: JSON.stringify({
          status: "saved",
          id: payload.id,
          oldParentId: payload.newParentId === null ? "winebridge" : "ashford",
          newParentId: payload.newParentId,
        }),
      };
    });

    const moved = await call(
      "move_entity",
      {
        id: "crooked-copper",
        newParentId: "winebridge",
        revision: "rev-1",
        requestId: "mv-1",
      },
      bearer,
    );
    expect(moved.result.isError).toBe(false);
    expect(JSON.parse(textOf(moved))).toEqual({
      status: "saved",
      id: "crooked-copper",
      oldParentId: "ashford",
      newParentId: "winebridge",
    });

    const toRoot = await call(
      "move_entity",
      {
        id: "crooked-copper",
        newParentId: null,
        revision: "rev-2",
        requestId: "mv-2",
      },
      bearer,
    );
    expect(toRoot.result.isError).toBe(false);
    expect(JSON.parse(textOf(toRoot))).toEqual({
      status: "saved",
      id: "crooked-copper",
      oldParentId: "winebridge",
      newParentId: null,
    });

    const conflictReply = await call(
      "move_entity",
      {
        id: "crooked-copper",
        newParentId: "ashford",
        revision: "stale",
        requestId: "mv-3",
      },
      bearer,
    );
    expect(conflictReply.result.isError).toBe(true);
    expect(JSON.parse(textOf(conflictReply))).toEqual({
      status: "conflict",
      reason: "stale_revision",
    });

    expect(seen).toEqual([
      { name: "awake", value: "" },
      {
        name: "move_entity",
        value: JSON.stringify({
          id: "crooked-copper",
          newParentId: "winebridge",
          revision: "rev-1",
          requestId: "mv-1",
        }),
      },
      { name: "awake", value: "" },
      {
        name: "move_entity",
        value: JSON.stringify({
          id: "crooked-copper",
          newParentId: null,
          revision: "rev-2",
          requestId: "mv-2",
        }),
      },
      { name: "awake", value: "" },
      {
        name: "move_entity",
        value: JSON.stringify({
          id: "crooked-copper",
          newParentId: "ashford",
          revision: "stale",
          requestId: "mv-3",
        }),
      },
    ]);
  });

  it("probes and forwards canonicalized update_entity_labels to an awake tab", async () => {
    const { browserKey: key, bearer } = sleeper;
    const seen = [];
    await openTab(key, (message) => {
      seen.push({ name: message.name, value: message.value });
      if (message.name === "awake") return { refused: true };
      const payload = JSON.parse(message.value);
      if (payload.revision === "stale") {
        return { text: JSON.stringify({ status: "conflict" }) };
      }
      return {
        text: JSON.stringify({
          status: "saved",
          id: payload.id,
          labels: payload.add ?? [],
        }),
      };
    });

    const saved = await call(
      "update_entity_labels",
      {
        id: "voice",
        revision: "rev-1",
        requestId: "lbl-1",
        add: ["  Publishing ", "publishing", "World-Building"],
        remove: ["Old"],
      },
      bearer,
    );
    expect(saved.result.isError).toBe(false);
    expect(JSON.parse(textOf(saved))).toEqual({
      status: "saved",
      id: "voice",
      labels: ["publishing", "world-building"],
    });

    const removeOnly = await call(
      "update_entity_labels",
      {
        id: "voice",
        revision: "rev-2",
        requestId: "lbl-2",
        add: [],
        remove: ["  Old "],
      },
      bearer,
    );
    expect(removeOnly.result.isError).toBe(false);
    expect(JSON.parse(textOf(removeOnly))).toEqual({
      status: "saved",
      id: "voice",
      labels: [],
    });

    const conflictReply = await call(
      "update_entity_labels",
      {
        id: "voice",
        revision: "stale",
        requestId: "lbl-3",
        add: ["publishing"],
      },
      bearer,
    );
    expect(conflictReply.result.isError).toBe(true);
    expect(JSON.parse(textOf(conflictReply))).toEqual({ status: "conflict" });

    const maxAdd = Array.from({ length: 64 }, (_, i) => `a-${i}`);
    const maxRemove = Array.from({ length: 64 }, (_, i) => `r-${i}`);
    const maxReply = await call(
      "update_entity_labels",
      {
        id: "voice",
        revision: "rev-3",
        requestId: "lbl-4",
        add: maxAdd,
        remove: maxRemove,
      },
      bearer,
    );
    expect(maxReply.result.isError).toBe(false);
    expect(JSON.parse(textOf(maxReply))).toEqual({
      status: "saved",
      id: "voice",
      labels: maxAdd,
    });

    expect(seen).toEqual([
      { name: "awake", value: "" },
      {
        name: "update_entity_labels",
        value: JSON.stringify({
          id: "voice",
          revision: "rev-1",
          requestId: "lbl-1",
          add: ["publishing", "world-building"],
          remove: ["old"],
        }),
      },
      { name: "awake", value: "" },
      {
        name: "update_entity_labels",
        value: JSON.stringify({
          id: "voice",
          revision: "rev-2",
          requestId: "lbl-2",
          remove: ["old"],
        }),
      },
      { name: "awake", value: "" },
      {
        name: "update_entity_labels",
        value: JSON.stringify({
          id: "voice",
          revision: "stale",
          requestId: "lbl-3",
          add: ["publishing"],
        }),
      },
      { name: "awake", value: "" },
      {
        name: "update_entity_labels",
        value: JSON.stringify({
          id: "voice",
          revision: "rev-3",
          requestId: "lbl-4",
          add: maxAdd,
          remove: maxRemove,
        }),
      },
    ]);
  });

  it("looks up the revision of a label change or move itself (#6647)", async () => {
    const { browserKey: key, bearer } = sleeper;
    const seen = [];
    await openTab(key, ({ name, value }) => {
      if (name === "awake") return { refused: true };
      seen.push({ name, value });
      if (name !== "get_entity")
        return { text: JSON.stringify({ status: "saved" }) };
      if (value === "missing") return { refused: true };
      // Too long to change, so the app names no revision.
      if (value === "long")
        return { text: JSON.stringify({ id: value, truncated: true }) };
      return { text: JSON.stringify({ id: value, revision: "rev-now" }) };
    });
    const changes = [
      ["update_entity_labels", { add: ["publishing"] }],
      ["move_entity", { newParentId: "ashford" }],
    ];
    const requestIds = new Set();
    for (const [name, change] of changes) {
      seen.length = 0;
      const saved = await call(name, { id: "voice", ...change }, bearer);
      expect(saved.result.isError).toBe(false);
      expect(seen.map((s) => s.name)).toEqual(["get_entity", name]);
      expect(seen[0].value).toBe("voice");
      const sent = JSON.parse(seen[1].value);
      expect(sent).toEqual({
        id: "voice",
        revision: "rev-now",
        requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        ...change,
      });
      requestIds.add(sent.requestId);

      for (const id of ["missing", "long"]) {
        seen.length = 0;
        const refused = await call(name, { id, ...change }, bearer);
        expect(refused.result.isError).toBe(true);
        expect(seen.map((s) => s.name)).toEqual(["get_entity"]);
      }

      // A wrong call is refused before the app is asked for anything.
      seen.length = 0;
      expect((await call(name, { id: "voice" }, bearer)).error.code).toBe(
        -32602,
      );
      expect(seen).toEqual([]);
    }
    expect(requestIds.size).toBe(2);
  });

  it("runs the app's own background answers and changes end to end", async () => {
    const { browserKey: key, bearer } = sleeper;
    await openTab(key, () => null);
    const share = {
      key,
      relayUrl: base,
      grant: { vaultId: "v", expiresAt: Date.now() + 60_000 },
    };
    const entry = {
      id: "voice",
      title: "Writing Voice",
      type: "note",
      labels: ["Publishing", "publishing"],
      image: "images/voice_cover.webp",
      imageArtDirection: { prompt: "Secret cover prompt", provider: "gemini" },
      createdAt: 50,
      updatedAt: 60,
    };
    const text = { content: "Humour is dry.", lore: "Secret." };
    let entries = [entry];
    const changes = [];
    const stop = new AbortController();
    const running = answerInBackground({
      loadShare: async () => share,
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => ({
        entries,
        texts: new Map([["voice", text]]),
        changes: [...changes],
        isSecret: () => true,
      }),
      addChange: async (_share, change) => {
        changes.push(change);
        return "added";
      },
      onStored: async () => {},
      onWaitingWrite: async () => {},
      fetch: (url, init) =>
        fetch(url, { ...init, headers: { origin: app }, signal: stop.signal }),
    });

    const read = async () =>
      JSON.parse(textOf({ result: await readNote(bearer) }));
    const searching = call("search_entities", { query: "humour" }, bearer);
    const listing = call("list_labels", {}, bearer);
    const listingImages = call("list_entity_images", { id: "voice" }, bearer);
    const before = await read();
    expect(before).toMatchObject({
      text: "Humour is dry.",
      gmOnlyLore: "Secret.",
      labels: ["publishing"],
      hiddenFromPlayers: true,
      hasImage: true,
      imageCount: 1,
    });
    const bgImagesRaw = textOf(await listingImages);
    const bgImages = JSON.parse(bgImagesRaw);
    expect(bgImages).toMatchObject({
      entityId: "voice",
      total: 1,
      truncated: false,
      primaryImageId: "legacy-primary",
      images: [
        {
          id: "legacy-primary",
          role: "other",
          isPrimary: true,
          visibility: "visible",
          hiddenFromPlayers: true,
          provenance: { kind: "generated", generator: "gemini" },
        },
      ],
    });
    expect(bgImagesRaw).not.toContain("images/voice_cover.webp");
    expect(bgImagesRaw).not.toContain("Secret cover prompt");
    expect(JSON.parse(textOf(await searching))).toMatchObject([
      { id: "voice", labels: ["publishing"] },
    ]);
    expect(
      JSON.parse(
        textOf(
          await call("search_entities", { labels: ["publishing"] }, bearer),
        ),
      ),
    ).toEqual({
      results: [
        {
          id: "voice",
          title: "Writing Voice",
          type: "note",
          hiddenFromPlayers: true,
          aliases: [],
          labels: ["publishing"],
          excerpt: "Humour is dry.",
        },
      ],
      truncated: false,
    });
    expect(
      JSON.parse(
        textOf(
          await call(
            "search_entities",
            { query: "secret", labels: ["publishing"], type: "note", limit: 1 },
            bearer,
          ),
        ),
      ),
    ).toEqual({
      results: [
        {
          id: "voice",
          title: "Writing Voice",
          type: "note",
          aliases: [],
          hiddenFromPlayers: true,
          labels: ["publishing"],
          gmOnlyExcerpt: "Secret.",
        },
      ],
      truncated: false,
    });
    expect(JSON.parse(textOf(await listing))).toEqual({
      labels: [{ label: "publishing", count: 1, hiddenCount: 1 }],
      truncated: false,
    });

    const bgAuditRaw = textOf(
      await call(
        "audit_vault",
        { categories: ["zeroConnections"], limit: 10 },
        bearer,
      ),
    );
    expect(JSON.parse(bgAuditRaw)).toMatchObject({
      snapshotEntityCount: 1,
      scopedEntityCount: 1,
      counts: {
        totalEntities: 1,
        missingImages: 0,
        missingDescriptions: 0,
        zeroConnections: 1,
        unlabelled: 0,
        incomplete: 1,
      },
      findings: {
        zeroConnections: {
          total: 1,
          returned: 1,
          truncated: false,
          items: [
            {
              id: "voice",
              title: "Writing Voice",
              type: "note",
              hiddenFromPlayers: true,
            },
          ],
        },
      },
    });
    expect(bgAuditRaw).not.toContain("Humour is dry");
    expect(bgAuditRaw).not.toContain("Secret.");
    expect(bgAuditRaw).not.toContain("images/voice_cover.webp");

    const bgGraphRaw = textOf(
      await call(
        "analyze_graph",
        { sections: ["orphans", "disconnectedComponents"] },
        bearer,
      ),
    );
    expect(JSON.parse(bgGraphRaw)).toMatchObject({
      snapshotEntityCount: 1,
      edgeCount: 0,
      orphans: { total: 1, returned: 1 },
      disconnectedComponents: {
        componentCount: 1,
        isolatedNodeCount: 1,
        clusterCount: 0,
      },
    });
    expect(bgGraphRaw).not.toContain("Humour is dry");
    expect(bgGraphRaw).not.toContain("images/voice_cover.webp");

    entries = [];
    expect(JSON.parse(textOf(await call("list_labels", {}, bearer)))).toEqual({
      labels: [],
      truncated: false,
    });
    entries = [entry];

    const edit = {
      id: "voice",
      revision: before.revision,
      requestId: "r1",
      field: "content",
      body: "Humour is absent.",
    };
    const saved = await call("update_entity", edit, bearer);
    expect(saved.result.isError).toBe(false);
    expect(JSON.parse(textOf(saved)).status).toBe("stored");
    // The same revision cannot be used for a second edit.
    const [after, stale] = await Promise.all([
      read(),
      call("update_entity", { ...edit, requestId: "r2" }, bearer),
    ]);
    expect(after.text).toBe("Humour is absent.");
    expect(stale.result.isError).toBe(true);
    expect(changes).toHaveLength(1);
    // It is still waiting for more.
    stop.abort();
    await expect(running).rejects.toThrow(/abort/i);
  }, 30_000);

  it("moves Ashford locations to Winebridge in foreground and background E2E across the real Worker", async () => {
    const { browserKey: key, bearer } = sleeper;
    const seedEntries = () => [
      {
        id: "ashford",
        title: "Ashford",
        type: "location",
        labels: ["region"],
        _path: ["ashford.md"],
        connections: [],
      },
      {
        id: "winebridge",
        title: "Winebridge District",
        type: "location",
        parent: "ashford",
        labels: ["district"],
        _path: ["winebridge.md"],
        connections: [],
      },
      {
        id: "crooked-copper",
        title: "The Crooked Copper",
        type: "location",
        parent: "ashford",
        labels: ["tavern", "zine-issue-1"],
        image: "images/crooked-copper.webp",
        _path: ["crooked-copper.md"],
        connections: [{ target: "ashford", type: "located_in", label: "ward" }],
      },
      {
        id: "malkin-stables",
        title: "Malkin's Stables",
        type: "location",
        parent: "ashford",
        labels: ["stables"],
        _path: ["malkin-stables.md"],
        connections: [],
      },
      {
        id: "copper-cellar",
        title: "Copper Cellar",
        type: "location",
        parent: "crooked-copper",
        labels: ["hidden"],
        visibility: "hidden",
        _path: ["copper-cellar.md"],
        connections: [],
      },
      {
        id: "nested-subdir",
        title: "Nested Subdir Note",
        type: "note",
        parent: "ashford",
        labels: [],
        _path: ["ashford", "nested-subdir.md"],
        connections: [],
      },
    ];
    const seedTexts = () =>
      new Map([
        ["ashford", { content: "Market town.", lore: "Smuggling hub." }],
        ["winebridge", { content: "Brick warehouses.", lore: "" }],
        [
          "crooked-copper",
          { content: "Dockside tavern.", lore: "Secret cellar sluice." },
        ],
        ["malkin-stables", { content: "Post horses.", lore: "Owes guild." }],
        ["copper-cellar", { content: "Casks and traps.", lore: "River gate." }],
        ["nested-subdir", { content: "Folder note.", lore: "" }],
      ]);

    // 1. Foreground ChatBridgeConnection E2E (using existing sleeper session)
    const fgEntries = new Map(seedEntries().map((e) => [e.id, e]));
    const fgTexts = seedTexts();
    const isFgSecret = (e) =>
      e.visibility === "hidden" || (e.labels ?? []).includes("hidden");
    const fgBridge = new ChatBridgeConnection({
      relayUrl: base,
      fetch: async () => new Response(null, { status: 204 }),
      createSocket: (_url, protocols) =>
        new TabSocket("/connect", protocols, app),
      source: {
        activeVaultId: () => "v-ashford",
        findNotes: async () => [...fgEntries.keys()],
        readNote: async (id) => {
          const e = fgEntries.get(id);
          return e
            ? engine.toSharedNote(e, fgTexts.get(id), isFgSecret(e))
            : null;
        },
        connectionsOf: (id) =>
          engine.connectionsOf(
            id,
            (other) => fgEntries.get(other),
            fgEntries.values(),
            isFgSecret,
          ),
        listLabels: async () => engine.aggregateLabels([...fgEntries.values()]),
        listNotes: async () =>
          [...fgEntries.values()].map((e) => ({
            id: e.id,
            title: e.title,
            type: e.type,
            labels: e.labels,
            hidden: isFgSecret(e),
          })),
      },
      commitNote: async () => "saved",
      commitMove: async (before, edit, current) => {
        if (!current()) return { status: "unavailable" };
        const live = fgEntries.get(before.id);
        if (!live) return { status: "invalid", reason: "missing_entity" };
        if (
          engine.normalizeParentId(live.parent) !== before.parentId ||
          live.title !== before.title
        ) {
          return { status: "conflict", reason: "stale_revision" };
        }
        if (edit.newParentId === null) {
          if (engine.isSubdirectoryBacked(live)) {
            return { status: "invalid", reason: "subdirectory_root" };
          }
        } else {
          if (!fgEntries.has(edit.newParentId)) {
            return { status: "invalid", reason: "missing_parent" };
          }
          if (engine.wouldCreateCycle(edit.id, edit.newParentId, fgEntries)) {
            return { status: "invalid", reason: "cycle" };
          }
        }
        const oldParentId = engine.normalizeParentId(live.parent);
        live.parent = edit.newParentId ?? undefined;
        return {
          status: "saved",
          id: live.id,
          oldParentId,
          newParentId: edit.newParentId,
        };
      },
    });
    fgBridge.resume({
      key,
      relayUrl: base,
      grant: { vaultId: "v-ashford", expiresAt: Date.now() + 60_000 },
    });
    await expect.poll(() => fgBridge.state.status).toBe("paired");

    const copperBefore = JSON.parse(
      textOf(await call("get_entity", { id: "crooked-copper" }, bearer)),
    );
    expect(copperBefore.parentId).toBe("ashford");

    const copperMoved = await call(
      "move_entity",
      {
        id: "crooked-copper",
        newParentId: "winebridge",
        revision: copperBefore.revision,
        requestId: "fg-mv-copper",
      },
      bearer,
    );
    expect(copperMoved.result.isError).toBe(false);
    expect(JSON.parse(textOf(copperMoved))).toEqual({
      status: "saved",
      id: "crooked-copper",
      oldParentId: "ashford",
      newParentId: "winebridge",
    });

    // Replay same requestId + payload returns saved without re-running
    expect(
      JSON.parse(
        textOf(
          await call(
            "move_entity",
            {
              id: "crooked-copper",
              newParentId: "winebridge",
              revision: copperBefore.revision,
              requestId: "fg-mv-copper",
            },
            bearer,
          ),
        ),
      ),
    ).toEqual({
      status: "saved",
      id: "crooked-copper",
      oldParentId: "ashford",
      newParentId: "winebridge",
    });

    // Reused requestId with different payload -> conflict
    const fgReusedConflict = await call(
      "move_entity",
      {
        id: "crooked-copper",
        newParentId: null,
        revision: copperBefore.revision,
        requestId: "fg-mv-copper",
      },
      bearer,
    );
    expect(fgReusedConflict.result.isError).toBe(true);
    expect(JSON.parse(textOf(fgReusedConflict)).status).toBe("conflict");

    // Stale revision after move -> conflict
    const fgStale = await call(
      "move_entity",
      {
        id: "crooked-copper",
        newParentId: null,
        revision: copperBefore.revision,
        requestId: "fg-mv-copper-stale",
      },
      bearer,
    );
    expect(fgStale.result.isError).toBe(true);
    expect(JSON.parse(textOf(fgStale)).status).toBe("conflict");

    const stablesMoved = await call(
      "move_entity",
      {
        id: "malkin-stables",
        newParentId: "winebridge",
      },
      bearer,
    );
    expect(JSON.parse(textOf(stablesMoved))).toEqual({
      status: "saved",
      id: "malkin-stables",
      oldParentId: "ashford",
      newParentId: "winebridge",
    });

    // Verify parentId, preserved located_in edge, preserved child, labels, lore, and image
    const copperAfter = JSON.parse(
      textOf(await call("get_entity", { id: "crooked-copper" }, bearer)),
    );
    expect(copperAfter).toMatchObject({
      id: "crooked-copper",
      parentId: "winebridge",
      text: "Dockside tavern.",
      gmOnlyLore: "Secret cellar sluice.",
      labels: ["tavern", "zine-issue-1"],
      hasImage: true,
      imageCount: 1,
    });
    expect(copperAfter.connections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "winebridge",
          direction: "to",
          relation: "is inside",
        }),
        expect.objectContaining({
          id: "ashford",
          direction: "to",
          relation: "located_in",
          label: "ward",
        }),
        expect.objectContaining({
          id: "copper-cellar",
          direction: "from",
          relation: "is inside",
          hiddenFromPlayers: true,
        }),
      ]),
    );
    expect(
      copperAfter.connections.some(
        (c) => c.id === "ashford" && c.relation === "is inside",
      ),
    ).toBe(false);

    // Cycle refusal: moving winebridge under crooked-copper (or copper-cellar)
    const winebridgeBefore = JSON.parse(
      textOf(await call("get_entity", { id: "winebridge" }, bearer)),
    );
    const fgCycle = await call(
      "move_entity",
      {
        id: "winebridge",
        newParentId: "copper-cellar",
        revision: winebridgeBefore.revision,
        requestId: "fg-mv-cycle",
      },
      bearer,
    );
    expect(fgCycle.result.isError).toBe(true);
    expect(JSON.parse(textOf(fgCycle))).toMatchObject({
      status: "invalid",
      reason: "cycle",
    });

    // Missing parent & subdirectory root refusal
    const fgMissingParent = await call(
      "move_entity",
      {
        id: "winebridge",
        newParentId: "ghost-town",
        revision: winebridgeBefore.revision,
        requestId: "fg-mv-missing-parent",
      },
      bearer,
    );
    expect(fgMissingParent.result.isError).toBe(true);
    expect(JSON.parse(textOf(fgMissingParent))).toMatchObject({
      status: "invalid",
      reason: "missing_parent",
    });

    const subdirBefore = JSON.parse(
      textOf(await call("get_entity", { id: "nested-subdir" }, bearer)),
    );
    const fgSubdirRoot = await call(
      "move_entity",
      {
        id: "nested-subdir",
        newParentId: null,
        revision: subdirBefore.revision,
        requestId: "fg-mv-subdir-root",
      },
      bearer,
    );
    expect(fgSubdirRoot.result.isError).toBe(true);
    expect(JSON.parse(textOf(fgSubdirRoot))).toMatchObject({
      status: "invalid",
      reason: "subdirectory_root",
    });

    // Root move on ordinary root-file entry succeeds
    const fgRootMove = await call(
      "move_entity",
      {
        id: "malkin-stables",
        newParentId: null,
        revision: JSON.parse(
          textOf(await call("get_entity", { id: "malkin-stables" }, bearer)),
        ).revision,
        requestId: "fg-mv-root",
      },
      bearer,
    );
    expect(fgRootMove.result.isError).toBe(false);
    expect(JSON.parse(textOf(fgRootMove))).toEqual({
      status: "saved",
      id: "malkin-stables",
      oldParentId: "winebridge",
      newParentId: null,
    });
    expect(
      JSON.parse(
        textOf(await call("get_entity", { id: "malkin-stables" }, bearer)),
      ).parentId,
    ).toBeNull();

    // 2. Background SW path via answerInBackground (Ashford -> Winebridge + cycle + replay)
    await openTab(key, () => null);
    const bgEntries = seedEntries();
    const bgTexts = seedTexts();
    const bgChanges = [];
    const bgStop = new AbortController();
    const bgShare = {
      key,
      relayUrl: base,
      grant: { vaultId: "v-bg", expiresAt: Date.now() + 60_000 },
    };
    const bgRunning = answerInBackground({
      loadShare: async () => bgShare,
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => ({
        entries: bgEntries,
        texts: bgTexts,
        changes: [...bgChanges],
        isSecret: isFgSecret,
      }),
      addChange: async (_share, change) => {
        bgChanges.push(change);
        return "added";
      },
      onStored: async () => {},
      onWaitingWrite: async () => {},
      fetch: (url, init) =>
        fetch(url, {
          ...init,
          headers: { origin: app },
          signal: bgStop.signal,
        }),
    });

    const bgCopperBefore = JSON.parse(
      textOf(await call("get_entity", { id: "crooked-copper" }, bearer)),
    );
    const bgStored = await call(
      "move_entity",
      {
        id: "crooked-copper",
        newParentId: "winebridge",
        revision: bgCopperBefore.revision,
        requestId: "bg-mv-copper",
      },
      bearer,
    );
    expect(bgStored.result.isError).toBe(false);
    expect(JSON.parse(textOf(bgStored))).toMatchObject({
      status: "stored",
      id: "crooked-copper",
      oldParentId: "ashford",
      newParentId: "winebridge",
    });
    expect(bgChanges).toHaveLength(1);

    // Subsequent get_entity reflects queued move immediately via withChanges
    const bgCopperAfter = JSON.parse(
      textOf(await call("get_entity", { id: "crooked-copper" }, bearer)),
    );
    expect(bgCopperAfter.parentId).toBe("winebridge");

    // Cycle against queued background move is rejected without storing
    const bgWinebridge = JSON.parse(
      textOf(await call("get_entity", { id: "winebridge" }, bearer)),
    );
    const bgCycle = await call(
      "move_entity",
      {
        id: "winebridge",
        newParentId: "crooked-copper",
        revision: bgWinebridge.revision,
        requestId: "bg-mv-cycle",
      },
      bearer,
    );
    expect(bgCycle.result.isError).toBe(true);
    expect(JSON.parse(textOf(bgCycle))).toMatchObject({
      status: "invalid",
      reason: "cycle",
    });
    expect(bgChanges).toHaveLength(1);

    bgStop.abort();
    await expect(bgRunning).rejects.toThrow(/abort/i);
  }, 15_000);

  it("gives the app its public push key, and refuses a made-up address", async () => {
    const ask = (origin) =>
      fetch(base + "/push-key", { headers: { origin } }).then(async (r) => [
        r.status,
        await r.text(),
      ]);
    const [status, key] = await ask(app);
    expect(status).toBe(200);
    // An uncompressed P-256 point: a 4, then two 32-byte coordinates.
    const bytes = Buffer.from(key, "base64url");
    expect([bytes.length, bytes[0]]).toEqual([65, 4]);
    expect(await ask("https://example.org")).toEqual([404, ""]);

    const subscribe = (address) =>
      submit("/subscribe", { key: paired.browserKey, address }, app);
    expect((await subscribe("https://example.org/push")).status).toBe(400);
    expect((await subscribe("")).status).toBe(204);
  });

  it("ends at once when revoked, even during a read", async () => {
    const { bearer, ...doomed } = sleeper;
    let asked;
    const reading = new Promise((resolve) => (asked = resolve));
    const { ended } = await openTab(doomed.browserKey, () => void asked());
    const pending = readNote(bearer);
    await reading;

    const revoke = (key) => submit("/revoke", { key }, app);
    expect((await revoke(doomed.pairingCode)).status).toBe(403);
    expect((await revoke(doomed.browserKey)).status).toBe(204);
    for (const result of [await pending, await readNote(bearer)]) {
      expect(result.isError).toBe(true);
      expect(textOf({ result })).toMatch(/has ended/);
    }
    // The lookup before a label change says so too.
    const labels = { id: "voice", add: ["publishing"] };
    expect(textOf(await call("update_entity_labels", labels, bearer))).toMatch(
      /has ended/,
    );
    expect(await ended).toBe("Revoked");
    const late = await submit("/take", { key: doomed.browserKey }, app);
    expect(late.status).toBe(410);
    // A tab that comes back is told, so that it stops trying.
    const back = new TabSocket(
      "/connect",
      ["cc-relay", doomed.browserKey],
      app,
    );
    expect(await new Promise((done) => (back.onmessage = done))).toMatchObject({
      data: JSON.stringify({ type: "ended", reason: "Gone" }),
    });
    expect(textOf({ result: await readNote() })).toBe("Vault A");
  });

  it("maps 503 on foreground-only image mutations to tab_offline", async () => {
    const fetch503 = async () => new Response(null, { status: 503 });
    const env = {
      SESSIONS: { idFromName: () => "id", get: () => ({ fetch: fetch503 }) },
    };
    const cases = [
      {
        name: "add_entity_image",
        arguments: {
          entityId: "voice",
          transferId: "tr_1",
          expectedImageRevision: "a".repeat(64),
          requestId: "req-offline-add",
          role: "portrait",
        },
      },
      {
        name: "update_entity_image",
        arguments: {
          entityId: "voice",
          imageId: "img_1",
          expectedImageRevision: "a".repeat(64),
          requestId: "req-offline-upd",
          caption: "Updated",
        },
      },
      {
        name: "detach_entity_image",
        arguments: {
          entityId: "voice",
          imageId: "img_1",
          expectedImageRevision: "a".repeat(64),
          requestId: "req-offline-det",
        },
      },
      {
        name: "set_entity_map_image",
        arguments: {
          entityId: "voice",
          imageId: "img_1",
          requestId: "req-offline-map",
        },
      },
    ];
    for (const params of cases) {
      const request = new Request(base + "/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params,
        }),
      });
      const reply = await (
        await apiHandler.fetch(request, env, {
          auth: { scope: ["vault:read", "vault:write"] },
          props: { session: "s", client: "Test <b>", canWrite: true },
        })
      ).json();
      expect(reply.result.isError).toBe(true);
      expect(JSON.parse(reply.result.content[0].text)).toMatchObject({
        outcome: "unavailable",
        code: "tab_offline",
      });
    }
  });

  it("says which list to read when a map image change was not confirmed", async () => {
    const env = {
      SESSIONS: {
        idFromName: () => "id",
        get: () => ({ fetch: async () => new Response(null, { status: 504 }) }),
      },
    };
    const request = new Request(base + "/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "set_entity_map_image",
          arguments: { entityId: "voice", imageId: "img_1", requestId: "r" },
        },
      }),
    });
    const reply = await (
      await apiHandler.fetch(request, env, {
        auth: { scope: ["vault:read", "vault:write"] },
        props: { session: "s", client: "Test <b>", canWrite: true },
      })
    ).json();
    const body = JSON.parse(reply.result.content[0].text);
    expect(body.outcome).toBe("unknown");
    expect(body.message).toContain("list_entity_maps");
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
    expect((await rpc("tools/list")).result.tools).toHaveLength(33);
  });

  it("limits the password and pairing pages as well", async () => {
    for (const path of ["/authorize", "/fixture", "/pair"]) {
      const replies = await Promise.all(
        Array.from({ length: 45 }, () => submit(path, { secret: "wrong" })),
      );
      expect(replies.some((reply) => reply.status === 429)).toBe(true);
    }
  });
});
