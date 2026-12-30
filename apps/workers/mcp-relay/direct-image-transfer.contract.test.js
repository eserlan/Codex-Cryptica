import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { fileURLToPath } from "node:url";
// Test only: exercises the real app bridge engine against the Worker handler & Relay.
// fallow-ignore-next-line boundary-violation
import * as engine from "chat-bridge-engine";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { unstable_dev } from "wrangler";
import { fetchBoundedImage, validateFileDownloadUrl } from "./image-fetch.js";
import { apiHandler } from "./mcp.js";
import { Relay } from "./relay.js";
import { answerSignIn } from "./sign-in.harness.js";

const { ChatBridgeConnection, InMemoryTransferSessionStore } = engine;

const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const password = randomBytes(32).toString("hex");
const app = "https://app.example.org";
const file = (name) => fileURLToPath(new URL(name, import.meta.url));
const pushKey = JSON.stringify(
  generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({
    format: "jwk",
  }),
);

function makePng(width, height, extra = 32) {
  const buf = new Uint8Array(24 + extra);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(8, 13, false);
  buf.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

const VALID_PNG = makePng(200, 150, 64);
const VALID_PNG_SHA256 = createHash("sha256").update(VALID_PNG).digest("hex");

async function availablePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  if (!address || typeof address === "string") {
    throw new Error("Could not find an available loopback port");
  }
  return address.port;
}

let worker;
let mockServer;
let base;
let mockOrigin;
let client;
const sockets = [];
const mockFetches = [];

beforeAll(async () => {
  const [workerPort, mockPort] = await Promise.all([
    availablePort(),
    availablePort(),
  ]);
  base = `http://127.0.0.1:${workerPort}`;
  mockOrigin = `http://127.0.0.1:${mockPort}`;

  mockServer = createHttpServer((req, res) => {
    const pathname = new URL(req.url, mockOrigin).pathname;
    mockFetches.push(pathname);

    if (pathname === "/valid.png" || pathname === "/valid2.png") {
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Content-Length": String(VALID_PNG.byteLength),
      });
      res.end(VALID_PNG);
      return;
    }
    if (pathname === "/redirect") {
      res.writeHead(302, { Location: `${mockOrigin}/valid.png` });
      res.end();
      return;
    }
    if (pathname === "/oversize-header") {
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Content-Length": String(11 * 1024 * 1024),
      });
      res.end(VALID_PNG);
      return;
    }
    if (pathname === "/oversize-stream") {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.write(VALID_PNG);
      const chunk = Buffer.alloc(1024 * 1024, 0x41);
      for (let i = 0; i < 11; i++) {
        if (res.destroyed) break;
        res.write(chunk);
      }
      res.end();
      return;
    }
    if (pathname === "/svg") {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
      return;
    }
    if (pathname === "/html") {
      res.writeHead(200, { "Content-Type": "image/jpeg" });
      res.end("<!doctype html><html><body>not an image</body></html>");
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) =>
    mockServer.listen(mockPort, "127.0.0.1", resolve),
  );

  worker = await unstable_dev(file("index.js"), {
    config: file("wrangler.toml"),
    env: "staging",
    ip: "127.0.0.1",
    port: workerPort,
    local: true,
    persist: false,
    logLevel: "error",
    vars: {
      ORIGIN: base,
      CALLBACK: callback,
      PILOT_SECRET: password,
      APP_ORIGIN: app,
      PUSH_KEY: pushKey,
      IMAGE_FETCH_TEST_ORIGIN: mockOrigin,
    },
    experimental: { disableExperimentalWarning: true, testMode: true },
  });

  const regRes = await fetch(base + "/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Direct Image Test",
      redirect_uris: [callback],
      token_endpoint_auth_method: "none",
    }),
  });
  client = (await regRes.json()).client_id;
}, 60_000);

afterAll(async () => {
  for (const socket of sockets) socket.close();
  await worker?.stop();
  await new Promise((resolve) => mockServer?.close(resolve));
});

const post = (path, body, headers = {}) =>
  fetch(base + path, { method: "POST", body, headers, redirect: "manual" });
const submit = (path, fields, origin = base) =>
  post(path, new URLSearchParams(fields), { origin });

async function openPair() {
  const res = await submit("/pair", { secret: password }, app);
  if (!res.ok) throw new Error(`/pair failed: ${res.status}`);
  return res.json();
}

async function signIn(code) {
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
  });
  const path = "/authorize?" + query;
  const { redirectTo } = await answerSignIn({ base, path, app, code });
  const tokenRes = await post(
    "/token",
    new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client,
      redirect_uri: callback,
      code: new URL(redirectTo).searchParams.get("code"),
      code_verifier: verifier,
      resource: base + "/mcp",
    }),
  );
  return (await tokenRes.json()).access_token;
}

class TabSocket extends WebSocket {
  constructor(path, protocols, origin = app) {
    super(base.replace("http", "ws") + path, {
      protocols,
      headers: { origin },
    });
    sockets.push(this);
  }
}

async function callMcp(bearer, method, params) {
  const res = await post(
    "/mcp",
    JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    {
      authorization: "Bearer " + bearer,
      "content-type": "application/json",
    },
  );
  return res.json();
}

function makeNoteSource(notes) {
  return {
    activeVaultId: () => "vault-1",
    findNotes: async () => Object.keys(notes),
    readNote: async (id) => notes[id] ?? null,
    connectionsOf: () => [],
  };
}

describe("Direct ChatGPT-to-CC image transfer cross-layer contract (#6593)", () => {
  it("streams PNG from mock file server through Wrangler Relay DO into ChatBridgeConnection & TransferSessionStore with exact SHA-256", async () => {
    const paired = await openPair();
    const store = new InMemoryTransferSessionStore();
    const readyEvents = [];
    const notes = {
      "crooked-copper": {
        id: "crooked-copper",
        title: "The Crooked Copper",
        type: "location",
        aliases: [],
        labels: [],
        content: "A riverside tavern.",
        lore: "",
        hidden: false,
      },
    };

    let verifyOverride = null;
    const bridge = new ChatBridgeConnection({
      relayUrl: base,
      source: makeNoteSource(notes),
      transfers: store,
      appOrigin: app,
      commitNote: async () => "saved",
      allowDirectImageTransfer: true,
      verifyPreparedImage: async (bytes, meta) =>
        verifyOverride ? verifyOverride(bytes, meta) : { ok: true },
      onTransferReady: (record) => readyEvents.push(record),
      fetch: (url, init) =>
        fetch(url, {
          ...init,
          headers: { ...init.headers, origin: app },
        }),
      createSocket: (_url, protocols) =>
        new TabSocket("/connect", protocols, app),
    });

    bridge.resume({
      key: paired.browserKey,
      grant: { vaultId: "vault-1", expiresAt: paired.expiresAt },
      pairingCode: paired.pairingCode,
      codeExpiresAt: paired.codeExpiresAt,
    });
    await expect.poll(() => bridge.state.status).toBe("waiting-for-client");
    const bearer = await signIn(paired.pairingCode);
    await expect.poll(() => bridge.state.status).toBe("paired");

    try {
      // 1. tools/list advertises _meta["openai/fileParams"] with 17 RW tools (including update_entity_aliases from #6749)
      const list = await callMcp(bearer, "tools/list", {});
      expect(list.result.tools).toHaveLength(17);
      const transferTool = list.result.tools.find(
        (t) => t.name === "request_image_transfer",
      );
      expect(transferTool._meta).toEqual({ "openai/fileParams": ["file"] });
      expect(transferTool.inputSchema.properties.file).toMatchObject({
        type: "object",
        required: ["download_url", "file_id"],
      });

      // 2. Happy path direct transfer
      const happy = await callMcp(bearer, "tools/call", {
        name: "request_image_transfer",
        arguments: {
          requestId: "direct-happy-1",
          entityId: "crooked-copper",
          intent: "add",
          roleHint: "exterior",
          file: {
            download_url: `${mockOrigin}/valid.png?token=signed-secret-token`,
            file_id: "file_secret_id_1",
            mime_type: "image/png",
            file_name: "../../tavern\nfront.png",
            name: "ignored-extra-key",
          },
        },
      });
      expect(happy.result, happy.result.content[0].text).toMatchObject({
        isError: false,
      });
      const happyText = happy.result.content[0].text;
      const happyBody = JSON.parse(happyText);
      expect(happyBody).toEqual({
        status: "ready",
        transferId: expect.stringMatching(/^tr_[0-9a-f]{32}$/),
        transferState: "ready",
        entityId: "crooked-copper",
        sourceSha256: VALID_PNG_SHA256,
        mimeType: "image/png",
        width: 200,
        height: 150,
        byteLength: VALID_PNG.byteLength,
        expiresAt: expect.any(Number),
      });
      expect(happyText).not.toMatch(
        /download_url|signed-secret-token|file_secret_id_1|relayTransferToken|"content"/,
      );

      expect(readyEvents).toHaveLength(1);
      expect(readyEvents[0].transferId).toBe(happyBody.transferId);

      // Single-use /transfer/:id returns 404 after browser already pulled it
      const replayPull = await fetch(
        `${base}/transfer/${happyBody.transferId}`,
        {
          headers: {
            origin: app,
            "X-Browser-Secret": paired.browserKey,
            "X-Relay-Transfer-Token": "0".repeat(64),
          },
        },
      );
      expect(replayPull.status).toBe(404);
      expect(replayPull.headers.get("cache-control")).toBe("no-store");
      expect(replayPull.headers.get("x-content-type-options")).toBe("nosniff");
      expect(replayPull.headers.get("referrer-policy")).toBe("no-referrer");

      // CORS preflight on /transfer/:id
      const preflight = await fetch(
        `${base}/transfer/${happyBody.transferId}`,
        {
          method: "OPTIONS",
          headers: { origin: app },
        },
      );
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe(app);

      // get_image_transfer_status reflects ready asset metadata
      const statusRpc = await callMcp(bearer, "tools/call", {
        name: "get_image_transfer_status",
        arguments: { transferId: happyBody.transferId },
      });
      expect(JSON.parse(statusRpc.result.content[0].text)).toMatchObject({
        transferId: happyBody.transferId,
        transferState: "ready",
        asset: {
          mimeType: "image/png",
          width: 200,
          height: 150,
          sourceSha256: VALID_PNG_SHA256,
        },
      });

      // Consuming staged bytes returns exact PNG payload
      const consumed = store.consume(
        happyBody.transferId,
        {
          sessionKey: paired.browserKey,
          vaultId: "vault-1",
          entityId: "crooked-copper",
        },
        Date.now(),
      );
      expect(consumed.ok).toBe(true);
      if (consumed.ok) {
        expect(consumed.payload.bytes).toEqual(VALID_PNG);
      }

      // 3. Duplicate requestId replay returns original ready receipt without re-staging
      const dupReply = await callMcp(bearer, "tools/call", {
        name: "request_image_transfer",
        arguments: {
          requestId: "direct-happy-1",
          entityId: "crooked-copper",
          intent: "add",
          roleHint: "exterior",
          file: {
            download_url: `${mockOrigin}/valid2.png`,
            file_id: "file_secret_id_2",
          },
        },
      });
      expect(dupReply.result.isError).toBe(false);
      expect(JSON.parse(dupReply.result.content[0].text)).toEqual(happyBody);
      expect(readyEvents).toHaveLength(1);

      // Same requestId with different base args -> conflict
      const conflictReply = await callMcp(bearer, "tools/call", {
        name: "request_image_transfer",
        arguments: {
          requestId: "direct-happy-1",
          entityId: "crooked-copper",
          intent: "replace",
          targetImageId: "img_1",
          file: {
            download_url: `${mockOrigin}/valid2.png`,
            file_id: "file_secret_id_3",
          },
        },
      });
      expect(conflictReply.result.isError).toBe(true);
      expect(JSON.parse(conflictReply.result.content[0].text).status).toBe(
        "conflict",
      );

      // 4. Malformed file param falls back to Path B handoff without echoing raw value
      const fallback = await callMcp(bearer, "tools/call", {
        name: "request_image_transfer",
        arguments: {
          requestId: "fallback-1",
          entityId: "crooked-copper",
          intent: "add",
          file: "chat_upload",
        },
      });
      expect(fallback.result.isError).toBe(false);
      const fallbackText = fallback.result.content[0].text;
      expect(fallbackText).not.toContain("chat_upload");
      expect(JSON.parse(fallbackText)).toMatchObject({
        status: "saved",
        transferState: "awaiting_upload",
        fallbackReason: "file_param_not_hydrated",
        handoffUrl: expect.stringContaining("?imageTransfer=tr_"),
      });

      // 5. SSRF URL rejections hit zero mock fetches
      const fetchesBeforeSsrf = mockFetches.length;
      for (const badUrl of [
        "http://files.oaiusercontent.com/a.png",
        "https://files.oaiusercontent.com:8443/a.png",
        "https://user:pass@files.oaiusercontent.com/a.png",
        "https://@files.oaiusercontent.com/a.png",
        "https://files.oaiusercontent.com./a.png",
        "https://127.0.0.1/a.png",
        "https://2130706433/a.png",
        "https://[::1]/a.png",
        "https://evil.example.com/a.png",
      ]) {
        const ssrf = await callMcp(bearer, "tools/call", {
          name: "request_image_transfer",
          arguments: {
            requestId: `ssrf-${badUrl}`,
            entityId: "crooked-copper",
            intent: "add",
            file: { download_url: badUrl, file_id: "f_ssrf" },
          },
        });
        expect(ssrf.result.isError).toBe(true);
        const body = JSON.parse(ssrf.result.content[0].text);
        expect(body).toMatchObject({
          status: "unavailable",
          transferState: "failed",
          errorCode: "disallowed_host",
        });
        expect(ssrf.result.content[0].text).not.toContain(badUrl);
      }
      expect(mockFetches.length).toBe(fetchesBeforeSsrf);

      // 6. Redirect, oversize, and SVG/HTML rejections
      for (const [path, expectedCode] of [
        ["/redirect", "redirect_blocked"],
        ["/oversize-header", "too_large"],
        ["/oversize-stream", "too_large"],
        ["/svg", "unsupported_mime"],
        ["/html", "unsupported_mime"],
      ]) {
        const rejected = await callMcp(bearer, "tools/call", {
          name: "request_image_transfer",
          arguments: {
            requestId: `neg-${path}`,
            entityId: "crooked-copper",
            intent: "add",
            file: { download_url: `${mockOrigin}${path}`, file_id: "f_neg" },
          },
        });
        expect(rejected.result.isError).toBe(true);
        expect(JSON.parse(rejected.result.content[0].text)).toMatchObject({
          status: "unavailable",
          transferState: "failed",
          errorCode: expectedCode,
        });
      }

      // 7. Browser verifyPreparedImage failure marks transfer failed cleanly
      verifyOverride = async () => ({
        ok: false,
        errorCode: "converted_exceeds_backup_limit",
        message: "Converted image exceeds the 5 MiB vault backup limit.",
      });
      const verifyFail = await callMcp(bearer, "tools/call", {
        name: "request_image_transfer",
        arguments: {
          requestId: "verify-fail-1",
          entityId: "crooked-copper",
          intent: "add",
          file: { download_url: `${mockOrigin}/valid.png`, file_id: "f_vf" },
        },
      });
      verifyOverride = null;
      expect(verifyFail.result.isError).toBe(true);
      expect(JSON.parse(verifyFail.result.content[0].text)).toMatchObject({
        status: "failed",
        transferState: "failed",
        errorCode: "converted_exceeds_backup_limit",
      });
    } finally {
      bridge.disconnect();
    }
  });

  it("refuses to fetch download_url when the paired tab is asleep or offline", async () => {
    const sleeper = await openPair();
    const bearer = await signIn(sleeper.pairingCode);
    // Connect a tab socket that ignores PROBE frames (simulates frozen background tab)
    await new Promise((resolve, reject) => {
      const ws = new TabSocket(
        "/connect",
        ["cc-relay", sleeper.browserKey],
        app,
      );
      ws.onerror = () => reject(new Error("ws error"));
      ws.onmessage = ({ data }) => {
        const msg = JSON.parse(data);
        if (msg.type === "state" && msg.client) resolve();
      };
    });

    const fetchesBefore = mockFetches.length;
    const offlineReply = await callMcp(bearer, "tools/call", {
      name: "request_image_transfer",
      arguments: {
        requestId: "offline-1",
        entityId: "crooked-copper",
        intent: "add",
        file: {
          download_url: `${mockOrigin}/valid.png?secret=must-never-fetch`,
          file_id: "f_offline",
        },
      },
    });
    expect(offlineReply.result.isError).toBe(true);
    expect(JSON.parse(offlineReply.result.content[0].text)).toMatchObject({
      status: "unavailable",
      transferState: "failed",
      errorCode: "tab_offline",
    });
    expect(mockFetches.length).toBe(fetchesBefore);
  });

  it("refuses to fetch download_url when the tab is hidden or lacks direct-transfer consent", async () => {
    const scenarios = [
      {
        name: "hidden tab",
        isForeground: () => false,
        allowDirectImageTransfer: true,
        expectedCode: "tab_offline",
      },
      {
        name: "consent disabled",
        isForeground: () => true,
        allowDirectImageTransfer: false,
        expectedCode: "consent_required",
      },
    ];

    for (const scenario of scenarios) {
      const paired = await openPair();
      const notes = {
        "crooked-copper": {
          id: "crooked-copper",
          title: "The Crooked Copper",
          type: "location",
          aliases: [],
          labels: [],
          content: "A riverside tavern.",
          lore: "",
          hidden: false,
        },
      };
      const bridge = new ChatBridgeConnection({
        relayUrl: base,
        source: makeNoteSource(notes),
        transfers: new InMemoryTransferSessionStore(),
        appOrigin: app,
        commitNote: async () => "saved",
        isForeground: scenario.isForeground,
        allowDirectImageTransfer: scenario.allowDirectImageTransfer,
        fetch: (url, init) =>
          fetch(url, {
            ...init,
            headers: { ...init.headers, origin: app },
          }),
        createSocket: (_url, protocols) =>
          new TabSocket("/connect", protocols, app),
      });

      bridge.resume({
        key: paired.browserKey,
        grant: { vaultId: "vault-1", expiresAt: paired.expiresAt },
        pairingCode: paired.pairingCode,
        codeExpiresAt: paired.codeExpiresAt,
      });
      await expect.poll(() => bridge.state.status).toBe("waiting-for-client");
      const bearer = await signIn(paired.pairingCode);
      await expect.poll(() => bridge.state.status).toBe("paired");

      try {
        const fetchesBefore = mockFetches.length;
        const reply = await callMcp(bearer, "tools/call", {
          name: "request_image_transfer",
          arguments: {
            requestId: `gate-${scenario.expectedCode}`,
            entityId: "crooked-copper",
            intent: "add",
            file: {
              download_url: `${mockOrigin}/valid.png?secret=${scenario.expectedCode}`,
              file_id: `f_${scenario.expectedCode}`,
            },
          },
        });
        expect(reply.result.isError).toBe(true);
        expect(JSON.parse(reply.result.content[0].text)).toMatchObject({
          status: "unavailable",
          transferState: "failed",
          errorCode: scenario.expectedCode,
        });
        expect(mockFetches.length).toBe(fetchesBefore);
      } finally {
        bridge.disconnect();
      }
    }
  });

  it("says why a file URL was refused without leaking the URL", async () => {
    const secret = "SECRET-sig";
    const cases = [
      [
        `https://files.example.com/${secret}?sig=${secret}`,
        "unapproved_host",
        "files.example.com",
      ],
      [
        `https://FILES.oaiusercontent.com.evil.example/${secret}`,
        "unapproved_host",
        "files.oaiusercontent.com.evil.example",
      ],
      [`https://${secret}/a.png`, "unapproved_host", undefined],
      [
        `http://files.oaiusercontent.com/${secret}`,
        "scheme",
        "files.oaiusercontent.com",
      ],
      [
        `https://files.oaiusercontent.com:8443/${secret}`,
        "port",
        "files.oaiusercontent.com",
      ],
      [
        `https://files.oaiusercontent.com./${secret}`,
        "trailing_dot",
        "files.oaiusercontent.com",
      ],
      [
        `https://${secret}:${secret}@files.oaiusercontent.com/a`,
        "userinfo",
        "files.oaiusercontent.com",
      ],
      [
        "https://@files.oaiusercontent.com/a",
        "userinfo",
        "files.oaiusercontent.com",
      ],
      [`https://169.254.169.254/${secret}`, "ip_literal", undefined],
      [`https://[::1]/${secret}`, "ip_literal", undefined],
      [`sandbox://${secret}.example.com/a.png`, "scheme", undefined],
      [`data:image/png;base64,${secret}`, "scheme", undefined],
      [`/mnt/data/${secret}.png`, "malformed", undefined],
    ];
    // The tool sends these to the local handoff before the URL is checked.
    for (const url of ["", ` https://files.oaiusercontent.com/${secret}`]) {
      expect(validateFileDownloadUrl(url)).toMatchObject({
        ok: false,
        reason: "malformed",
      });
    }
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      for (const [url, reason, host] of cases) {
        log.mockClear();
        const response = await apiHandler.fetch(
          new Request("https://relay.codexcryptica.com/mcp", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "tools/call",
              params: {
                name: "request_image_transfer",
                arguments: {
                  requestId: "why-1",
                  entityId: "crooked-copper",
                  intent: "add",
                  file: {
                    download_url: url,
                    file_id: `f_${secret}`,
                    file_name: `${secret}.png`,
                  },
                },
              },
            }),
          }),
          { ORIGIN: "https://relay.codexcryptica.com" },
          {
            auth: { scope: ["vault:read", "vault:write"] },
            props: { session: "s1", client: "c1", canWrite: true },
          },
        );
        const { result } = await response.json();
        const body = JSON.parse(result.content[0].text);
        expect(result.isError).toBe(true);
        expect(body.errorCode).toBe("disallowed_host");
        expect([url, body.reason, body.host]).toEqual([url, reason, host]);
        expect(body.message).toContain("without file");
        expect(log).toHaveBeenCalledExactlyOnceWith({
          kind: "direct_image",
          refused: reason,
          host,
        });
        expect(
          (
            result.content[0].text + JSON.stringify(log.mock.calls)
          ).toLowerCase(),
        ).not.toContain(secret.toLowerCase());
      }
    } finally {
      log.mockRestore();
    }
  });

  it("ignores IMAGE_FETCH_TEST_ORIGIN on HTTPS ORIGIN, allows *.oaiusercontent.com and exact Azure extras safely, and enforces size/timeout limits", async () => {
    // IMAGE_FETCH_TEST_ORIGIN is ignored whenever env.ORIGIN is https://...
    const prodEnv = {
      ORIGIN: "https://relay.codexcryptica.com",
      IMAGE_FETCH_TEST_ORIGIN: mockOrigin,
      OPENAI_EXTRA_FILE_HOSTS:
        "oaisdmntprdenmarkeast.blob.core.windows.net, evil.example.com, 127.0.0.1, evil.blob.core.windows.net, *.blob.core.windows.net, oaisdmntpr.blob.core.windows.net",
    };
    expect(
      validateFileDownloadUrl(`${mockOrigin}/valid.png`, prodEnv),
    ).toMatchObject({
      ok: false,
      errorCode: "disallowed_host",
    });
    // Subdomains of oaiusercontent.com are allowed without extra config.
    for (const url of [
      "https://files.oaiusercontent.com/file-1",
      "https://sdmntprnortheu.oaiusercontent.com/file-1",
      "https://regional.files.oaiusercontent.com/file-1",
    ]) {
      expect(validateFileDownloadUrl(url, {}).ok).toBe(true);
    }
    // Configured exact regional Azure host is allowed.
    expect(
      validateFileDownloadUrl(
        "https://oaisdmntprdenmarkeast.blob.core.windows.net/file-1",
        prodEnv,
      ).ok,
    ).toBe(true);
    // Unconfigured Azure hosts, bare apex, hyphen-edge labels, and bad entries are refused.
    for (const host of [
      "oaiusercontent.com",
      "evil-oaiusercontent.com",
      "-bad.oaiusercontent.com",
      "bad-.oaiusercontent.com",
      "evil.example.com",
      "evil.blob.core.windows.net",
      "oaisdmntpr.blob.core.windows.net",
      "oaisdmntprevil.blob.core.windows.net",
    ]) {
      expect(
        validateFileDownloadUrl(`https://${host}/file-1`, prodEnv),
      ).toMatchObject({ ok: false, errorCode: "disallowed_host", host });
    }
    const overlongOaiHost = `${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.oaiusercontent.com`;
    expect(
      validateFileDownloadUrl(`https://${overlongOaiHost}/file-1`, prodEnv),
    ).toMatchObject({
      ok: false,
      errorCode: "disallowed_host",
      reason: "unapproved_host",
    });
    expect(
      validateFileDownloadUrl(
        "https://oaisdmntprdenmarkeast.blob.core.windows.net/file-1",
        {},
      ),
    ).toMatchObject({
      ok: false,
      errorCode: "disallowed_host",
      reason: "unapproved_host",
      host: "oaisdmntprdenmarkeast.blob.core.windows.net",
    });

    // Oversized input on an approved regional oaiusercontent.com host returns too_large
    // independently of host approval, while a valid WebP under 10 MiB succeeds.
    const oversizeRes = await fetchBoundedImage(
      "https://sdmntprnortheu.oaiusercontent.com/ashford-map.png",
      {},
      async () =>
        new Response(new Uint8Array(16), {
          status: 200,
          headers: { "Content-Length": String(13_452_265) },
        }),
    );
    expect(oversizeRes).toMatchObject({
      ok: false,
      errorCode: "too_large",
    });

    const validWebpBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    const validWebpRes = await fetchBoundedImage(
      "https://sdmntprnortheu.oaiusercontent.com/ashford-map.webp",
      {},
      async () =>
        new Response(validWebpBytes, {
          status: 200,
          headers: { "Content-Type": "image/webp" },
        }),
    );
    expect(validWebpRes).toMatchObject({
      ok: true,
      mimeType: "image/webp",
    });

    // apiHandler with https ORIGIN rejects mockOrigin even if IMAGE_FETCH_TEST_ORIGIN is set
    const rpcRes = await apiHandler.fetch(
      new Request("https://relay.codexcryptica.com/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "request_image_transfer",
            arguments: {
              requestId: "prod-gate-1",
              entityId: "crooked-copper",
              intent: "add",
              file: {
                download_url: `${mockOrigin}/valid.png`,
                file_id: "f_prod",
              },
            },
          },
        }),
      }),
      prodEnv,
      {
        auth: { scope: ["vault:read", "vault:write"] },
        props: { session: "s1", client: "c1", canWrite: true },
      },
    );
    const rpcJson = await rpcRes.json();
    expect(rpcJson.result.isError).toBe(true);
    expect(JSON.parse(rpcJson.result.content[0].text).errorCode).toBe(
      "disallowed_host",
    );

    // Timeout simulation in fetchBoundedImage
    const timeoutRes = await fetchBoundedImage(
      "https://files.oaiusercontent.com/slow.png",
      {},
      async () => {
        const err = new Error("Aborted due to timeout");
        err.name = "TimeoutError";
        throw err;
      },
    );
    expect(timeoutRes).toMatchObject({
      ok: false,
      errorCode: "fetch_timeout",
    });
  });

  it("wipes DO buffer on bad token, socket disconnect, revoke, alarm, capacity limit, and logs redacted telemetry only", async () => {
    const stored = new Map();
    const socketsList = [];
    const logs = [];
    const logSpy = vi.spyOn(console, "log").mockImplementation((entry) => {
      logs.push(entry);
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(VALID_PNG, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        }),
    );

    try {
      const relay = new Relay(
        {
          storage: {
            get: async (key) => stored.get(key),
            put: async (key, value) => void stored.set(key, value),
            deleteAll: async () => stored.clear(),
            setAlarm: vi.fn(),
            deleteAlarm: vi.fn(),
          },
          getWebSockets: () => socketsList,
          acceptWebSocket: (ws) => socketsList.push(ws),
        },
        {
          ORIGIN: "http://127.0.0.1:8787",
          IMAGE_FETCH_TEST_ORIGIN: mockOrigin,
        },
      );

      await relay.open({ browser: "b-secret", code: "c-secret" });
      await relay.claim({
        secret: "c-secret",
        client: { id: "client-1", name: "ChatGPT", canWrite: true },
      });

      let onIngest = null;
      const tab = {
        readyState: 1,
        close: vi.fn(),
        send(raw) {
          const msg = JSON.parse(raw);
          if (msg.type === "read" && msg.name === "awake") {
            relay.webSocketMessage(
              tab,
              JSON.stringify({
                id: msg.id,
                text: JSON.stringify({
                  visible: true,
                  directTransferConsented: true,
                }),
              }),
            );
          } else if (
            msg.type === "read" &&
            msg.name === "ingest_image_transfer"
          ) {
            onIngest?.(msg, JSON.parse(msg.value));
          }
        },
      };
      socketsList.push(tab);

      // 1. Bad token wipes staged buffer immediately (fail-closed)
      let badTokenPullStatus;
      let retryGoodTokenStatus;
      onIngest = (msg, payload) => {
        void (async () => {
          badTokenPullStatus = (
            await relay.pullTransfer(
              payload.transferId,
              "b-secret",
              "f".repeat(64),
            )
          ).status;
          retryGoodTokenStatus = (
            await relay.pullTransfer(
              payload.transferId,
              "b-secret",
              payload.relayTransferToken,
            )
          ).status;
          relay.webSocketMessage(
            tab,
            JSON.stringify({ id: msg.id, text: '{"status":"failed"}' }),
          );
        })();
      };
      await relay.directTransfer({
        client: "client-1",
        command: { requestId: "r1", entityId: "crooked-copper", intent: "add" },
        downloadUrl: `${mockOrigin}/valid.png?sig=secret-query`,
        fileName: "secret-file.png",
      });
      expect(badTokenPullStatus).toBe(403);
      expect(retryGoodTokenStatus).toBe(404);
      expect(relay.stagedTransfers.size).toBe(0);
      expect(relay.stagedTransferBytes).toBe(0);

      // 1b. Concurrent pullTransfer calls: one succeeds (200), the second returns 404 (never 500)
      let concurrentStatuses = [];
      onIngest = (msg, payload) => {
        void (async () => {
          const [pullA, pullB] = await Promise.all([
            relay.pullTransfer(
              payload.transferId,
              "b-secret",
              payload.relayTransferToken,
            ),
            relay.pullTransfer(
              payload.transferId,
              "b-secret",
              payload.relayTransferToken,
            ),
          ]);
          concurrentStatuses = [pullA.status, pullB.status].sort();
          relay.webSocketMessage(
            tab,
            JSON.stringify({ id: msg.id, text: '{"status":"failed"}' }),
          );
        })();
      };
      await relay.directTransfer({
        client: "client-1",
        command: {
          requestId: "r-concurrent",
          entityId: "crooked-copper",
          intent: "add",
        },
        downloadUrl: `${mockOrigin}/valid.png`,
      });
      expect(concurrentStatuses).toEqual([200, 404]);

      // 2. Socket disconnect mid-pull wipes buffer & returns 503
      onIngest = () => {
        expect(relay.stagedTransfers.size).toBe(1);
        expect(relay.stagedTransferBytes).toBe(VALID_PNG.byteLength);
        relay.webSocketClose(tab);
      };
      const disconnectedRes = await relay.directTransfer({
        client: "client-1",
        command: { requestId: "r2", entityId: "crooked-copper", intent: "add" },
        downloadUrl: `${mockOrigin}/valid.png?sig=secret-query`,
        fileName: "secret-file.png",
      });
      expect(disconnectedRes.status).toBe(503);
      expect(relay.stagedTransfers.size).toBe(0);
      expect(relay.stagedTransferBytes).toBe(0);

      // 3. Buffer capacity limit (>= 2 active) returns 429 transfer_busy
      const pendingIngests = [];
      onIngest = (msg) => pendingIngests.push(msg.id);
      const t1 = relay.directTransfer({
        client: "client-1",
        command: { requestId: "r3", entityId: "crooked-copper", intent: "add" },
        downloadUrl: `${mockOrigin}/valid.png`,
      });
      const t2 = relay.directTransfer({
        client: "client-1",
        command: { requestId: "r4", entityId: "crooked-copper", intent: "add" },
        downloadUrl: `${mockOrigin}/valid.png`,
      });
      await expect.poll(() => relay.stagedTransfers.size).toBe(2);
      const busy = await relay.directTransfer({
        client: "client-1",
        command: { requestId: "r5", entityId: "crooked-copper", intent: "add" },
        downloadUrl: `${mockOrigin}/valid.png`,
      });
      expect(busy.status).toBe(429);
      expect((await busy.json()).errorCode).toBe("transfer_busy");

      // 4. Revoke / alarm purges all staged transfers and returns 410
      await relay.alarm();
      expect(relay.stagedTransfers.size).toBe(0);
      expect(relay.stagedTransferBytes).toBe(0);
      expect((await t1).status).toBe(410);
      expect((await t2).status).toBe(410);

      // 5. Console telemetry never logs URL, query params, token, filename, entityId, or bytes
      const serializedLogs = JSON.stringify(logs);
      expect(serializedLogs).not.toMatch(
        /secret-query|secret-file|crooked-copper|valid\.png|downloadUrl/,
      );
      expect(logs.some((entry) => entry.kind === "direct_image")).toBe(true);
    } finally {
      logSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });

  it("aborts in-flight upstream fetches, purges staged bytes on consent revocation, and notifies tab on pull timeout", async () => {
    const stored = new Map();
    const socketsList = [];
    const relay = new Relay(
      {
        storage: {
          get: async (key) => stored.get(key),
          put: async (key, value) => void stored.set(key, value),
          deleteAll: async () => stored.clear(),
          setAlarm: vi.fn(),
          deleteAlarm: vi.fn(),
        },
        getWebSockets: () => socketsList,
        acceptWebSocket: (ws) => socketsList.push(ws),
      },
      {
        ORIGIN: "http://127.0.0.1:8787",
        IMAGE_FETCH_TEST_ORIGIN: mockOrigin,
      },
    );

    await relay.open({ browser: "b-secret", code: "c-secret" });
    await relay.claim({
      secret: "c-secret",
      client: { id: "client-1", name: "ChatGPT", canWrite: true },
    });

    const sentToTab = [];
    let onIngest = null;
    const tab = {
      readyState: 1,
      close: vi.fn(),
      send(raw) {
        const msg = JSON.parse(raw);
        sentToTab.push(msg);
        if (msg.type === "read" && msg.name === "awake") {
          relay.webSocketMessage(
            tab,
            JSON.stringify({
              id: msg.id,
              text: JSON.stringify({
                visible: true,
                directTransferConsented: true,
              }),
            }),
          );
        } else if (
          msg.type === "read" &&
          msg.name === "ingest_image_transfer"
        ) {
          onIngest?.(msg, JSON.parse(msg.value));
        }
      },
    };
    socketsList.push(tab);

    // 1. Mid-flight consent revocation during upstream fetch aborts fetch and stages zero bytes
    let upstreamSignal = null;
    let notifyFetchStarted = null;
    const fetchStarted = new Promise((resolve) => {
      notifyFetchStarted = resolve;
    });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((url, init) => {
        if (String(url).startsWith(mockOrigin)) {
          upstreamSignal = init?.signal ?? null;
          notifyFetchStarted?.();
          return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener(
              "abort",
              () =>
                reject(
                  Object.assign(new Error("aborted"), { name: "AbortError" }),
                ),
              { once: true },
            );
          });
        }
        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      });

    try {
      const transferPromise = relay.directTransfer({
        client: "client-1",
        command: {
          requestId: "r-revoke-fetch",
          entityId: "crooked-copper",
          intent: "add",
        },
        downloadUrl: `${mockOrigin}/valid.png`,
      });
      await fetchStarted;
      relay.webSocketMessage(
        tab,
        JSON.stringify({ type: "revoke_direct_image_transfer" }),
      );
      const revokedRes = await transferPromise;
      expect(upstreamSignal?.aborted).toBe(true);
      expect(revokedRes.status).toBe(403);
      expect((await revokedRes.json()).errorCode).toBe("consent_required");
      expect(relay.stagedTransfers.size).toBe(0);
      expect(relay.stagedTransferBytes).toBe(0);
      expect(
        sentToTab.some(
          (msg) => msg.type === "read" && msg.name === "ingest_image_transfer",
        ),
      ).toBe(false);
    } finally {
      fetchSpy.mockRestore();
    }

    // 2. Consent revocation after staging purges the buffer immediately and returns 403
    onIngest = () => {
      expect(relay.stagedTransfers.size).toBe(1);
      relay.webSocketMessage(
        tab,
        JSON.stringify({ type: "revoke_direct_image_transfer" }),
      );
    };
    const revokedStagedRes = await relay.directTransfer({
      client: "client-1",
      command: {
        requestId: "r-revoke-staged",
        entityId: "crooked-copper",
        intent: "add",
      },
      downloadUrl: `${mockOrigin}/valid.png`,
    });
    expect(revokedStagedRes.status).toBe(403);
    expect((await revokedStagedRes.json()).errorCode).toBe("consent_required");
    expect(relay.stagedTransfers.size).toBe(0);
    expect(relay.stagedTransferBytes).toBe(0);

    // 3. Pull hold timeout sends cancel_direct_transfer to the tab and purges staged bytes
    sentToTab.length = 0;
    let timedOutTransferId = null;
    vi.useFakeTimers();
    try {
      onIngest = (_msg, payload) => {
        timedOutTransferId = payload.transferId;
      };
      const timeoutPromise = relay.directTransfer({
        client: "client-1",
        command: {
          requestId: "r-timeout",
          entityId: "crooked-copper",
          intent: "add",
        },
        downloadUrl: `${mockOrigin}/valid.png`,
      });
      await vi.waitFor(() => {
        expect(timedOutTransferId).not.toBeNull();
      });
      await vi.advanceTimersByTimeAsync(15_000);
      const timeoutRes = await timeoutPromise;
      expect(timeoutRes.status).toBe(503);
      expect(relay.stagedTransfers.size).toBe(0);
      expect(
        sentToTab.some(
          (msg) =>
            msg.type === "cancel_direct_transfer" &&
            msg.transferId === timedOutTransferId,
        ),
      ).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
