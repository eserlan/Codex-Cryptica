// @vitest-environment node
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
// Test only: exercises the app against the real relay.
import * as relay from "../../../../workers/mcp-relay/relay.js";
import {
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_CHANGES_PREFIX,
} from "../config/chat-bridge";
import { handleChatPush } from "../service-worker/chat-answers";
import { entityDb } from "../utils/entity-db";
import { cacheService } from "./cache.svelte";
import { ChatBridgeBackground } from "./chat-bridge-background";

// The MCP handler turns this into "Pair again from Codex Cryptica", which
// one-connection.test.js beside the relay checks.
const ENDED = 410;

/** As much of Cloudflare as the relay needs. */
function createCloud() {
  const objects = new Map<string, InstanceType<typeof relay.Relay>>();
  const create = () => {
    const stored = new Map<string, unknown>();
    return new relay.Relay({
      storage: {
        get: async (key: string) => stored.get(key),
        put: async (key: string, value: unknown) => void stored.set(key, value),
        delete: async (key: string) => stored.delete(key),
        deleteAll: async () => stored.clear(),
        setAlarm: () => {},
        deleteAlarm: () => {},
      },
      getWebSockets: () => [],
    });
  };
  const env = {
    SESSIONS: {
      idFromName: (name: string) => name,
      get: (id: string) => ({
        fetch: (url: string, init?: RequestInit) => {
          if (!objects.has(id)) objects.set(id, create());
          return objects.get(id)!.fetch(new Request(url, init));
        },
      }),
    },
  };
  const end = () =>
    Promise.all([...objects.values()].map((object) => object.end("Revoked")));
  return { env, end };
}
type Cloud = ReturnType<typeof createCloud>;

/** The relay's HTTP routes, as far as the app's background code uses them. */
function app(cloud: Cloud) {
  const revokes: Promise<boolean>[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    if (path === "/push-key") return new Response("key");
    const { key, ...body } = Object.fromEntries(init!.body as URLSearchParams);
    if (path === "/revoke") {
      const done = relay.revokeSession(cloud.env, key);
      revokes.push(done);
      return new Response(null, { status: (await done) ? 204 : 403 });
    }
    return relay.askSession(cloud.env, relay.parseCredential(key)!, path, body);
  };
  const background = new ChatBridgeBackground({
    fetch,
    notifications: {
      permission: "granted",
      requestPermission: async () => "granted",
    },
    worker: async () =>
      ({
        pushManager: {
          subscribe: async () => ({
            endpoint: "https://fcm.googleapis.com/fcm/send/abc",
          }),
        },
      }) as never,
  });
  return { background, fetch, revokes };
}

/** One tab's share, with the ChatGPT connection paired to it. */
async function pair(cloud: Cloud, vaultId: string) {
  const opened = await relay.openSession(cloud.env);
  const session = await relay.claimSession(cloud.env, opened.pairingCode, {
    id: vaultId,
    name: "ChatGPT",
    canWrite: true,
  });
  const props = { session: session!, client: vaultId };
  return {
    share: {
      key: opened.browserKey,
      grant: { vaultId, expiresAt: Date.now() + 60_000 },
    },
    /** A read, as ChatGPT sends it. */
    read: () =>
      relay.readThrough(cloud.env, props, {
        name: "get_entity",
        value: "duke",
      }),
  };
}

const row = () => entityDb.appSettings.get(CHAT_BRIDGE_BACKGROUND_KEY);

describe("one background connection per browser, against the relay", () => {
  afterEach(async () => {
    await Promise.all(entityDb.tables.map((table) => table.clear()));
  });

  it("ends the older pairing and still answers the newer one", async () => {
    const cloud = createCloud();
    const { background, fetch, revokes } = app(cloud);
    const a = await pair(cloud, "vault-a");
    const b = await pair(cloud, "vault-b");
    await cacheService.set("vault-b:duke.md", 1, {
      id: "duke",
      title: "Duke",
      type: "note",
      content: "Loyal.",
      labels: [],
      aliases: [],
      connections: [],
    } as never);

    expect(await background.turnOn(a.share, "visible", () => true)).toBeNull();
    // Stored for the vault by A, and not yet added to it.
    const changes = {
      key: CHAT_BRIDGE_CHANGES_PREFIX + "vault-a",
      value: [{ kind: "edit", requestId: "e1" }],
      updatedAt: 1,
    };
    await entityDb.appSettings.put(changes);
    // Waiting for a tab that sleeps, as in the report.
    const stranded = a.read();
    expect(await background.turnOn(b.share, "visible", () => true)).toBeNull();
    await Promise.all(revokes);
    expect((await stranded).status).toBe(ENDED);
    expect((await a.read()).status).toBe(ENDED);
    expect(await entityDb.appSettings.get(changes.key)).toEqual(changes);

    // The older tab saves its copy again.
    await background.renew(a.share, "hidden");
    expect((await background.load())?.key).toBe(b.share.key);

    const answered = b.read();
    const worker = handleChatPush({
      showNotification: async () => {},
      fetch,
    });
    expect(await (await answered).json()).toMatchObject({ text: "Loyal." });
    // Lets go of the worker, which waits for a follow-up question.
    await cloud.end();
    await worker;
  });

  it("puts the older share back when the relay refuses the new one", async () => {
    const cloud = createCloud();
    const { background, revokes } = app(cloud);
    const a = await pair(cloud, "vault-a");
    const b = await pair(cloud, "vault-b");
    await relay.revokeSession(cloud.env, b.share.key);
    await background.turnOn(a.share, "visible", () => true);
    const before = await row();

    expect(await background.turnOn(b.share, "visible", () => true)).toBe(
      "unavailable",
    );
    expect(await row()).toEqual(before);
    expect(revokes).toEqual([]);
    await cloud.end();
  });

  it("renews the stored row in the database, and never creates one", async () => {
    const { background } = app(createCloud());
    const share = { key: "k", grant: { vaultId: "a", expiresAt: 1 } };
    await background.renew(share, "visible");
    expect(await row()).toBeUndefined();

    await background.save(share, "visible");
    const grant = { vaultId: "a", expiresAt: 2 };
    await background.renew({ ...share, grant }, "hidden");
    expect(await background.load()).toMatchObject({
      grant,
      defaultVisibility: "hidden",
    });
  });
});
