import { execFileSync } from "node:child_process";
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unstable_getMiniflareWorkerOptions } from "wrangler";
import { CHATGPT_CLIENT } from "./client.js";
import { TURNSTILE_ACTION } from "./turnstile.js";

// The built Worker with its real settings for each environment. Everything it
// asks the internet for is answered here, so nothing leaves this machine.
const folder = fileURLToPath(new URL(".", import.meta.url));
const output = mkdtempSync(join(tmpdir(), "cc-relay-build-"));
const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const password = randomBytes(32).toString("hex");
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = {
  ...keys.publicKey.export({ format: "jwk" }),
  kid: "k1",
  alg: "RS256",
  use: "sig",
};
/** What https://chatgpt.com/oauth/client.json said on 29 December 2026. */
const chatgpt = {
  client_id: CHATGPT_CLIENT,
  client_uri: "https://chatgpt.com/",
  redirect_uris: [callback],
  client_name: "ChatGPT",
  token_endpoint_auth_method: "private_key_jwt",
  token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
  grant_types: [
    "authorization_code",
    "refresh_token",
    "urn:ietf:params:oauth:grant-type:jwt-bearer",
  ],
  response_types: ["code"],
  token_endpoint_auth_signing_alg: "RS256",
  jwks_uri: "https://chatgpt.com/oauth/jwks.json",
};
const asked = [];
let chatgptIsDown = false;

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
  if (chatgptIsDown) return new Response(null, { status: 503 });
  if (request.url === CHATGPT_CLIENT) return Response.json(chatgpt);
  if (request.url === chatgpt.jwks_uri) return Response.json({ keys: [jwk] });
  return new Response(null, { status: 404 });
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
  signInPage(clientId = CHATGPT_CLIENT) {
    const verifier = randomBytes(32).toString("base64url");
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callback,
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
  /** ChatGPT signs its token requests with its own key. */
  token(fields, issuer = CHATGPT_CLIENT) {
    const now = Math.floor(Date.now() / 1000);
    const encode = (value) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const claims = {
      iss: issuer,
      sub: issuer,
      aud: this.origin + "/token",
      jti: randomBytes(8).toString("hex"),
      iat: now,
      exp: now + 60,
    };
    const content = encode({ alg: "RS256", kid: "k1" }) + "." + encode(claims);
    const signature = sign("sha256", Buffer.from(content), keys.privateKey);
    return this.post("/token", {
      client_assertion_type:
        "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: content + "." + signature.toString("base64url"),
      ...fields,
    });
  }
  async connect() {
    const { browserKey, pairingCode } = await this.pair();
    const { ticket, verifier } = await this.signInPage();
    const approved = await this.fromApp("/approve", {
      request: ticket,
      code: pairingCode,
    });
    const { redirectTo } = await approved.json();
    const code = new URL(redirectTo).searchParams.get("code");
    const response = await this.token({
      client_id: CHATGPT_CLIENT,
      grant_type: "authorization_code",
      code,
      redirect_uri: callback,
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
  production = new Relay("production", secrets);
  staging = new Relay("staging", secrets);
  connected = await production.connect();
}, 90_000);
afterAll(async () => {
  await Promise.all([production?.worker.dispose(), staging?.worker.dispose()]);
  rmSync(output, { recursive: true, force: true });
});

describe("the production relay", () => {
  it("connects ChatGPT by its own document, without a password", async () => {
    const to = new URL(connected.redirectTo);
    expect(to.origin + to.pathname).toBe(callback);
    expect(to.searchParams.get("iss")).toBe(production.origin);
    const answer = await (await production.mcp(connected.access_token)).json();
    expect(answer.result.tools.length).toBeGreaterThan(0);
  });

  it("tells ChatGPT how to identify itself, and offers no registration", async () => {
    const metadata = await (
      await production.fetch("/.well-known/oauth-authorization-server")
    ).json();
    expect(metadata).toMatchObject({
      issuer: production.origin,
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
    expect(metadata).not.toHaveProperty("registration_endpoint");
    const registered = await production.fetch("/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "x", redirect_uris: [callback] }),
    });
    expect(registered.status).toBe(404);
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

  it("never fetches another client's document", async () => {
    const evil = "https://evil.example/client.json";
    const before = asked.length;
    const grant = { grant_type: "refresh_token", refresh_token: "a:b:c" };
    const basic = Buffer.from(encodeURIComponent(evil) + ":x");
    const statuses = [
      (await production.signInPage(evil)).status,
      (await production.signInPage(CHATGPT_CLIENT + "?x")).status,
      (await production.signInPage("HTTPS://evil.example/c")).status,
      (await production.signInPage("ht\ttps://evil.example/c")).status,
      (await production.token({ ...grant, client_id: evil })).status,
      (await production.token(grant, evil)).status,
      (
        await production.post("/token", grant, {
          authorization: "Basic " + basic.toString("base64"),
        })
      ).status,
    ];
    expect(statuses).toEqual(Array(7).fill(403));
    expect(asked.slice(before)).toEqual([]);
  });

  it("refuses somebody who only claims to be ChatGPT", async () => {
    const response = await production.token({
      client_id: CHATGPT_CLIENT,
      client_assertion: "e30.e30.e30",
      grant_type: "refresh_token",
      refresh_token: connected.refresh_token,
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
  });

  it("keeps people connected while ChatGPT's document and keys are down", async () => {
    chatgptIsDown = true;
    try {
      const response = await production.token({
        client_id: CHATGPT_CLIENT,
        grant_type: "refresh_token",
        refresh_token: connected.refresh_token,
      });
      expect(response.status).toBe(200);
    } finally {
      chatgptIsDown = false;
    }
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
