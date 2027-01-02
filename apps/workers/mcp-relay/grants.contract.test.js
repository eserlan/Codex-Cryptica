import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
// fallow-ignore-next-line boundary-violation
import { ConnectRequests } from "chat-bridge-engine";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { unstable_dev, unstable_readConfig } from "wrangler";
import { GrantMetadataStore, isMultiVaultEnabled } from "./grants.js";
import { Relay } from "./relay.js";

const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const app = "https://app.example.org";
const password = randomBytes(32).toString("hex");
const file = (name) => fileURLToPath(new URL(name, import.meta.url));

async function availablePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function startWorker(vars = {}) {
  const port = await availablePort();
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
      CALLBACK: callback,
      PILOT_SECRET: password,
      APP_ORIGIN: app,
      ...vars,
    },
    experimental: { disableExperimentalWarning: true, testMode: true },
  });
  return { base, stop: () => worker.stop() };
}

async function pairClient(base, { clientName = "ChatGPT" } = {}) {
  const reg = await fetch(base + "/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: clientName,
      redirect_uris: [callback],
      token_endpoint_auth_method: "none",
    }),
  });
  const { client_id: clientId } = await reg.json();

  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callback,
    response_type: "code",
    scope: "vault:read vault:write",
    state: "st",
    resource: base + "/mcp",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  const authRes = await fetch(base + "/authorize?" + query);
  const html = await authRes.text();
  const ticket = html.match(/#connect=([^"]+)"/)[1];

  const pairRes = await fetch(base + "/pair", {
    method: "POST",
    headers: { origin: app },
    body: new URLSearchParams({ secret: password }),
  });
  const { browserKey, pairingCode, expiresAt } = await pairRes.json();

  return { clientId, ticket, browserKey, pairingCode, expiresAt };
}

describe("MCP Relay /grants/sync & MULTI_VAULT_ENABLED gating", () => {
  it("enables MULTI_VAULT_ENABLED in staging and keeps production false in wrangler.toml", () => {
    const staging = unstable_readConfig({
      config: file("wrangler.toml"),
      env: "staging",
    });
    const production = unstable_readConfig({
      config: file("wrangler.toml"),
      env: "production",
    });
    expect(staging.vars.MULTI_VAULT_ENABLED).toBe("true");
    expect(production.vars.MULTI_VAULT_ENABLED).toBe("false");
    expect(isMultiVaultEnabled(staging.vars)).toBe(true);
    expect(isMultiVaultEnabled(production.vars)).toBe(false);
    expect(isMultiVaultEnabled({ MULTI_VAULT_ENABLED: "true" })).toBe(true);
  });

  describe("when MULTI_VAULT_ENABLED is false (default)", () => {
    let relay;
    beforeAll(async () => {
      relay = await startWorker({ MULTI_VAULT_ENABLED: "false" });
    }, 60_000);
    afterAll(() => relay?.stop());

    it("returns 404 on POST /grants/sync", async () => {
      const { browserKey, pairingCode, ticket } = await pairClient(relay.base);
      const requests = new ConnectRequests({
        relayUrl: relay.base,
        fetch: (url, init) => fetch(url, { ...init, headers: { origin: app } }),
      });
      expect((await requests.approve(ticket, pairingCode)).ok).toBe(true);

      const res = await fetch(relay.base + "/grants/sync", {
        method: "POST",
        headers: { origin: app },
        body: new URLSearchParams({
          key: browserKey,
          payload: JSON.stringify({
            version: 1,
            grants: [
              {
                grantId: "g1",
                vaultId: "v1",
                scope: "read",
                expiresAt: Date.now() + 60_000,
              },
            ],
          }),
        }),
      });
      expect(res.status).toBe(404);
    });
  });

  describe("when MULTI_VAULT_ENABLED is true", () => {
    let relay;
    beforeAll(async () => {
      relay = await startWorker({ MULTI_VAULT_ENABLED: "true" });
    }, 60_000);
    afterAll(() => relay?.stop());

    it("accepts valid sync, broadcasts grantVersion, rejects replay (409), bad secret/origin (403), extra fields (400), clamps expiresAt, and clears on /revoke", async () => {
      const { browserKey, pairingCode, ticket, expiresAt } = await pairClient(
        relay.base,
      );

      // Approve with optional initialGrant summary
      const initialGrant = {
        grantId: "g-init",
        vaultId: "vault-a",
        scope: "read",
        expiresAt: expiresAt + 5000,
      };
      const approveRes = await fetch(relay.base + "/approve", {
        method: "POST",
        headers: { origin: app },
        body: new URLSearchParams({
          request: ticket,
          code: pairingCode,
          initialGrant: JSON.stringify(initialGrant),
        }),
      });
      expect(approveRes.status).toBe(200);

      // Connect WebSocket and observe grantVersion on initial state message
      const ws = new WebSocket(relay.base.replace(/^http/, "ws") + "/connect", {
        protocols: ["cc-relay", browserKey],
        headers: { origin: app },
      });
      const messages = [];
      await new Promise((resolve) => {
        ws.onmessage = (event) => {
          messages.push(JSON.parse(event.data));
          if (messages.length === 1) resolve();
        };
      });
      expect(messages[0]).toMatchObject({
        type: "state",
        grantVersion: 1,
      });

      // Rejects replay of version <= storedVersion (1)
      const replayRes = await fetch(relay.base + "/grants/sync", {
        method: "POST",
        headers: { origin: app },
        body: new URLSearchParams({
          key: browserKey,
          payload: JSON.stringify({
            version: 1,
            grants: [initialGrant],
          }),
        }),
      });
      expect(replayRes.status).toBe(409);
      expect(await replayRes.json()).toMatchObject({ currentVersion: 1 });

      // Rejects non-APP_ORIGIN
      const badOriginRes = await fetch(relay.base + "/grants/sync", {
        method: "POST",
        headers: { origin: "https://evil.example" },
        body: new URLSearchParams({
          key: browserKey,
          payload: JSON.stringify({ version: 2, grants: [] }),
        }),
      });
      expect(badOriginRes.status).toBe(403);

      // Rejects wrong browser secret
      const [sessionUuid] = browserKey.split(".");
      const badSecretRes = await fetch(relay.base + "/grants/sync", {
        method: "POST",
        headers: { origin: app },
        body: new URLSearchParams({
          key: `${sessionUuid}.${"0".repeat(64)}`,
          payload: JSON.stringify({ version: 2, grants: [] }),
        }),
      });
      expect(badSecretRes.status).toBe(403);

      // Rejects extra/vaultName/lore fields
      const extraFieldRes = await fetch(relay.base + "/grants/sync", {
        method: "POST",
        headers: { origin: app },
        body: new URLSearchParams({
          key: browserKey,
          payload: JSON.stringify({
            version: 2,
            grants: [
              {
                grantId: "g-init",
                vaultId: "vault-a",
                vaultName: "Secret World",
                scope: "read",
                expiresAt: Date.now() + 60_000,
              },
            ],
          }),
        }),
      });
      expect(extraFieldRes.status).toBe(400);

      // Valid sync with version 2 clamps expiresAt to session.until and broadcasts state
      const farFuture = Date.now() + 365 * 24 * 60 * 60 * 1000;
      const syncPromise = new Promise((resolve) => {
        ws.onmessage = (event) => resolve(JSON.parse(event.data));
      });
      const validRes = await fetch(relay.base + "/grants/sync", {
        method: "POST",
        headers: { origin: app },
        body: new URLSearchParams({
          key: browserKey,
          payload: JSON.stringify({
            version: 2,
            grants: [
              {
                grantId: "g-init",
                vaultId: "vault-a",
                scope: "read_write",
                expiresAt: farFuture,
              },
            ],
          }),
        }),
      });
      expect(validRes.status).toBe(200);
      const syncedBody = await validRes.json();
      expect(syncedBody.version).toBe(2);
      expect(syncedBody.grants[0].expiresAt).toBeLessThan(farFuture);
      expect(await syncPromise).toMatchObject({
        type: "state",
        grantVersion: 2,
      });

      // Revoking session clears grants and ends WebSocket
      const revokeRes = await fetch(relay.base + "/revoke", {
        method: "POST",
        headers: { origin: app },
        body: new URLSearchParams({ key: browserKey }),
      });
      expect(revokeRes.status).toBe(204);
      ws.close();

      // Gone session rejects further syncs
      const afterRevokeRes = await fetch(relay.base + "/grants/sync", {
        method: "POST",
        headers: { origin: app },
        body: new URLSearchParams({
          key: browserKey,
          payload: JSON.stringify({ version: 3, grants: [] }),
        }),
      });
      expect(afterRevokeRes.status).toBe(410);
    });
  });

  it("rejects scope escalation above session.client.canWrite and enforces grants ceiling in Relay DO", async () => {
    const stored = new Map();
    const sockets = [];
    const storage = {
      get: async (key) => stored.get(key),
      put: async (key, value) => void stored.set(key, value),
      deleteAll: async () => stored.clear(),
      setAlarm: vi.fn(),
      deleteAlarm: vi.fn(),
    };
    const relay = new Relay(
      {
        storage,
        getWebSockets: () => sockets,
        acceptWebSocket: (ws) => sockets.push(ws),
      },
      { MULTI_VAULT_ENABLED: "true" },
    );

    await relay.fetch(
      new Request("https://relay/open", {
        method: "POST",
        body: JSON.stringify({ browser: "b", code: "c", session: "s1" }),
      }),
    );
    await relay.fetch(
      new Request("https://relay/claim", {
        method: "POST",
        body: JSON.stringify({
          secret: "c",
          client: { id: "client-1", name: "ChatGPT", canWrite: false },
        }),
      }),
    );

    const escalationRes = await relay.fetch(
      new Request("https://relay/grants/sync", {
        method: "POST",
        body: JSON.stringify({
          secret: "b",
          payload: {
            version: 1,
            grants: [
              {
                grantId: "g1",
                vaultId: "vault-a",
                scope: "read_write",
                expiresAt: Date.now() + 60_000,
              },
            ],
          },
        }),
      }),
    );
    expect(escalationRes.status).toBe(403);

    // Valid read grant succeeds
    const readSyncRes = await relay.fetch(
      new Request("https://relay/grants/sync", {
        method: "POST",
        body: JSON.stringify({
          secret: "b",
          payload: {
            version: 1,
            grants: [
              {
                grantId: "g1",
                vaultId: "vault-a",
                scope: "read",
                expiresAt: Date.now() + 60_000,
              },
            ],
          },
        }),
      }),
    );
    expect(readSyncRes.status).toBe(200);

    // GrantMetadataStore ceiling check refuses ungranted vault and write on read grant
    const store = new GrantMetadataStore(storage);
    await store.load();
    expect(store.allowsSync({ name: "get_entity" }, "vault-a")).toBe(true);
    expect(store.allowsSync({ name: "get_entity" }, "vault-b")).toBe(false);
    expect(store.allowsSync({ name: "update_entity" }, "vault-a")).toBe(false);
    const allows = (name) => store.allowsSync({ name }, "vault-a");
    expect(allows("list_relationships")).toBe(true);
    expect(allows("update_relationship")).toBe(false);
    expect(allows("delete_relationship")).toBe(false);

    const mixedStore = new GrantMetadataStore({
      get: async () => ({
        version: 2,
        grants: [
          {
            grantId: "read-a",
            vaultId: "vault-a",
            scope: "read",
            expiresAt: Date.now() + 60_000,
          },
          {
            grantId: "write-b",
            vaultId: "vault-b",
            scope: "read_write",
            expiresAt: Date.now() + 60_000,
          },
        ],
      }),
    });
    await mixedStore.load();
    expect(mixedStore.allowsSync({ name: "update_entity" })).toBe(false);
    expect(mixedStore.allowsSync({ name: "get_entity" })).toBe(true);
    expect(mixedStore.allowsSync({ name: "update_entity" }, "vault-b")).toBe(
      true,
    );

    const unanimousStore = new GrantMetadataStore({
      get: async () => ({
        version: 3,
        grants: [
          {
            grantId: "write-a",
            vaultId: "vault-a",
            scope: "read_write",
            expiresAt: Date.now() + 60_000,
          },
          {
            grantId: "write-b",
            vaultId: "vault-b",
            scope: "read_write",
            expiresAt: Date.now() + 60_000,
          },
        ],
      }),
    });
    await unanimousStore.load();
    expect(unanimousStore.allowsSync({ name: "update_entity" })).toBe(true);
  });

  it("retains active grants past original expiry when Relay.renew extends the session expiry", async () => {
    vi.useFakeTimers();
    const t0 = 1_700_000_000_000;
    vi.setSystemTime(t0);
    try {
      const stored = new Map();
      const sockets = [];
      const storage = {
        get: async (key) => stored.get(key),
        put: async (key, value) => void stored.set(key, value),
        deleteAll: async () => stored.clear(),
        setAlarm: vi.fn(),
        deleteAlarm: vi.fn(),
      };
      const relay = new Relay(
        {
          storage,
          getWebSockets: () => sockets,
          acceptWebSocket: (ws) => sockets.push(ws),
        },
        { MULTI_VAULT_ENABLED: "true" },
      );

      await relay.fetch(
        new Request("https://relay/open", {
          method: "POST",
          body: JSON.stringify({ browser: "b", code: "c", session: "s1" }),
        }),
      );
      await relay.fetch(
        new Request("https://relay/claim", {
          method: "POST",
          body: JSON.stringify({
            secret: "c",
            client: { id: "client-1", name: "ChatGPT", canWrite: true },
          }),
        }),
      );

      const originalSession = stored.get("session");
      const originalExpiry = originalSession.until;
      const syncRes = await relay.fetch(
        new Request("https://relay/grants/sync", {
          method: "POST",
          body: JSON.stringify({
            secret: "b",
            payload: {
              version: 1,
              grants: [
                {
                  grantId: "g-active",
                  vaultId: "vault-a",
                  scope: "read_write",
                  expiresAt: originalExpiry,
                },
                {
                  grantId: "g-expired",
                  vaultId: "vault-b",
                  scope: "read",
                  expiresAt: t0 + 1_000,
                },
              ],
            },
          }),
        }),
      );
      expect(syncRes.status).toBe(200);

      // Advance past RENEW_STEP_MS (1h) and past g-expired, but before originalExpiry (30d).
      const renewAt = t0 + 2 * 60 * 60 * 1000;
      vi.setSystemTime(renewAt);
      const readRes = relay.fetch(
        new Request("https://relay/read", {
          method: "POST",
          body: JSON.stringify({
            client: "client-1",
            command: { name: "get_entity", value: "duke" },
          }),
        }),
      );
      await vi.waitFor(() => {
        expect(stored.get("session")?.until).toBeGreaterThan(originalExpiry);
      });

      // Advance past originalExpiry (30d) while still before renewedSession.until.
      const pastOriginalExpiry = originalExpiry + 60_000;
      vi.setSystemTime(pastOriginalExpiry);

      const store = new GrantMetadataStore(storage);
      await store.load();
      expect(
        store.allowsSync(
          { name: "update_entity" },
          "vault-a",
          pastOriginalExpiry,
        ),
      ).toBe(true);
      expect(
        store.allowsSync({ name: "get_entity" }, "vault-b", pastOriginalExpiry),
      ).toBe(false);

      // Prevent dangling pending read promise after test finishes
      await relay.end("TestDone");
      await readRes;
    } finally {
      vi.useRealTimers();
    }
  });
});
