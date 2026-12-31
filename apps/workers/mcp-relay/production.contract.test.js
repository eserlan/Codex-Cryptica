import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unstable_getMiniflareWorkerOptions } from "wrangler";
import { TURNSTILE_ACTION } from "./turnstile.js";

// The built Worker with its real settings for each environment. Everything it
// asks the internet for is answered here, so nothing leaves this machine.
const folder = fileURLToPath(new URL(".", import.meta.url));
const output = mkdtempSync(join(tmpdir(), "cc-relay-build-"));
const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const password = randomBytes(32).toString("hex");
const challenge = "token-from-the-openai-portal";
const asked = [];

function internet(request) {
  asked.push(request.url);
  if (
    request.url === "https://challenges.cloudflare.com/turnstile/v0/siteverify"
  )
    return request.text().then((body) =>
      Response.json({
        success: true,
        action: TURNSTILE_ACTION,
        // The token says which site it was made on.
        hostname: new URLSearchParams(body).get("response"),
      }),
    );
  // What chatgpt.com answers to a Worker.
  return new Response(null, { status: 403 });
}

/** The Worker's own file has to come first. */
function builtModules() {
  const texts = readdirSync(output).filter((name) => name.endsWith(".txt"));
  return ["index.js", ...texts].map((name) => ({
    type: name === "index.js" ? "ESModule" : "Text",
    path: join(output, name),
    contents: readFileSync(join(output, name), "utf8"),
  }));
}

class Relay {
  constructor(env, secrets) {
    const { modulesRules: _rules, ...workerOptions } =
      unstable_getMiniflareWorkerOptions(
        join(folder, "wrangler.toml"),
        env,
      ).workerOptions;
    const { ORIGIN, APP_ORIGIN } = workerOptions.bindings;
    this.origin = ORIGIN;
    this.app = APP_ORIGIN;
    this.worker = new Miniflare(
      convertV4MiniflareOptions({
        ...workerOptions,
        name: env,
        rootPath: output,
        modules: builtModules(),
        bindings: { ...workerOptions.bindings, ...secrets },
        outboundService: internet,
      }),
    );
  }
  fetch(path, init = {}) {
    return this.worker.dispatchFetch(this.origin + path, {
      redirect: "manual",
      ...init,
    });
  }
  post(path, fields, headers = {}) {
    return this.fetch(path, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        ...headers,
      },
      body: new URLSearchParams(fields).toString(),
    });
  }
  fromApp(path, fields) {
    return this.post(path, fields, { origin: this.app });
  }
  async pair() {
    const turnstile = new URL(this.app).hostname;
    return (await this.fromApp("/pair", { turnstile })).json();
  }
  register(redirect = callback) {
    return this.fetch("/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "ChatGPT",
        redirect_uris: [redirect],
        token_endpoint_auth_method: "none",
      }),
    });
  }
  signInPage(clientId = this.client, redirect = callback) {
    const verifier = randomBytes(32).toString("base64url");
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirect,
      response_type: "code",
      scope: "vault:read vault:write",
      state: "s",
      resource: this.origin + "/mcp",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    });
    return this.fetch("/authorize?" + query).then(async (page) => ({
      status: page.status,
      verifier,
      ticket: (await page.text()).match(/#connect=([^"]+)"/)?.[1],
    }));
  }
  async connect(redirect = callback) {
    const client = (await (await this.register(redirect)).json()).client_id;
    this.client ??= client;
    const { browserKey, pairingCode } = await this.pair();
    const { ticket, verifier } = await this.signInPage(client, redirect);
    const approved = await this.fromApp("/approve", {
      request: ticket,
      code: pairingCode,
    });
    const { redirectTo } = await approved.json();
    const code = new URL(redirectTo).searchParams.get("code");
    const response = await this.post("/token", {
      client_id: client,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirect,
      code_verifier: verifier,
      resource: this.origin + "/mcp",
    });
    expect(response.status).toBe(200);
    return { browserKey, redirectTo, ...(await response.json()) };
  }
  mcp(token) {
    return this.fetch("/mcp", {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
  }
}

let production;
let staging;
let connected;
beforeAll(async () => {
  execFileSync(
    "bunx",
    [
      "wrangler",
      "deploy",
      "--env",
      "production",
      "--dry-run",
      "--outdir",
      output,
    ],
    { cwd: folder, stdio: "pipe" },
  );
  const secrets = { TURNSTILE_SECRET_KEY: "t", PILOT_SECRET: password };
  production = new Relay("production", {
    ...secrets,
    OPENAI_CHALLENGE: challenge,
  });
  staging = new Relay("staging", secrets);
  connected = await production.connect();
}, 90_000);
afterAll(async () => {
  await Promise.all([production?.worker.dispose(), staging?.worker.dispose()]);
  rmSync(output, { recursive: true, force: true });
});

describe("the production relay", () => {
  it("connects ChatGPT without a password", async () => {
    const to = new URL(connected.redirectTo);
    expect(to.origin + to.pathname).toBe(callback);
    expect(to.searchParams.get("iss")).toBe(production.origin);
    const answer = await (await production.mcp(connected.access_token)).json();
    expect(answer.result.tools.length).toBeGreaterThan(0);
    const refreshed = await production.post("/token", {
      client_id: production.client,
      grant_type: "refresh_token",
      refresh_token: connected.refresh_token,
    });
    expect(refreshed.status).toBe(200);
  });

  it("connects from our listing, and mixes up neither address (#6647)", async () => {
    const listing = "https://chatgpt.com/connector/oauth/vZENUeCpJATq";
    const listed = await production.connect(listing);
    expect(listed.redirectTo.startsWith(listing + "?code=")).toBe(true);
    expect((await production.mcp(listed.access_token)).status).toBe(200);
    // A client gets answers only at the address it registered with.
    const swapped = await production.signInPage(production.client, listing);
    expect(swapped.status).toBe(403);
    expect((await production.register(listing + "x")).status).toBe(400);
    expect((await staging.register(listing)).status).toBe(400);
  });

  it("tells ChatGPT to register, and does not let Claude in yet (#6649)", async () => {
    const metadata = await (
      await production.fetch("/.well-known/oauth-authorization-server")
    ).json();
    expect(metadata).toMatchObject({
      issuer: production.origin,
      registration_endpoint: production.origin + "/register",
      authorization_response_iss_parameter_supported: true,
    });
    expect(metadata.client_id_metadata_document_supported).not.toBe(true);
    for (const other of [
      "https://evil.example/callback",
      "https://claude.ai/api/mcp/auth_callback",
      "http://localhost:3118/callback",
    ])
      expect((await production.register(other)).status).toBe(400);
  });

  it("shows OpenAI its token as it is, and nothing where none is set (#6647)", async () => {
    const path = "/.well-known/openai-apps-challenge";
    const shown = await production.fetch(path);
    expect(shown.status).toBe(200);
    expect(shown.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(await shown.text()).toBe(challenge);
    expect((await staging.fetch(path)).status).toBe(404);
  });

  it("ignores a password that was set by mistake", async () => {
    const refused = await production.fromApp("/pair", { secret: password });
    expect(refused.status).toBe(403);
    expect((await production.fetch("/fixture")).status).toBe(404);
    const trial = await staging.fromApp("/pair", { secret: password });
    expect(trial.status).toBe(200);
  });

  it("names itself when the user says no", async () => {
    const { ticket } = await production.signInPage();
    const declined = await production.fromApp("/decline", { request: ticket });
    const to = new URL((await declined.json()).redirectTo);
    expect(to.searchParams.get("error")).toBe("access_denied");
    expect(to.searchParams.get("iss")).toBe(production.origin);
  });

  it("never reads a client document, as chatgpt.com refuses Workers", async () => {
    for (const client of [
      "https://chatgpt.com/oauth/client.json",
      "https://evil.example/client.json",
    ])
      expect((await production.signInPage(client)).status).toBe(403);
    // Not during the sign-in and refresh above either.
    expect(new Set(asked.map((url) => new URL(url).hostname))).toEqual(
      new Set(["challenges.cloudflare.com"]),
    );
  });
});

describe("staging and production", () => {
  it("refuse each other's tokens, tickets, codes and keys", async () => {
    const other = await staging.connect();
    for (const [relay, theirs, elsewhere] of [
      [production, other, staging],
      [staging, connected, production],
    ]) {
      expect((await relay.mcp(theirs.access_token)).status).toBe(401);
      const { ticket } = await elsewhere.signInPage();
      const shown = await relay.fromApp("/request", { request: ticket });
      expect(shown.status).toBe(410);
      const own = await relay.signInPage();
      const { pairingCode } = await elsewhere.pair();
      const mixed = await relay.fromApp("/approve", {
        request: own.ticket,
        code: pairingCode,
      });
      expect(mixed.status).toBe(403);
      const ended = await relay.fromApp("/revoke", { key: theirs.browserKey });
      expect(ended.status).toBe(403);
    }
  });

  it("refuse each other's app and Turnstile tokens", async () => {
    const wrongSite = new URL(staging.app).hostname;
    const token = await production.fromApp("/pair", { turnstile: wrongSite });
    expect(token.status).toBe(403);
    const wrongApp = await production.post(
      "/pair",
      { turnstile: new URL(production.app).hostname },
      { origin: staging.app },
    );
    expect(wrongApp.status).toBe(403);
  });
});
