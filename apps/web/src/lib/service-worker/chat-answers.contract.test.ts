import "fake-indexeddb/auto";
import { edgeRefsOf, edgeTokensOf } from "chat-bridge-engine/src/edges";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeImageRevision } from "schema";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_CHANGES_PREFIX,
  CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL,
  CHAT_BRIDGE_GRANTS_KEY,
  CHAT_BRIDGE_RECEIPTS_PREFIX,
  CHAT_BRIDGE_RELAY_URL,
  CHAT_BRIDGE_SHARE_KEY,
} from "../config/chat-bridge";
import { cacheService } from "../services/cache.svelte";
import { ChatBridgeBackground } from "../services/chat-bridge-background";
import {
  discoveryPolicyStore,
  DiscoveryPolicyStore,
  revokeActiveChatBridgeShare,
  syncAiDisabledToIndexedDb,
} from "../stores/ui/discovery-policy.svelte";
import { UIPersistence } from "../stores/ui/persistence";
import type { LocalEntity } from "../stores/vault/types";
import { entityDb } from "../utils/entity-db";
import { installFakeWebLocks } from "../../tests/mocks/web-locks";
import {
  createChatAnswerVaultHandlers,
  handleChatNotificationClick,
  handleChatPush,
  type StoredBackgroundShare,
} from "./chat-answers";
import { getDB } from "../utils/idb";

// The app's own cache writes the entries here, and the worker reads them back.
const share: StoredBackgroundShare = {
  key: "k1",
  relayUrl: "https://relay",
  grant: { vaultId: "vault-a", expiresAt: Date.now() + 60_000 },
  defaultVisibility: "visible",
  canWrite: true,
};
const entity = (id: string, extra: object) =>
  ({
    id,
    title: id,
    type: "note",
    labels: [],
    aliases: [],
    connections: [],
    ...extra,
  }) as unknown as LocalEntity;
const allowShareOnly = (value: object = share) =>
  entityDb.appSettings.put({
    key: CHAT_BRIDGE_BACKGROUND_KEY,
    value,
    updatedAt: 1,
  });
const allowAi = (value: unknown = false) =>
  entityDb.appSettings.put({
    key: CHAT_BRIDGE_AI_DISABLED_KEY,
    value,
    updatedAt: 1,
  });
const allow = async (value: object = share) => {
  await allowShareOnly(value);
  await allowAi(false);
};
const allowed = () => entityDb.appSettings.get(CHAT_BRIDGE_BACKGROUND_KEY);

const waiting = async (vaultId = "vault-a") =>
  (await entityDb.appSettings.get(CHAT_BRIDGE_CHANGES_PREFIX + vaultId))?.value;

type Command = { name: string; value: string };
function setup(
  reads: Command[],
  status = 200,
  writes: Command[] = [],
  expiresAt?: number,
) {
  const sent: Record<string, string>[] = [];
  let given = false;
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url === "https://relay/take") {
      const work = given
        ? []
        : reads.map((read, i) => ({ id: `${i}`, ...read }));
      const changes = given
        ? []
        : writes.map((write, i) => ({ id: `w${i}`, ...write }));
      given = true;
      return status === 200
        ? Response.json({ reads: work, writes: 0, changes, expiresAt })
        : new Response(null, { status });
    }
    sent.push(Object.fromEntries(init.body as URLSearchParams) as never);
    return new Response(null, { status: 204 });
  });
  const showNotification = vi.fn(
    async (_title: string, _options?: object) => {},
  );
  const push = () => handleChatPush({ showNotification, fetch });
  return { sent, fetch, showNotification, push };
}

describe("ChatGPT answers from the service worker", () => {
  let restoreLocks: (() => void) | undefined;
  beforeEach(async () => {
    restoreLocks = installFakeWebLocks().restore;
    await cacheService.set(
      "vault-a:king.md",
      1,
      entity("king", {
        content: "Rules the north.",
        lore: "Poisoned his brother.",
        labels: ["hidden", "Royalty", "royalty"],
        connections: [{ target: "duke", type: "enemy" }],
      }),
    );
    await cacheService.set(
      "vault-a:duke.md",
      1,
      entity("duke", { content: "Loyal.", labels: ["Nobility", "Royalty"] }),
    );
    await cacheService.set(
      "vault-b:other.md",
      1,
      entity("other", {
        content: "A king of another vault.",
        labels: ["other-vault-only"],
      }),
    );
  });
  afterEach(async () => {
    restoreLocks?.();
    restoreLocks = undefined;
    await Promise.all(entityDb.tables.map((table) => table.clear()));
  });

  it("asks the user to open the app for a picture, and sends none", async () => {
    await allow();
    const s = setup([], 200, []);
    const send = s.fetch.getMockImplementation()!;
    let asked = 0;
    s.fetch.mockImplementation(async (url, init) => {
      const response = await send(url, init);
      if (!url.endsWith("/take") || asked++ > 0) return response;
      return Response.json({ ...(await response.json()), pictures: 1 });
    });
    await s.push();
    expect(s.showNotification).toHaveBeenLastCalledWith(
      "ChatGPT wants to see a picture",
      expect.objectContaining({ silent: false, renotify: true }),
    );
    expect(s.sent).toEqual([]);
  });

  it("names the connected chat app, and keeps the name with its changes", async () => {
    await allow({ ...share, client: "Claude" });
    const create = {
      name: "create_entity",
      value: JSON.stringify({ requestId: "r1", title: "Pier" }),
    };
    const { showNotification, push } = setup([], 200, [create]);
    await push();
    expect(showNotification.mock.calls.map(([title]) => title)).toEqual([
      "Claude is reading your vault",
      "Claude created Pier",
    ]);
    expect(await waiting()).toMatchObject([{ client: "Claude" }]);
  });

  it("reads what the app stored, with its lore, links, labels and secrecy", async () => {
    await allow();
    const { sent, showNotification, push } = setup([
      { name: "get_entity", value: "king" },
      { name: "list_labels", value: "{}" },
    ]);
    await push();
    const byId = Object.fromEntries(
      sent.map((entry) => [entry.id, JSON.parse(entry.text)]),
    );
    expect(byId["0"]).toMatchObject({
      parentId: null,
      text: "Rules the north.",
      gmOnlyLore: "Poisoned his brother.",
      hiddenFromPlayers: true,
      labels: ["hidden", "royalty"],
      connections: [{ id: "duke", direction: "to", relation: "enemy" }],
    });
    expect(byId["1"]).toEqual({
      labels: [
        { label: "royalty", count: 2, hiddenCount: 1 },
        { label: "hidden", count: 1, hiddenCount: 1 },
        { label: "nobility", count: 1 },
      ],
      truncated: false,
    });
    expect(showNotification).toHaveBeenCalledOnce();
    expect(showNotification.mock.calls[0][1]).toMatchObject({ silent: true });
  });

  it("acts on what the settings switch stored, until it is turned off", async () => {
    const pushManager = {
      subscribe: async () => ({ endpoint: "https://push/1" }),
      getSubscription: async () => null,
    };
    const background = new ChatBridgeBackground({
      fetch: async () => new Response("key"),
      notifications: {
        permission: "granted",
        requestPermission: async () => "granted",
      },
      worker: async () => ({ pushManager }) as never,
    });
    expect(await background.turnOn(share, "hidden", () => true)).toBeNull();
    const reads = [{ name: "get_entity", value: "duke" }];
    const on = setup(reads);
    // The real relay address is stored, so accept any here.
    await handleChatPush({
      showNotification: on.showNotification,
      fetch: (url, init) =>
        on.fetch("https://relay" + new URL(url).pathname, init),
    });
    expect(JSON.parse(on.sent[0].text)).toMatchObject({
      text: "Loyal.",
      labels: ["nobility", "royalty"],
      hiddenFromPlayers: true,
    });
    await background.forget(share.key);
    const off = setup(reads);
    await off.push();
    expect(off.fetch).not.toHaveBeenCalled();
  });

  it("never reaches into another vault", async () => {
    await allow();
    const { sent, push } = setup([
      { name: "search_entities", value: "king" },
      { name: "get_entity", value: "other" },
      { name: "list_labels", value: "{}" },
    ]);
    await push();
    const found = sent.find((answer) => answer.id === "0")!;
    expect(JSON.parse(found.text)).toMatchObject([
      { id: "king", labels: ["hidden", "royalty"] },
    ]);
    expect(sent.find((answer) => answer.id === "1")).toMatchObject({
      refused: "true",
    });
    const labelsReply = JSON.parse(
      sent.find((answer) => answer.id === "2")!.text,
    ) as { labels: Array<{ label: string }> };
    expect(labelsReply.labels.map((item) => item.label)).not.toContain(
      "other-vault-only",
    );
  });

  it("refuses while another vault is open, and answers again after", async () => {
    const background = new ChatBridgeBackground({
      fetch: async () => new Response(null),
      notifications: null,
      worker: async () => ({}) as never,
    });
    await allow();
    const read = async () => {
      const { sent, push, showNotification } = setup([
        { name: "get_entity", value: "king" },
      ]);
      await push();
      return { sent, title: showNotification.mock.calls[0][0] };
    };
    // The page stores the real relay's address, and this fake one is elsewhere.
    const usePlainRelay = async () =>
      allow({ ...(await allowed())!.value, relayUrl: share.relayUrl });
    await background.renew({ ...share, paused: true }, "visible");
    await usePlainRelay();
    const whilePaused = await read();
    expect(whilePaused.title).toBe("ChatGPT is paused");
    expect(whilePaused.sent).toEqual([
      { key: "k1", id: "0", refused: "true", paused: "true" },
    ]);
    await background.renew({ ...share, paused: false }, "visible");
    await usePlainRelay();
    expect((await read()).sent[0].text).toContain("Rules the north.");
  });

  it("stores nothing when another vault opens while a change is checked", async () => {
    await allow();
    const first = setup([{ name: "get_entity", value: "king" }]);
    await first.push();
    const { revision } = JSON.parse(first.sent[0].text);
    const { sent, push } = setup([], 200, [
      {
        name: "update_entity",
        value: JSON.stringify({
          id: "king",
          revision,
          requestId: "late",
          field: "content",
          body: "Too late.",
        }),
      },
    ]);
    // Comparing revisions comes after the worker's own check of the pause.
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    const spy = vi
      .spyOn(crypto.subtle, "digest")
      .mockImplementationOnce(async (...args) => {
        await allow({ ...share, paused: true });
        return digest(...args);
      });
    await push();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    expect(sent).toEqual([
      { key: "k1", id: "w0", refused: "true", paused: "true" },
    ]);
    expect(await waiting()).toBeUndefined();
  });

  it("refuses a background write when the share pauses during /take", async () => {
    await allow();
    let releaseTake!: () => void;
    let taking!: () => void;
    const takeStarted = new Promise<void>((resolve) => (taking = resolve));
    const takeGate = new Promise<void>((resolve) => (releaseTake = resolve));
    const sent: Record<string, string>[] = [];
    let given = false;
    const run = handleChatPush({
      showNotification: async () => {},
      fetch: async (url, init) => {
        if (url.endsWith("/take")) {
          if (given) return Response.json({ reads: [], writes: 0 });
          given = true;
          taking();
          await takeGate;
          return Response.json({
            reads: [],
            writes: 0,
            changes: [
              {
                id: "w0",
                name: "create_entity",
                value: JSON.stringify({
                  requestId: "new",
                  title: "Salt Harbour",
                }),
              },
            ],
          });
        }
        sent.push(Object.fromEntries(init.body as URLSearchParams) as never);
        return new Response(null, { status: 204 });
      },
    });
    await takeStarted;
    await allow({ ...share, paused: true });
    releaseTake();
    await run;

    expect(await waiting()).toBeUndefined();
    expect(sent).toEqual([
      { key: "k1", id: "w0", refused: "true", paused: "true" },
    ]);
  });

  it("says it is paused when a waiting worker refuses an image change (#6658)", async () => {
    await allow();
    const sent: Record<string, string>[] = [];
    const showNotification = vi.fn(async (_title: string) => {});
    let given = false;
    await handleChatPush({
      showNotification,
      fetch: async (url, init) => {
        if (!url.endsWith("/take")) {
          sent.push(Object.fromEntries(init.body as URLSearchParams) as never);
          return new Response(null, { status: 204 });
        }
        if (given) return Response.json({ reads: [], writes: 0 });
        given = true;
        // The other vault opens while this worker waits for work.
        await allow({ ...share, paused: true });
        return Response.json({ reads: [], writes: 2, forPage: ["a", "b"] });
      },
    });
    expect(sent).toEqual([
      { key: "k1", id: "a", refused: "true", paused: "true" },
      { key: "k1", id: "b", refused: "true", paused: "true" },
    ]);
    expect(showNotification.mock.calls.map(([title]) => title)).toEqual([
      "ChatGPT is reading your vault",
      "ChatGPT is paused",
    ]);
  });

  it("forgets and ends a share when its vault is deleted", async () => {
    const fetch = vi.fn(
      async (_url: string, _init?: RequestInit) => new Response(null),
    );
    const background = new ChatBridgeBackground({ fetch, notifications: null });
    await allow();
    await background.vaultDeleted("vault-b");
    expect(await allowed()).toBeDefined();
    await background.vaultDeleted("vault-a");
    expect(await allowed()).toBeUndefined();
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toMatch(/\/revoke$/);
  });

  it("follows the vault's default visibility", async () => {
    await allow({ ...share, defaultVisibility: "hidden" });
    const { sent, push } = setup([
      { name: "get_entity", value: "duke" },
      { name: "list_labels", value: "{}" },
    ]);
    await push();
    const byId = Object.fromEntries(
      sent.map((entry) => [entry.id, JSON.parse(entry.text)]),
    );
    expect(byId["0"].hiddenFromPlayers).toBe(true);
    expect(byId["1"]).toEqual({
      labels: [
        { label: "royalty", count: 2, hiddenCount: 2 },
        { label: "hidden", count: 1, hiddenCount: 1 },
        { label: "nobility", count: 1, hiddenCount: 1 },
      ],
      truncated: false,
    });
  });

  it("stores changes and reads them back, without touching the entries", async () => {
    await allow();
    const before = setup([{ name: "get_entity", value: "king" }]);
    await before.push();
    const { revision } = JSON.parse(before.sent[0].text);
    const entries = await entityDb.graphEntities.toArray();
    const texts = await entityDb.entityContent.toArray();

    const { sent, showNotification, push } = setup(
      [{ name: "get_entity", value: "king" }],
      200,
      [
        {
          name: "update_entity",
          value: JSON.stringify({
            id: "king",
            revision,
            requestId: "e1",
            field: "gmOnlyLore",
            body: "Did not do it.",
          }),
        },
        {
          name: "create_entity",
          value: JSON.stringify({
            requestId: "c1",
            title: "Queen",
            hidden: true,
            parentId: "duke",
          }),
        },
      ],
    );
    await push();
    const answers = sent.map(({ text }) => JSON.parse(text));
    expect(answers).toMatchObject([
      { status: "stored", id: "king" },
      { status: "stored", id: "queen" },
      { text: "Rules the north.", gmOnlyLore: "Did not do it." },
    ]);
    expect(await waiting()).toMatchObject([
      { kind: "edit", requestId: "e1" },
      { kind: "entry", id: "queen" },
    ]);
    expect(await waiting("vault-b")).toBeUndefined();
    expect(await entityDb.graphEntities.toArray()).toEqual(entries);
    expect(await entityDb.entityContent.toArray()).toEqual(texts);
    expect(showNotification.mock.calls.slice(1)).toMatchObject([
      ["ChatGPT changed king", { silent: false }],
      [
        "ChatGPT created Queen",
        { silent: true, body: expect.stringContaining("2 changes") },
      ],
    ]);

    // A later wake-up starts from nothing but what is stored.
    const later = setup([
      { name: "get_entity", value: "queen" },
      { name: "list_labels", value: "{}" },
      { name: "search_entities", value: JSON.stringify({ type: "note" }) },
      {
        name: "search_entities",
        value: JSON.stringify({
          query: "did not",
          labels: ["royalty"],
          type: "note",
        }),
      },
    ]);
    await later.push();
    const laterById = Object.fromEntries(
      later.sent.map((entry) => [entry.id, JSON.parse(entry.text)]),
    );
    expect(laterById["0"]).toMatchObject({
      parentId: "duke",
      hiddenFromPlayers: true,
      labels: [],
      connections: [{ id: "duke", relation: "is inside" }],
    });
    expect(laterById["1"]).toEqual({
      labels: [
        { label: "royalty", count: 2, hiddenCount: 1 },
        { label: "hidden", count: 1, hiddenCount: 1 },
        { label: "nobility", count: 1 },
      ],
      truncated: false,
    });
    expect(laterById["2"]).toEqual({
      results: [
        {
          id: "duke",
          title: "duke",
          type: "note",
          aliases: [],
          labels: ["nobility", "royalty"],
          excerpt: "Loyal.",
        },
        {
          id: "king",
          title: "king",
          type: "note",
          hiddenFromPlayers: true,
          aliases: [],
          labels: ["hidden", "royalty"],
          excerpt: "Rules the north.",
        },
        {
          id: "queen",
          title: "Queen",
          type: "note",
          hiddenFromPlayers: true,
          aliases: [],
          labels: [],
          excerpt: "",
        },
      ],
      truncated: false,
    });
    expect(laterById["3"]).toEqual({
      results: [
        {
          id: "king",
          title: "king",
          type: "note",
          hiddenFromPlayers: true,
          aliases: [],
          labels: ["hidden", "royalty"],
          gmOnlyExcerpt: "Did not do it.",
        },
      ],
      truncated: false,
    });
  });

  it("applies update_entity_labels in background, reflects hiddenFromPlayers and hiddenCount, and notifies clearly", async () => {
    await allow();
    const before = setup([{ name: "get_entity", value: "duke" }]);
    await before.push();
    const { revision } = JSON.parse(before.sent[0].text);

    const { sent, showNotification, push } = setup(
      [
        { name: "get_entity", value: "duke" },
        { name: "list_labels", value: "{}" },
      ],
      200,
      [
        {
          name: "update_entity_labels",
          value: JSON.stringify({
            id: "duke",
            revision,
            requestId: "lbl-1",
            add: ["Hidden", "Publishing"],
            remove: ["nobility"],
          }),
        },
      ],
    );
    await push();
    const byId = Object.fromEntries(
      sent.map((entry) => [entry.id, JSON.parse(entry.text)]),
    );
    expect(byId.w0).toMatchObject({
      status: "stored",
      id: "duke",
      labels: ["royalty", "hidden", "publishing"],
    });
    expect(byId["0"]).toMatchObject({
      id: "duke",
      hiddenFromPlayers: true,
      labels: ["royalty", "hidden", "publishing"],
    });
    expect(byId["1"].labels).toEqual([
      { label: "hidden", count: 2, hiddenCount: 2 },
      { label: "royalty", count: 2, hiddenCount: 2 },
      { label: "publishing", count: 1, hiddenCount: 1 },
    ]);
    expect(showNotification.mock.calls.slice(1)).toMatchObject([
      ["ChatGPT updated labels on duke", { silent: false }],
    ]);
    expect(await waiting()).toMatchObject([
      {
        kind: "labels",
        requestId: "lbl-1",
        afterLabels: ["royalty", "hidden", "publishing"],
      },
    ]);
  });

  it("says whether a relationship was changed or removed", async () => {
    await allow();
    const links = [{ target: "duke", type: "enemy" }];
    const [{ edge }] = edgeRefsOf("king", links);
    const ends = { sourceId: "king", targetId: "duke" };
    const update = {
      requestId: "rel-1",
      ...ends,
      ...(await edgeTokensOf(edge)),
      label: "Rival",
    };
    const first = setup([], 200, [
      { name: "update_relationship", value: JSON.stringify(update) },
    ]);
    await first.push();
    const { edgeId, revision } = JSON.parse(first.sent[0].text);
    const second = setup([], 200, [
      {
        name: "delete_relationship",
        value: JSON.stringify({
          requestId: "rel-2",
          ...ends,
          edgeId,
          revision,
        }),
      },
    ]);
    await second.push();
    const titles = [first, second].map(
      ({ showNotification }) => showNotification.mock.calls.at(-1)![0],
    );
    expect(titles).toEqual([
      "ChatGPT changed a relationship of king",
      "ChatGPT removed a relationship of king",
    ]);
  });

  it("answers label-filtered, combined, and paginated search_entities from Dexie while respecting vault isolation and defaultVisibility", async () => {
    await allow();
    const { sent, push } = setup([
      {
        name: "search_entities",
        value: JSON.stringify({ labels: ["Nobility", "Royalty"] }),
      },
      {
        name: "search_entities",
        value: JSON.stringify({
          labels: ["nobility", "unknown"],
          labelMatch: "any",
        }),
      },
      {
        name: "search_entities",
        value: JSON.stringify({ labels: ["other-vault-only"] }),
      },
      {
        name: "search_entities",
        value: JSON.stringify({ labels: ["royalty"], limit: 1 }),
      },
      {
        name: "search_entities",
        value: JSON.stringify({ labels: ["royalty"], limit: 1, cursor: "1" }),
      },
      {
        name: "search_entities",
        value: JSON.stringify({
          query: "poisoned",
          labels: ["royalty"],
          type: "note",
        }),
      },
    ]);
    await push();
    const byId = Object.fromEntries(
      sent.map((entry) => [entry.id, JSON.parse(entry.text)]),
    );
    expect(byId["0"]).toEqual({
      results: [
        {
          id: "duke",
          title: "duke",
          type: "note",
          aliases: [],
          labels: ["nobility", "royalty"],
          excerpt: "Loyal.",
        },
      ],
      truncated: false,
    });
    expect(byId["1"]).toEqual(byId["0"]);
    expect(byId["2"]).toEqual({ results: [], truncated: false });
    expect(byId["3"]).toEqual({
      results: [
        {
          id: "duke",
          title: "duke",
          type: "note",
          aliases: [],
          labels: ["nobility", "royalty"],
          excerpt: "Loyal.",
        },
      ],
      truncated: true,
      nextCursor: "1",
    });
    expect(byId["4"]).toEqual({
      results: [
        {
          id: "king",
          title: "king",
          type: "note",
          hiddenFromPlayers: true,
          aliases: [],
          labels: ["hidden", "royalty"],
          excerpt: "Rules the north.",
        },
      ],
      truncated: false,
    });
    expect(byId["5"]).toEqual({
      results: [
        {
          id: "king",
          title: "king",
          type: "note",
          hiddenFromPlayers: true,
          aliases: [],
          labels: ["hidden", "royalty"],
          gmOnlyExcerpt: "Poisoned his brother.",
        },
      ],
      truncated: false,
    });

    await allow({ ...share, defaultVisibility: "hidden" });
    const hiddenRes = setup([
      {
        name: "search_entities",
        value: JSON.stringify({ labels: ["nobility"] }),
      },
    ]);
    await hiddenRes.push();
    expect(JSON.parse(hiddenRes.sent[0].text)).toEqual({
      results: [
        {
          id: "duke",
          title: "duke",
          type: "note",
          hiddenFromPlayers: true,
          aliases: [],
          labels: ["nobility", "royalty"],
          excerpt: "Loyal.",
        },
      ],
      truncated: false,
    });
  });

  it("answers graph, orphan, and completeness search_entities queries from Dexie while respecting defaultVisibility and vault isolation", async () => {
    await cacheService.set(
      "vault-a:hermit.md",
      1,
      entity("hermit", {
        type: "character",
        content: "",
        lore: "Secret exile.",
        labels: ["npc"],
      }),
    );
    await cacheService.set(
      "vault-a:chapel.md",
      1,
      entity("chapel", {
        type: "location",
        parent: "king",
        content: "",
        lore: "",
        labels: ["site"],
      }),
    );
    await cacheService.set(
      "vault-a:sketch.md",
      1,
      entity("sketch", {
        status: "draft",
        content: "",
        lore: "",
        connections: [{ target: "duke", type: "friendly" }],
      }),
    );
    await allow();

    const res = setup([
      {
        name: "search_entities",
        value: JSON.stringify({ maxConnections: 0, includeContainment: true }),
      },
      {
        name: "search_entities",
        value: JSON.stringify({ maxConnections: 0, includeContainment: false }),
      },
      {
        name: "search_entities",
        value: JSON.stringify({ missingSummary: true }),
      },
      {
        name: "search_entities",
        value: JSON.stringify({ missingDescription: true }),
      },
      {
        name: "search_entities",
        value: JSON.stringify({
          draftPolicy: "only",
          includeConnectionCount: true,
        }),
      },
    ]);
    await res.push();
    const byId = Object.fromEntries(
      res.sent.map((entry) => [entry.id, JSON.parse(entry.text)]),
    );

    expect(byId["0"].results.map((r: { id: string }) => r.id)).toEqual([
      "hermit",
    ]);
    expect(byId["0"].totalMatches).toBe(1);

    expect(byId["1"].results.map((r: { id: string }) => r.id)).toEqual([
      "chapel",
      "hermit",
    ]);
    expect(byId["1"].totalMatches).toBe(2);

    expect(byId["2"].results.map((r: { id: string }) => r.id)).toEqual([
      "chapel",
      "hermit",
    ]);
    expect(byId["3"].results.map((r: { id: string }) => r.id)).toEqual([
      "chapel",
    ]);
    expect(byId["4"]).toMatchObject({
      results: [
        {
          id: "sketch",
          connectionCount: { inbound: 0, outbound: 0, total: 0 },
        },
      ],
      truncated: false,
      totalMatches: 1,
    });

    await allow({ ...share, defaultVisibility: "hidden" });
    const hiddenRes = setup([
      {
        name: "search_entities",
        value: JSON.stringify({
          minConnections: 1,
          includeConnectionCount: true,
        }),
      },
    ]);
    await hiddenRes.push();
    const hiddenParsed = JSON.parse(hiddenRes.sent[0].text);
    expect(hiddenParsed.results.map((r: { id: string }) => r.id)).toEqual([
      "duke",
      "king",
    ]);
    expect(
      hiddenParsed.results.every(
        (r: { hiddenFromPlayers?: boolean }) => r.hiddenFromPlayers === true,
      ),
    ).toBe(true);
  });

  it("stores nothing once the user has disconnected", async () => {
    await allow();
    const command = {
      name: "create_entity",
      value: JSON.stringify({ requestId: "c1", title: "Queen" }),
    };
    const { sent, fetch, showNotification } = setup([], 200, [command]);
    await handleChatPush({
      showNotification,
      fetch: async (url, init) => {
        const response = await fetch(url, init);
        if (url.endsWith("/take"))
          await entityDb.appSettings.delete(CHAT_BRIDGE_BACKGROUND_KEY);
        return response;
      },
    });
    expect(sent).toEqual([
      {
        key: "k1",
        id: "w0",
        refused: "true",
        protocolVersion: "2",
        capabilities:
          "structured_errors,vault_wide_reads,search_entities,search_graph,list_labels,audit_vault,analyze_graph,get_entity_field,get_subgraph,edit_relationships,list_relationships",
        clientVersion: expect.stringMatching(/^0\.40\.1\+/),
      },
    ]);
    expect(await waiting()).toBeUndefined();
  });

  it("asks the relay nothing while background answers are off", async () => {
    await allowAi(false);
    const { fetch, showNotification, push } = setup([]);
    await push();
    expect(fetch).not.toHaveBeenCalled();
    expect(showNotification.mock.calls[0][0]).toMatch(/not connected/);
  });

  it("still answers when the notification is refused", async () => {
    await allow();
    const { sent, showNotification, push } = setup([
      { name: "get_entity", value: "duke" },
    ]);
    showNotification.mockRejectedValue(new TypeError("no permission"));
    await push();
    expect(sent).toHaveLength(1);
  });

  it("stores the new end of a share that was used", async () => {
    await allow();
    await setup([], 200, [], 9e12).push();
    expect((await allowed())?.value).toEqual({
      ...share,
      grant: { vaultId: "vault-a", expiresAt: 9e12 },
    });
    // Ended while the worker was asking, so it must not come back.
    const ended = setup([], 200, [], 9.1e12);
    const { fetch } = ended;
    const answer = fetch.getMockImplementation()!;
    fetch.mockImplementation(async (url, init) => {
      await entityDb.appSettings.delete(CHAT_BRIDGE_BACKGROUND_KEY);
      return answer(url, init);
    });
    await ended.push();
    expect(await allowed()).toBeUndefined();
  });

  it("forgets a share that the relay has ended", async () => {
    await allow();
    await setup([], 410).push();
    expect(await allowed()).toBeUndefined();
  });

  it("leaves the database to the app when there is none yet", async () => {
    entityDb.close();
    await entityDb.delete();
    await setup([]).push();
    const names = (await indexedDB.databases()).map(({ name }) => name);
    expect(names).not.toContain("CodexEntityDb");
    await entityDb.open();
    expect(entityDb.tables.length).toBeGreaterThan(0);
  });

  function click(action: string, urls: string[] = [], tag = "chat-bridge") {
    const pages = urls.map((url) => ({ url, focus: vi.fn() }));
    const openWindow = vi.fn();
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    const done = handleChatNotificationClick({
      notification: { tag, close: vi.fn() },
      action,
      clients: { matchAll: async () => pages, openWindow } as never,
      fetch: fetch as never,
    });
    return { pages, openWindow, fetch, done };
  }

  it("disconnects from the notification, on the device and the relay", async () => {
    await allow();
    const { fetch, openWindow, done } = click("disconnect");
    await done;
    expect(await allowed()).toBeUndefined();
    expect(fetch).toHaveBeenCalledWith(
      "https://relay/revoke",
      expect.objectContaining({ method: "POST" }),
    );
    expect(openWindow).not.toHaveBeenCalled();
  });

  it("opens the vault, and not one of the public pages", async () => {
    await allow();
    const site = "https://codexcryptica.com";
    const back = click("", [`${site}/blog`, `${site}/map`]);
    await back.done;
    expect(back.pages.map((page) => page.focus.mock.calls.length)).toEqual([
      0, 1,
    ]);
    const fresh = click("", [`${site}/blog`]);
    await fresh.done;
    expect(fresh.openWindow).toHaveBeenCalledWith("/");
    expect(await allowed()).toBeDefined();

    const foreign = click("disconnect", [], "something-else");
    await foreign.done;
    expect(foreign.fetch).not.toHaveBeenCalled();
  });

  it("answers get_entity image hints and list_entity_images from IndexedDB graphEntities without leaking paths or crossing vaults", async () => {
    const tavernImages = [
      {
        id: "img_ext",
        image: "images/tavern_ext.webp",
        role: "exterior",
        label: "Exterior",
        visibility: "visible",
        createdAt: 100,
        updatedAt: 200,
      },
      {
        id: "img_cellar",
        image: "images/tavern_cellar.webp",
        role: "floorplan",
        label: "Secret Cellar",
        visibility: "hidden",
        provenance: {
          kind: "generated",
          generator: "gemini",
          internalNotes: "Secret prompt",
        },
        createdAt: 101,
        updatedAt: 201,
      },
    ];
    await cacheService.set(
      "vault-a:tavern.md",
      1,
      entity("tavern", {
        type: "place",
        content: "Dockside tavern.",
        image: "images/tavern_ext.webp",
        images: tavernImages,
      }),
    );
    await cacheService.set(
      "vault-b:foreign-img.md",
      1,
      entity("foreign-img", {
        content: "Other vault.",
        image: "images/other.webp",
      }),
    );
    await allow();

    const { sent, push } = setup([
      { name: "get_entity", value: "tavern" },
      { name: "list_entity_images", value: JSON.stringify({ id: "tavern" }) },
      {
        name: "list_entity_images",
        value: JSON.stringify({ id: "foreign-img" }),
      },
    ]);
    await push();

    const getReply = JSON.parse(sent.find((answer) => answer.id === "0")!.text);
    expect(getReply).toMatchObject({
      id: "tavern",
      hasImage: true,
      imageCount: 2,
      hiddenImageCount: 1,
    });

    const listRaw = sent.find((answer) => answer.id === "1")!.text;
    const listReply = JSON.parse(listRaw);
    expect(listReply).toMatchObject({
      entityId: "tavern",
      total: 2,
      truncated: false,
      primaryImageId: "img_ext",
      imageRevision: await computeImageRevision({
        id: "tavern",
        image: "images/tavern_ext.webp",
        images: tavernImages as never,
      }),
    });
    expect(listReply.images).toEqual([
      expect.objectContaining({
        id: "img_ext",
        role: "exterior",
        isPrimary: true,
        visibility: "visible",
        hiddenFromPlayers: false,
      }),
      expect.objectContaining({
        id: "img_cellar",
        role: "floorplan",
        isPrimary: false,
        visibility: "hidden",
        hiddenFromPlayers: true,
        provenance: { kind: "generated", generator: "gemini" },
      }),
    ]);
    expect(listRaw).not.toContain("images/tavern_");
    expect(listRaw).not.toContain("Secret prompt");

    expect(sent.find((answer) => answer.id === "2")).toMatchObject({
      refused: "true",
    });
  });

  it("records request_image_transfer while asleep, wakes with an urgent notification, and answers status polls (#6593)", async () => {
    await allow();
    const { sent, showNotification, push } = setup([], 200, [
      {
        name: "request_image_transfer",
        value: JSON.stringify({
          requestId: "sw-img-1",
          entityId: "king",
          intent: "add",
          roleHint: "portrait",
        }),
      },
    ]);
    await push();

    const reply = JSON.parse(sent[0].text);
    expect(reply).toMatchObject({
      status: "stored",
      transferState: "awaiting_upload",
      entityId: "king",
    });
    expect(reply.transferId).toMatch(/^tr_/);
    expect(showNotification).toHaveBeenCalledWith(
      "ChatGPT wants an image for king",
      expect.objectContaining({
        body: "Tap to open Codex Cryptica and choose a file.",
        silent: false,
      }),
    );
    const saved = await waiting();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      kind: "image-transfer",
      transferId: reply.transferId,
    });
  });

  it("normalizes notification click routing against a base-prefixed service-worker scope and opens image handoff URLs (#6593)", async () => {
    const prevReg = (globalThis as { registration?: unknown }).registration;
    (globalThis as { registration?: unknown }).registration = {
      scope: "https://codexcryptica.com/codex/",
    };
    try {
      const baseTab = click("", [
        "https://codexcryptica.com/codex/blog",
        "https://codexcryptica.com/codex/map",
      ]);
      await baseTab.done;
      expect(baseTab.pages.map((p) => p.focus.mock.calls.length)).toEqual([
        0, 1,
      ]);
      expect(baseTab.openWindow).not.toHaveBeenCalled();

      const openWindow = vi.fn();
      await handleChatNotificationClick({
        notification: {
          tag: "chat-bridge",
          close: vi.fn(),
          data: {
            handoffUrl:
              "https://codexcryptica.com/codex/?imageTransfer=tr_bg_99",
          },
        },
        action: "",
        clients: {
          matchAll: async () => [
            { url: "https://codexcryptica.com/codex/blog", focus: vi.fn() },
          ],
          openWindow,
        } as never,
        fetch: vi.fn() as never,
      });
      expect(openWindow).toHaveBeenCalledWith(
        "https://codexcryptica.com/codex/?imageTransfer=tr_bg_99",
      );

      const fallback = click("", ["https://codexcryptica.com/codex/blog"]);
      await fallback.done;
      expect(fallback.openWindow).toHaveBeenCalledWith(
        "https://codexcryptica.com/codex/",
      );

      // Out-of-scope vault-like paths (outside /codex/) are skipped rather than focused
      const outOfScope = click("", [
        "https://codexcryptica.com/map",
        "https://other.example.com/codex/map",
      ]);
      await outOfScope.done;
      expect(outOfScope.pages.map((p) => p.focus.mock.calls.length)).toEqual([
        0, 0,
      ]);
      expect(outOfScope.openWindow).toHaveBeenCalledWith(
        "https://codexcryptica.com/codex/",
      );
    } finally {
      (globalThis as { registration?: unknown }).registration = prevReg;
    }
  });

  it("refuses background list_entity_images and get_entity once AI Disabled is turned on", async () => {
    await cacheService.set(
      "vault-a:tavern.md",
      1,
      entity("tavern", {
        type: "place",
        content: "Dockside tavern.",
        image: "images/tavern_ext.webp",
        images: [
          {
            id: "img_ext",
            image: "images/tavern_ext.webp",
            role: "exterior",
            label: "Exterior",
            visibility: "visible",
            createdAt: 100,
            updatedAt: 200,
          },
        ],
      }),
    );
    const background = new ChatBridgeBackground({
      fetch: async () => new Response("key"),
      notifications: {
        permission: "granted",
        requestPermission: async () => "granted",
      },
      worker: async () =>
        ({
          pushManager: {
            subscribe: async () => ({ endpoint: "https://push/1" }),
            getSubscription: async () => null,
          },
        }) as never,
    });
    const reads = [
      { name: "list_entity_images", value: JSON.stringify({ id: "tavern" }) },
      { name: "get_entity", value: "tavern" },
    ];
    try {
      expect(await background.turnOn(share, "hidden", () => true)).toBeNull();
      expect(await allowed()).toBeDefined();

      // Turning AI Disabled on persists the flag to IndexedDB and clears the share.
      await discoveryPolicyStore.toggleAiDisabled(true);
      expect(
        (await entityDb.appSettings.get(CHAT_BRIDGE_AI_DISABLED_KEY))?.value,
      ).toBe(true);
      expect(await allowed()).toBeUndefined();

      const afterToggle = setup(reads);
      await handleChatPush({
        showNotification: afterToggle.showNotification,
        fetch: (url, init) =>
          afterToggle.fetch("https://relay" + new URL(url).pathname, init),
      });
      expect(afterToggle.fetch).not.toHaveBeenCalled();
      expect(afterToggle.sent).toEqual([]);
      expect(afterToggle.showNotification.mock.calls[0][0]).toMatch(/paused/);

      // Even if a stale share row remained, the persisted AI Disabled flag blocks it.
      await allowShareOnly();
      expect(await background.findAbandoned()).toBeNull();
      expect(await allowed()).toBeUndefined();

      await allowShareOnly();
      const stale = setup(reads);
      await stale.push();
      expect(stale.fetch).not.toHaveBeenCalled();
      expect(stale.sent).toEqual([]);

      // New background shares cannot be enabled while AI is disabled.
      await entityDb.appSettings.delete(CHAT_BRIDGE_BACKGROUND_KEY);
      expect(await background.turnOn(share, "hidden", () => true)).toBe(
        "unavailable",
      );
      expect(await allowed()).toBeUndefined();

      // If AI is disabled mid-flight right after /take returns list_entity_images, send nothing.
      await entityDb.appSettings.put({
        key: CHAT_BRIDGE_AI_DISABLED_KEY,
        value: false,
        updatedAt: Date.now(),
      });
      await allow();
      const race = setup(reads);
      const baseFetch = race.fetch.getMockImplementation()!;
      await handleChatPush({
        showNotification: race.showNotification,
        fetch: async (url, init) => {
          const response = await baseFetch(url, init);
          if (url.endsWith("/take")) {
            await entityDb.appSettings.put({
              key: CHAT_BRIDGE_AI_DISABLED_KEY,
              value: true,
              updatedAt: Date.now(),
            });
          }
          return response;
        },
      });
      expect(race.sent).toEqual([]);
    } finally {
      discoveryPolicyStore.aiDisabled = false;
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem("codex_ai_disabled");
      }
    }
  });

  it("returns canonical parentId on get_entity and invalidates revision when parent changes", async () => {
    await cacheService.set(
      "vault-a:tavern.md",
      1,
      entity("tavern", {
        type: "location",
        parent: "Ashford",
        content: "Dockside tavern.",
      }),
    );
    await allow();
    const initial = setup([{ name: "get_entity", value: "tavern" }]);
    await initial.push();
    const firstNote = JSON.parse(initial.sent[0].text);
    expect(firstNote.parentId).toBe("ashford");
    expect(firstNote.revision).toMatch(/^[0-9a-f]{64}$/);

    // Moving the entry in the vault changes its parent and invalidates the old revision.
    await cacheService.set(
      "vault-a:tavern.md",
      1,
      entity("tavern", {
        type: "location",
        parent: "winebridge",
        content: "Dockside tavern.",
      }),
    );
    const staleWrite = setup([{ name: "get_entity", value: "tavern" }], 200, [
      {
        name: "update_entity",
        value: JSON.stringify({
          id: "tavern",
          revision: firstNote.revision,
          requestId: "edit-after-move",
          field: "content",
          body: "Updated.",
        }),
      },
    ]);
    await staleWrite.push();
    expect(JSON.parse(staleWrite.sent[0].text)).toMatchObject({
      status: "conflict",
    });
    const refreshedNote = JSON.parse(staleWrite.sent[1].text);
    expect(refreshedNote.parentId).toBe("winebridge");
    expect(refreshedNote.revision).not.toBe(firstNote.revision);
  });

  it("fails closed when CHAT_BRIDGE_AI_DISABLED_KEY is missing or non-boolean, and allows only explicit false (#6615)", async () => {
    await allowShareOnly();
    const reads = [{ name: "get_entity", value: "duke" }];

    // Missing CHAT_BRIDGE_AI_DISABLED_KEY row must refuse to contact the relay.
    const missing = setup(reads);
    await missing.push();
    expect(missing.fetch).not.toHaveBeenCalled();
    expect(missing.sent).toEqual([]);
    expect(missing.showNotification.mock.calls[0][0]).toMatch(/paused/);

    // Non-boolean value must also fail closed.
    await allowAi("false");
    const nonBoolean = setup(reads);
    await nonBoolean.push();
    expect(nonBoolean.fetch).not.toHaveBeenCalled();
    expect(nonBoolean.sent).toEqual([]);
    expect(nonBoolean.showNotification.mock.calls[0][0]).toMatch(/paused/);

    // Explicit false allows serving.
    await allowAi(false);
    const enabled = setup(reads);
    await enabled.push();
    expect(enabled.sent).toHaveLength(1);

    // Deleting CHAT_BRIDGE_AI_DISABLED_KEY mid-flight after /take skips renewShare and blocks serving.
    const originalExpiresAt = share.grant.expiresAt;
    const midTake = setup(reads, 200, [], originalExpiresAt + 60_000);
    const baseFetch = midTake.fetch.getMockImplementation()!;
    await handleChatPush({
      showNotification: midTake.showNotification,
      fetch: async (url, init) => {
        const response = await baseFetch(url, init);
        if (url.endsWith("/take")) {
          await entityDb.appSettings.delete(CHAT_BRIDGE_AI_DISABLED_KEY);
        }
        return response;
      },
    });
    expect((await allowed())?.value.grant.expiresAt).toBe(originalExpiresAt);
    expect(midTake.sent).toEqual([]);

    // Deleting CHAT_BRIDGE_AI_DISABLED_KEY right before openVault fails closed inside openVault.
    await allowAi(false);
    const midOpen = setup(reads, 200, []);
    const openFetch = midOpen.fetch.getMockImplementation()!;
    midOpen.fetch.mockImplementation(async (url, init) => {
      const response = await openFetch(url, init);
      if (url.endsWith("/take")) {
        const payload = await response.json();
        return Response.json({ ...payload, writes: 1 });
      }
      return response;
    });
    midOpen.showNotification.mockImplementation(async (title: string) => {
      if (title === "ChatGPT wants to change your vault") {
        await entityDb.appSettings.delete(CHAT_BRIDGE_AI_DISABLED_KEY);
      }
    });
    await midOpen.push();
    expect(midOpen.sent).toEqual([]);

    // Deleting CHAT_BRIDGE_AI_DISABLED_KEY right before addChange fails closed inside addChange.
    await allowAi(false);
    const beforeWrite = setup([{ name: "get_entity", value: "duke" }]);
    await beforeWrite.push();
    const { revision } = JSON.parse(beforeWrite.sent[0].text);
    const midWrite = setup([], 200, [
      {
        name: "update_entity",
        value: JSON.stringify({
          id: "duke",
          revision,
          requestId: "write-missing-flag",
          field: "content",
          body: "Should not save.",
        }),
      },
    ]);
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    const digestSpy = vi
      .spyOn(crypto.subtle, "digest")
      .mockImplementationOnce(async (...args) => {
        await entityDb.appSettings.delete(CHAT_BRIDGE_AI_DISABLED_KEY);
        return digest(...args);
      });
    await midWrite.push();
    expect(digestSpy).toHaveBeenCalled();
    digestSpy.mockRestore();
    expect(await waiting()).toBeUndefined();
    expect(midWrite.sent).toEqual([]);
  });

  it("revokes the active share on the relay when enabling aiDisabled fails to persist to IndexedDB (#6615)", async () => {
    const background = new ChatBridgeBackground({
      fetch: async () => new Response("key"),
      notifications: {
        permission: "granted",
        requestPermission: async () => "granted",
      },
      worker: async () =>
        ({
          pushManager: {
            subscribe: async () => ({ endpoint: "https://push/1" }),
            getSubscription: async () => null,
          },
        }) as never,
    });
    expect(await background.turnOn(share, "hidden", () => true)).toBeNull();
    expect(
      (await entityDb.appSettings.get(CHAT_BRIDGE_AI_DISABLED_KEY))?.value,
    ).toBe(false);

    // While enabled, the service worker serves requests normally.
    const active = setup([{ name: "get_entity", value: "duke" }]);
    await handleChatPush({
      showNotification: active.showNotification,
      fetch: (url, init) =>
        active.fetch("https://relay" + new URL(url).pathname, init),
    });
    expect(active.sent).toHaveLength(1);

    // Simulate an active share in sessionStorage and an IndexedDB write failure on toggleAiDisabled(true).
    sessionStorage.setItem(
      CHAT_BRIDGE_SHARE_KEY,
      JSON.stringify({ key: share.key, grant: share.grant }),
    );
    const revokeFetch = vi.fn(async () => new Response(null, { status: 204 }));
    const storageMap = new Map<string, string>();
    const persistence = new UIPersistence({
      storage: {
        getItem: (k) => storageMap.get(k) ?? null,
        setItem: (k, v) => void storageMap.set(k, v),
        removeItem: (k) => void storageMap.delete(k),
      },
    });
    try {
      const store = new DiscoveryPolicyStore(
        persistence,
        async () => false,
        () => revokeActiveChatBridgeShare({ fetch: revokeFetch }),
      );
      expect(await store.toggleAiDisabled(true)).toBe(false);
      expect(revokeFetch).toHaveBeenCalledOnce();
      const [revokeUrl, revokeInit] = revokeFetch.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(revokeUrl).toBe(`${CHAT_BRIDGE_RELAY_URL}/revoke`);
      expect(revokeInit.method).toBe("POST");
      expect((revokeInit.body as URLSearchParams).get("key")).toBe(share.key);

      // Even if the stale background share stayed in IndexedDB when the write failed,
      // the SW refuses whenever CHAT_BRIDGE_AI_DISABLED_KEY is missing or true.
      await entityDb.appSettings.delete(CHAT_BRIDGE_AI_DISABLED_KEY);
      const missingRow = setup([{ name: "get_entity", value: "duke" }]);
      await missingRow.push();
      expect(missingRow.fetch).not.toHaveBeenCalled();

      await allowAi(true);
      const disabledRow = setup([{ name: "get_entity", value: "duke" }]);
      await disabledRow.push();
      expect(disabledRow.fetch).not.toHaveBeenCalled();
    } finally {
      sessionStorage.removeItem(CHAT_BRIDGE_SHARE_KEY);
    }
  });

  it("atomically orders ChatBridgeBackground writes against syncAiDisabledToIndexedDb(true) in IndexedDB (#6615)", async () => {
    await entityDb.open();
    const background = new ChatBridgeBackground({
      fetch: async () => new Response("key"),
      notifications: {
        permission: "granted",
        requestPermission: async () => "granted",
      },
      worker: async () =>
        ({
          pushManager: {
            subscribe: async () => ({ endpoint: "https://push/1" }),
            getSubscription: async () => null,
          },
        }) as never,
    });

    // Race save against syncAiDisabledToIndexedDb(true) on real CodexEntityDb.
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: false,
      updatedAt: 1,
    });
    const nextShare = {
      key: "k-race",
      grant: { vaultId: "vault-a", expiresAt: Date.now() + 60_000 },
    };
    const [syncedSave] = await Promise.all([
      syncAiDisabledToIndexedDb(true),
      background.save(nextShare, "visible"),
    ]);
    expect(syncedSave).toBe(true);
    expect(
      (await entityDb.appSettings.get(CHAT_BRIDGE_AI_DISABLED_KEY))?.value,
    ).toBe(true);
    expect(await allowed()).toBeUndefined();

    // Race renew against syncAiDisabledToIndexedDb(true) on real CodexEntityDb.
    await allow(nextShare);
    const [syncedRenew] = await Promise.all([
      syncAiDisabledToIndexedDb(true),
      background.renew(
        {
          ...nextShare,
          grant: {
            ...nextShare.grant,
            expiresAt: nextShare.grant.expiresAt + 1000,
          },
        },
        "hidden",
      ),
    ]);
    expect(syncedRenew).toBe(true);
    expect(
      (await entityDb.appSettings.get(CHAT_BRIDGE_AI_DISABLED_KEY))?.value,
    ).toBe(true);
    expect(await allowed()).toBeUndefined();

    // Race turnOn against syncAiDisabledToIndexedDb(true) mid-/subscribe.
    await allow(share);
    const racyTurnOn = new ChatBridgeBackground({
      fetch: async (url) => {
        if (url.endsWith("/push-key")) return new Response("key");
        await syncAiDisabledToIndexedDb(true);
        return new Response(null, { status: 204 });
      },
      notifications: {
        permission: "granted",
        requestPermission: async () => "granted",
      },
      worker: async () =>
        ({
          pushManager: {
            subscribe: async () => ({ endpoint: "https://push/1" }),
            getSubscription: async () => null,
          },
        }) as never,
    });
    expect(await racyTurnOn.turnOn(nextShare, "visible", () => true)).toBe(
      "unavailable",
    );
    expect(
      (await entityDb.appSettings.get(CHAT_BRIDGE_AI_DISABLED_KEY))?.value,
    ).toBe(true);
    expect(await allowed()).toBeUndefined();

    // Service worker refuses to contact the relay afterwards.
    const sw = setup([{ name: "get_entity", value: "duke" }]);
    await sw.push();
    expect(sw.fetch).not.toHaveBeenCalled();
    expect(sw.sent).toEqual([]);
    expect(sw.showNotification.mock.calls[0][0]).toMatch(/paused/);
  });

  it("fails closed when CHAT_BRIDGE_GRANTS_KEY is corrupt, grant is revoked/expired, or scope is read-only (#6700)", async () => {
    await allow();

    // 1. Corrupt grant registry JSON/structure fails closed
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: { corrupt: true },
      updatedAt: 1,
    });
    const corruptSw = setup([{ name: "get_entity", value: "duke" }]);
    await corruptSw.push();
    expect(corruptSw.fetch).not.toHaveBeenCalled();
    expect(corruptSw.sent).toEqual([]);

    // 2. Revoked grant fails closed
    const now = Date.now();
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: {
        schemaVersion: 1,
        migratedFromLegacy: true,
        syncVersion: 1,
        connections: {
          k1: {
            connectionId: "k1",
            sessionKey: "k1",
            clientId: "c1",
            clientName: "ChatGPT",
            oauthScopeCeiling: "read_write",
            createdAt: now - 1000,
            expiresAt: now + 60_000,
            version: 1,
          },
        },
        grants: {
          g1: {
            grantId: "g1",
            connectionId: "k1",
            vaultId: "vault-a",
            scope: "read_write",
            createdAt: now - 1000,
            updatedAt: now,
            expiresAt: now + 60_000,
            consentVersion: 1,
            imagesConsented: true,
            revokedAt: now - 10,
            revokedReason: "user_revoked",
            version: 2,
          },
        },
      },
      updatedAt: now,
    });
    const revokedSw = setup([{ name: "get_entity", value: "duke" }]);
    await revokedSw.push();
    expect(revokedSw.fetch).not.toHaveBeenCalled();
    expect(revokedSw.sent).toEqual([]);

    // 3. Expired grant fails closed
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: {
        schemaVersion: 1,
        migratedFromLegacy: true,
        syncVersion: 1,
        connections: {
          k1: {
            connectionId: "k1",
            sessionKey: "k1",
            clientId: "c1",
            clientName: "ChatGPT",
            oauthScopeCeiling: "read_write",
            createdAt: now - 10_000,
            expiresAt: now + 60_000,
            version: 1,
          },
        },
        grants: {
          g1: {
            grantId: "g1",
            connectionId: "k1",
            vaultId: "vault-a",
            scope: "read_write",
            createdAt: now - 10_000,
            updatedAt: now - 10_000,
            expiresAt: now - 1,
            consentVersion: 1,
            imagesConsented: true,
            version: 1,
          },
        },
      },
      updatedAt: now,
    });
    const expiredSw = setup([{ name: "get_entity", value: "duke" }]);
    await expiredSw.push();
    expect(expiredSw.fetch).not.toHaveBeenCalled();
    expect(expiredSw.sent).toEqual([]);

    // 4. Read-only grant allows reads but refuses background writes
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: {
        schemaVersion: 1,
        migratedFromLegacy: true,
        syncVersion: 1,
        connections: {
          k1: {
            connectionId: "k1",
            sessionKey: "k1",
            clientId: "c1",
            clientName: "ChatGPT",
            oauthScopeCeiling: "read_write",
            createdAt: now - 1000,
            expiresAt: now + 60_000,
            version: 1,
          },
        },
        grants: {
          g1: {
            grantId: "g1",
            connectionId: "k1",
            vaultId: "vault-a",
            scope: "read",
            createdAt: now - 1000,
            updatedAt: now - 1000,
            expiresAt: now + 60_000,
            consentVersion: 1,
            imagesConsented: true,
            version: 1,
          },
        },
      },
      updatedAt: now,
    });
    const roSw = setup([{ name: "get_entity", value: "duke" }], 200, [
      {
        name: "create_entity",
        value: JSON.stringify({ requestId: "ro-write", title: "Blocked" }),
      },
    ]);
    await roSw.push();
    expect(roSw.sent.find((m) => m.id === "0")?.text).toContain("Loyal.");
    expect(roSw.sent.find((m) => m.id === "w0")).toMatchObject({
      refused: "true",
    });
    expect(await waiting()).toBeUndefined();

    // 5. syncAiDisabledToIndexedDb(true) revokes active grants in the same transaction
    await syncAiDisabledToIndexedDb(true);
    const afterAiDisabled = (
      await entityDb.appSettings.get(CHAT_BRIDGE_GRANTS_KEY)
    )?.value;
    expect(afterAiDisabled.connections.k1.revokedReason).toBe("ai_disabled");
    expect(afterAiDisabled.grants.g1.revokedReason).toBe("ai_disabled");
  });

  it("denies writes when CHAT_BRIDGE_GRANTS_KEY is missing and share omits canWrite, and rejects expired legacy shares", async () => {
    const legacyReadOnlyShare: StoredBackgroundShare = {
      key: "k1",
      relayUrl: "https://relay",
      grant: { vaultId: "vault-a", expiresAt: Date.now() + 60_000 },
      defaultVisibility: "visible",
    };
    await allow(legacyReadOnlyShare);

    const readAndWrite = setup([{ name: "get_entity", value: "duke" }], 200, [
      {
        name: "create_entity",
        value: JSON.stringify({ requestId: "legacy-w1", title: "Blocked" }),
      },
    ]);
    await readAndWrite.push();
    expect(readAndWrite.sent.find((m) => m.id === "0")?.text).toContain(
      "Loyal.",
    );
    expect(readAndWrite.sent.find((m) => m.id === "w0")).toMatchObject({
      refused: "true",
    });
    expect(await waiting()).toBeUndefined();

    // Expired legacy share without registry row fails closed for reads as well.
    await allow({
      ...legacyReadOnlyShare,
      canWrite: true,
      grant: { vaultId: "vault-a", expiresAt: Date.now() - 1 },
    });
    const expiredLegacy = setup([{ name: "get_entity", value: "duke" }]);
    await expiredLegacy.push();
    expect(expiredLegacy.fetch).not.toHaveBeenCalled();
    expect(expiredLegacy.sent).toEqual([]);
  });

  it("notifies CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL when renewShare updates the grant registry", async () => {
    const now = Date.now();
    await allow();
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: {
        schemaVersion: 1,
        migratedFromLegacy: true,
        syncVersion: 1,
        connections: {
          k1: {
            connectionId: "k1",
            sessionKey: "k1",
            clientId: "c1",
            clientName: "ChatGPT",
            oauthScopeCeiling: "read_write",
            createdAt: now - 1000,
            expiresAt: now + 60_000,
            version: 1,
          },
        },
        grants: {
          g1: {
            grantId: "g1",
            connectionId: "k1",
            vaultId: "vault-a",
            scope: "read_write",
            createdAt: now - 1000,
            updatedAt: now - 1000,
            expiresAt: now + 60_000,
            consentVersion: 1,
            imagesConsented: true,
            version: 1,
          },
        },
      },
      updatedAt: now,
    });

    const posted: Array<{ name: string; data: unknown }> = [];
    class FakeBroadcastChannel {
      name: string;
      constructor(name: string) {
        this.name = name;
      }
      postMessage(data: unknown) {
        posted.push({ name: this.name, data });
      }
      close() {}
    }
    const originalBC = globalThis.BroadcastChannel;
    globalThis.BroadcastChannel =
      FakeBroadcastChannel as unknown as typeof BroadcastChannel;
    try {
      const nextExpiry = now + 120_000;
      await setup([], 200, [], nextExpiry).push();
      const updated = (await entityDb.appSettings.get(CHAT_BRIDGE_GRANTS_KEY))
        ?.value;
      expect(updated.connections.k1.expiresAt).toBe(nextExpiry);
      expect(updated.grants.g1.expiresAt).toBe(nextExpiry);
      expect(posted).toContainEqual({
        name: CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL,
        data: null,
      });
    } finally {
      globalThis.BroadcastChannel = originalBC;
    }
  });

  it("validates RequestEnvelope inside addChange transaction and rejects revoked/mismatched/downgraded grants (#6701)", async () => {
    const now = Date.now();
    await allow();
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: {
        schemaVersion: 1,
        migratedFromLegacy: false,
        syncVersion: 1,
        connections: {
          k1: {
            connectionId: "k1",
            sessionKey: "k1",
            clientId: "client-1",
            clientName: "ChatGPT",
            oauthScopeCeiling: "read_write",
            createdAt: now - 1000,
            expiresAt: now + 60_000,
            version: 1,
          },
        },
        grants: {
          g1: {
            grantId: "g1",
            connectionId: "k1",
            vaultId: "vault-a",
            scope: "read",
            createdAt: now - 1000,
            updatedAt: now - 1000,
            expiresAt: now + 60_000,
            consentVersion: 1,
            imagesConsented: true,
            version: 1,
          },
        },
      },
      updatedAt: now,
    });

    const envelopeBase = {
      contractVersion: 2 as const,
      requestId: "r-env-1",
      connectionId: "k1",
      clientId: "client-1",
      grantId: "g1",
      vaultId: "vault-a",
      scope: "read_write" as const,
      expectedVaultId: "vault-a",
      grantVersion: 1,
      admittedAt: now - 500,
      expiresAt: now + 60_000,
    };

    // 1. Grant in IndexedDB was downgraded to read -> addChange refuses even if envelope claimed read_write
    const sent1: Record<string, string>[] = [];
    let given1 = false;
    await handleChatPush({
      showNotification: async () => {},
      fetch: async (url, init) => {
        if (url === "https://relay/take") {
          const changes = given1
            ? []
            : [
                {
                  id: "w-downgraded",
                  name: "create_entity",
                  value: JSON.stringify({
                    requestId: "req-downgraded",
                    title: "Blocked",
                    expectedVaultId: "vault-a",
                  }),
                  envelope: envelopeBase,
                },
              ];
          given1 = true;
          return Response.json({ reads: [], writes: 0, changes });
        }
        sent1.push(Object.fromEntries(init.body as URLSearchParams) as never);
        return new Response(null, { status: 204 });
      },
    });
    expect(sent1.find((m) => m.id === "w-downgraded")).toMatchObject({
      refused: "true",
    });
    expect(await waiting()).toBeUndefined();

    // 2. Grant in IndexedDB is read_write, but envelope has mismatched vaultId -> refused before storing
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: {
        schemaVersion: 1,
        migratedFromLegacy: false,
        syncVersion: 2,
        connections: {
          k1: {
            connectionId: "k1",
            sessionKey: "k1",
            clientId: "client-1",
            clientName: "ChatGPT",
            oauthScopeCeiling: "read_write",
            createdAt: now - 1000,
            expiresAt: now + 60_000,
            version: 1,
          },
        },
        grants: {
          g1: {
            grantId: "g1",
            connectionId: "k1",
            vaultId: "vault-a",
            scope: "read_write",
            createdAt: now - 1000,
            updatedAt: now - 1000,
            expiresAt: now + 60_000,
            consentVersion: 1,
            imagesConsented: true,
            version: 2,
          },
        },
      },
      updatedAt: now,
    });
    const sent2: Record<string, string>[] = [];
    let given2 = false;
    await handleChatPush({
      showNotification: async () => {},
      fetch: async (url, init) => {
        if (url === "https://relay/take") {
          const changes = given2
            ? []
            : [
                {
                  id: "w-mismatch",
                  name: "create_entity",
                  value: JSON.stringify({
                    requestId: "req-mismatch",
                    title: "BlockedMismatch",
                    expectedVaultId: "vault-b",
                  }),
                  envelope: {
                    ...envelopeBase,
                    vaultId: "vault-b",
                    expectedVaultId: "vault-b",
                  },
                },
              ];
          given2 = true;
          return Response.json({ reads: [], writes: 0, changes });
        }
        sent2.push(Object.fromEntries(init.body as URLSearchParams) as never);
        return new Response(null, { status: 204 });
      },
    });
    expect(
      JSON.parse(sent2.find((m) => m.id === "w-mismatch")!.text),
    ).toMatchObject({
      status: "invalid",
      errorCode: "vault_mismatch",
      vaultId: "vault-a",
    });
    expect(await waiting()).toBeUndefined();

    // 3. Valid grant + matching envelope succeeds and attaches provenance onto StoredChange
    const sent3: Record<string, string>[] = [];
    let given3 = false;
    await handleChatPush({
      showNotification: async () => {},
      fetch: async (url, init) => {
        if (url === "https://relay/take") {
          const changes = given3
            ? []
            : [
                {
                  id: "w-ok",
                  name: "create_entity",
                  value: JSON.stringify({
                    requestId: "req-ok",
                    title: "AllowedKeep",
                    expectedVaultId: "vault-a",
                  }),
                  envelope: envelopeBase,
                },
              ];
          given3 = true;
          return Response.json({ reads: [], writes: 0, changes });
        }
        sent3.push(Object.fromEntries(init.body as URLSearchParams) as never);
        return new Response(null, { status: 204 });
      },
    });
    expect(JSON.parse(sent3.find((m) => m.id === "w-ok")!.text)).toMatchObject({
      status: "stored",
      vaultId: "vault-a",
    });
    const storedRows = await waiting();
    expect(storedRows).toHaveLength(1);
    expect(storedRows[0]).toMatchObject({
      requestId: "req-ok",
      vaultId: "vault-a",
      grantId: "g1",
      connectionId: "k1",
      clientId: "client-1",
      scope: "read_write",
    });
  });

  describe("Multi-vault inactive vault access (#6703)", () => {
    afterEach(async () => {
      const db = await getDB();
      await db.clear("vaults");
      await db.clear("settings");
    });

    it("opens and stores changes for authorised inactive vault B while vault A is active, and fails closed on revocation/expiry/aiDisabled/deleted vault", async () => {
      const now = Date.now();
      const codexDb = await getDB();
      await codexDb.put("vaults", {
        id: "vault-a",
        name: "Vault A",
        createdAt: 1,
        lastOpenedAt: 1,
        entityCount: 2,
      });
      await codexDb.put("vaults", {
        id: "vault-b",
        name: "Vault B",
        createdAt: 1,
        lastOpenedAt: 1,
        entityCount: 1,
      });

      await allow({ ...share, defaultVisibility: "visible", paused: true });
      await entityDb.appSettings.put({
        key: CHAT_BRIDGE_GRANTS_KEY,
        value: {
          schemaVersion: 1,
          migratedFromLegacy: false,
          syncVersion: 1,
          connections: {
            k1: {
              connectionId: "k1",
              sessionKey: "k1",
              clientId: "client-1",
              clientName: "ChatGPT",
              oauthScopeCeiling: "read_write",
              createdAt: now - 1000,
              expiresAt: now + 60_000,
              version: 1,
            },
          },
          grants: {
            "g-a": {
              grantId: "g-a",
              connectionId: "k1",
              vaultId: "vault-a",
              scope: "read_write",
              createdAt: now - 1000,
              updatedAt: now - 1000,
              expiresAt: now + 60_000,
              consentVersion: 1,
              imagesConsented: true,
              version: 1,
            },
            "g-b": {
              grantId: "g-b",
              connectionId: "k1",
              vaultId: "vault-b",
              scope: "read_write",
              createdAt: now - 1000,
              updatedAt: now - 1000,
              expiresAt: now + 60_000,
              consentVersion: 1,
              imagesConsented: true,
              version: 1,
            },
          },
        },
        updatedAt: now,
      });

      const envB = {
        contractVersion: 2 as const,
        requestId: "req-b-1",
        connectionId: "k1",
        clientId: "client-1",
        grantId: "g-b",
        vaultId: "vault-b",
        scope: "read_write" as const,
        expectedVaultId: "vault-b",
        grantVersion: 1,
        admittedAt: now - 500,
        expiresAt: now + 60_000,
      };

      const handlers = createChatAnswerVaultHandlers({
        multiVaultEnabled: true,
      });

      // 1. Reads vault B only, and fails closed to hidden visibility even though vault A's share is visible
      const openedB = await handlers.openVault(share, envB);
      expect(openedB.aiDisabled).toBe(false);
      expect(openedB.entries.map((e) => e.id)).toEqual(["other"]);
      expect(openedB.texts.get("other")?.content).toBe(
        "A king of another vault.",
      );
      expect(openedB.isSecret(openedB.entries[0])).toBe(true);

      // 2. Stores change into vault B queue without touching vault A queue
      const addRes = await handlers.addChange(
        share,
        {
          kind: "entry",
          requestId: "req-b-create",
          payload: "{}",
          title: "Vault B Note",
          id: "vault-b-note",
          vaultId: "vault-b",
          grantId: "g-b",
          connectionId: "k1",
          clientId: "client-1",
          scope: "read_write",
          command: {
            name: "create_entity",
            requestId: "req-b-create",
            title: "Vault B Note",
            expectedVaultId: "vault-b",
          },
        },
        [],
        envB,
      );
      expect(addRes).toBe("added");
      expect(await waiting("vault-b")).toHaveLength(1);
      expect(await waiting("vault-a")).toBeUndefined();

      // 3. Deleted vault B is rejected cleanly
      await codexDb.delete("vaults", "vault-b");
      const deletedOpen = await handlers.openVault(share, envB);
      expect(deletedOpen.aiDisabled).toBe(true);
      expect(deletedOpen.entries).toEqual([]);
      const deletedAdd = await handlers.addChange(
        share,
        {
          kind: "entry",
          requestId: "req-b-del",
          payload: "{}",
          title: "Blocked",
          id: "blocked",
          vaultId: "vault-b",
          command: {
            name: "create_entity",
            requestId: "req-b-del",
            title: "Blocked",
            expectedVaultId: "vault-b",
          },
        },
        (await waiting("vault-b")) ?? [],
        envB,
      );
      expect(deletedAdd).toBe("ended");

      // Restore vault-b record, then verify AI disabled, revoked, and expired grants fail closed
      await codexDb.put("vaults", {
        id: "vault-b",
        name: "Vault B",
        createdAt: 1,
        lastOpenedAt: 1,
        entityCount: 1,
      });

      await allowAi(true);
      expect((await handlers.openVault(share, envB)).aiDisabled).toBe(true);
      await allowAi(false);

      const currentGrants = (await entityDb.appSettings.get(
        CHAT_BRIDGE_GRANTS_KEY,
      ))!.value;
      await entityDb.appSettings.put({
        key: CHAT_BRIDGE_GRANTS_KEY,
        value: {
          ...currentGrants,
          grants: {
            ...currentGrants.grants,
            "g-b": {
              ...currentGrants.grants["g-b"],
              revokedAt: now,
              revokedReason: "user_revoked",
            },
          },
        },
        updatedAt: now,
      });
      expect((await handlers.openVault(share, envB)).aiDisabled).toBe(true);

      await entityDb.appSettings.put({
        key: CHAT_BRIDGE_GRANTS_KEY,
        value: {
          ...currentGrants,
          grants: {
            ...currentGrants.grants,
            "g-b": {
              ...currentGrants.grants["g-b"],
              expiresAt: now - 1,
            },
          },
        },
        updatedAt: now,
      });
      expect((await handlers.openVault(share, envB)).aiDisabled).toBe(true);
    });
  });

  it("answers audit_vault and analyze_graph from Dexie (including pending changes, defaultVisibility, vault isolation, and AI-disabled)", async () => {
    await cacheService.set(
      "vault-a:hermit.md",
      1,
      entity("hermit", {
        type: "character",
        content: "",
        lore: "Secret exile.",
        labels: ["npc"],
      }),
    );
    await cacheService.set(
      "vault-a:chapel.md",
      1,
      entity("chapel", {
        type: "location",
        parent: "king",
        content: "",
        lore: "",
        labels: ["site"],
      }),
    );
    await allow();

    // Queue a background create in vault-a so withChanges overlay is visible to diagnostics immediately
    const writeRes = setup([], 200, [
      {
        name: "create_entity",
        value: JSON.stringify({
          requestId: "diag-bg-create",
          title: "Watchtower",
          type: "location",
          content: "Overlooks the ridge.",
          gmOnlyLore: "Secret beacon tunnel.",
        }),
      },
    ]);
    await writeRes.push();

    const diagRes = setup([
      {
        name: "audit_vault",
        value: JSON.stringify({
          includeContainment: true,
          categories: ["zeroConnections", "missingDescriptions"],
          limit: 10,
        }),
      },
      {
        name: "analyze_graph",
        value: JSON.stringify({
          includeContainment: true,
          sections: [
            "orphans",
            "disconnectedComponents",
            "bridges",
            "directedStats",
          ],
          reachabilityFrom: "chapel",
        }),
      },
    ]);
    await diagRes.push();
    const byId = Object.fromEntries(
      diagRes.sent.map((entry) => [entry.id, entry.text]),
    );
    const audit = JSON.parse(byId["0"]);
    expect(audit).toMatchObject({
      draftPolicy: "exclude",
      includeContainment: true,
      countMode: "edges",
      snapshotEntityCount: 5, // king, duke, hermit, chapel, watchtower (excludes vault-b:other)
      scopedEntityCount: 5,
      counts: {
        totalEntities: 5,
        missingDescriptions: 1, // chapel only (hermit has lore, watchtower has content)
        zeroConnections: 2, // hermit, watchtower
        unlabelled: 1, // watchtower
      },
      truncated: false,
    });
    expect(
      audit.findings.zeroConnections.items.map((i: { id: string }) => i.id),
    ).toEqual(["hermit", "watchtower"]);
    expect(
      audit.findings.missingDescriptions.items.map((i: { id: string }) => i.id),
    ).toEqual(["chapel"]);
    expect(byId["0"]).not.toContain("Secret exile");
    expect(byId["0"]).not.toContain("Secret beacon tunnel");
    expect(byId["0"]).not.toContain("other-vault-only");

    const graph = JSON.parse(byId["1"]);
    expect(graph).toMatchObject({
      snapshotEntityCount: 5,
      edgeCount: 2, // king->duke, chapel->king (containment)
      orphans: { total: 2, returned: 2 },
      disconnectedComponents: {
        componentCount: 3, // {chapel, king, duke}, {hermit}, {watchtower}
        isolatedNodeCount: 2,
        clusterCount: 1,
        largestComponentSize: 3,
      },
      directedStats: {
        reachability: {
          originId: "chapel",
          existsInSnapshot: true,
          directedReachableCount: 3,
          undirectedReachableCount: 3,
        },
      },
    });
    expect(byId["1"]).not.toContain("Poisoned his brother");
    expect(byId["1"]).not.toContain("Secret beacon tunnel");

    // defaultVisibility: "hidden" marks all compact nodes hiddenFromPlayers: true
    await allow({ ...share, defaultVisibility: "hidden" });
    const hiddenRes = setup([
      {
        name: "audit_vault",
        value: JSON.stringify({ categories: ["zeroConnections"], limit: 5 }),
      },
      {
        name: "analyze_graph",
        value: JSON.stringify({ sections: ["orphans"], limit: 5 }),
      },
    ]);
    await hiddenRes.push();
    const hiddenAudit = JSON.parse(hiddenRes.sent[0].text);
    const hiddenGraph = JSON.parse(hiddenRes.sent[1].text);
    expect(
      hiddenAudit.findings.zeroConnections.items.every(
        (i: { hiddenFromPlayers?: boolean }) => i.hiddenFromPlayers === true,
      ),
    ).toBe(true);
    expect(
      hiddenGraph.orphans.items.every(
        (i: { hiddenFromPlayers?: boolean }) => i.hiddenFromPlayers === true,
      ),
    ).toBe(true);

    // AI disabled refuses background diagnostics
    await allowAi(true);
    const disabledRes = setup([{ name: "audit_vault", value: "{}" }]);
    await disabledRes.push();
    expect(disabledRes.fetch).not.toHaveBeenCalled();
    expect(disabledRes.sent).toEqual([]);
  });

  it("loads pruned chat-bridge-receipts:<vaultId> in openVault and resolves replayed writes without re-queuing", async () => {
    await allow();
    const { openVault } = createChatAnswerVaultHandlers();
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_RECEIPTS_PREFIX + "vault-a",
      value: "corrupt-receipts",
      updatedAt: 1,
    });
    const corruptOpened = await openVault(share);
    expect(corruptOpened.receipts).toEqual([]);

    const before = setup([{ name: "get_entity", value: "duke" }]);
    await before.push();
    const { revision } = JSON.parse(before.sent[0].text);
    const cmdValue = JSON.stringify({
      id: "duke",
      revision,
      requestId: "sw-receipt-1",
      add: ["guardian"],
    });
    const first = setup([], 200, [
      { name: "update_entity_labels", value: cmdValue },
    ]);
    await first.push();
    expect(JSON.parse(first.sent[0].text)).toMatchObject({
      status: "stored",
      id: "duke",
    });

    const queued = await waiting();
    expect(queued).toHaveLength(1);
    const { hashChangePayload } = await import("chat-bridge-engine");
    const payloadHash = await hashChangePayload(queued![0].payload);

    // Move queued item to an applied durable receipt as ChatBridgeChanges does.
    await entityDb.appSettings.delete(CHAT_BRIDGE_CHANGES_PREFIX + "vault-a");
    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_RECEIPTS_PREFIX + "vault-a",
      value: [
        {
          requestId: "sw-receipt-1",
          payloadHash,
          kind: "labels",
          outcome: "applied",
          at: Date.now(),
        },
      ],
      updatedAt: Date.now(),
    });

    const opened = await openVault(share);
    expect(opened.receipts).toHaveLength(1);

    const replaySame = setup([], 200, [
      { name: "update_entity_labels", value: cmdValue },
    ]);
    await replaySame.push();
    expect(JSON.parse(replaySame.sent[0].text)).toEqual({ status: "saved" });
    expect(await waiting()).toBeUndefined();

    const replayMismatch = setup([], 200, [
      {
        name: "update_entity_labels",
        value: JSON.stringify({
          id: "duke",
          revision,
          requestId: "sw-receipt-1",
          add: ["rogue"],
        }),
      },
    ]);
    await replayMismatch.push();
    expect(JSON.parse(replayMismatch.sent[0].text)).toMatchObject({
      status: "conflict",
    });
    expect(await waiting()).toBeUndefined();
  });

  describe("Pending-changes Web Lock serialization", () => {
    let restoreInnerLocks: (() => void) | undefined;

    const useLocks = (opts?: { abortOnRequest?: boolean }) => {
      restoreInnerLocks?.();
      const handle = installFakeWebLocks(opts);
      restoreInnerLocks = handle.restore;
      return handle;
    };

    afterEach(async () => {
      restoreInnerLocks?.();
      restoreInnerLocks = undefined;
      const db = await getDB();
      await db.clear("vaults");
      await db.clear("settings");
    });

    it("serializes SW openVault, planning, and queue append behind withPendingChangesLock(vaultId)", async () => {
      const locks = useLocks();
      await allow();
      const { withPendingChangesLock } =
        await import("../stores/chat-bridge-changes-lock");

      let lockEntered!: () => void;
      let releaseLock!: () => void;
      const entered = new Promise<void>((resolve) => {
        lockEntered = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });

      const holder = withPendingChangesLock("vault-a", async () => {
        lockEntered();
        await gate;
      });
      await entered;

      const { sent, push } = setup([], 200, [
        {
          name: "create_entity",
          value: JSON.stringify({ requestId: "sw-lock-1", title: "Harbour" }),
        },
      ]);
      const pushPromise = push();

      await vi.waitFor(() => {
        expect(locks.requestedNames).toEqual([
          "codex-chat-bridge-changes:vault-a",
          "codex-chat-bridge-changes:vault-a",
        ]);
      });
      expect(await waiting("vault-a")).toBeUndefined();
      expect(sent).toEqual([]);

      releaseLock();
      await holder;
      await pushPromise;

      expect(JSON.parse(sent[0].text)).toMatchObject({
        status: "stored",
        id: "harbour",
      });
      expect(await waiting("vault-a")).toMatchObject([
        { requestId: "sw-lock-1", title: "Harbour" },
      ]);
    });

    it("waits for a cloud pull that deletes an entity before reading/planning, avoiding stranded edits", async () => {
      const locks = useLocks();
      await allow();
      const before = setup([{ name: "get_entity", value: "king" }]);
      await before.push();
      const { revision } = JSON.parse(before.sent[0].text);
      // Reset recorded requests so the assertion below tracks only this race.
      locks.requestedNames.length = 0;

      const { withPendingChangesLock } =
        await import("../stores/chat-bridge-changes-lock");

      let pullEntered!: () => void;
      let releasePull!: () => void;
      const pullEnteredPromise = new Promise<void>((resolve) => {
        pullEntered = resolve;
      });
      const pullHolder = withPendingChangesLock("vault-a", async () => {
        pullEntered();
        await new Promise<void>((resolve) => {
          releasePull = resolve;
        });
        // Simulate cloud pull deleting "king" while holding the lock.
        await entityDb.graphEntities.delete(["vault-a", "king"]);
        await entityDb.entityContent.delete(["vault-a", "king"]);
        expect(
          await entityDb.graphEntities.get(["vault-a", "king"]),
        ).toBeUndefined();
        expect(
          await entityDb.entityContent.get(["vault-a", "king"]),
        ).toBeUndefined();
      });
      await pullEnteredPromise;

      const race = setup([], 200, [
        {
          name: "update_entity",
          value: JSON.stringify({
            id: "king",
            revision,
            requestId: "stale-edit-after-pull-delete",
            field: "content",
            body: "Should not be stored.",
          }),
        },
        {
          name: "create_relationship",
          value: JSON.stringify({
            requestId: "stale-link-after-pull-delete",
            sourceId: "duke",
            targetId: "king",
            relation: "loyal to",
          }),
        },
        {
          name: "create_entity",
          value: JSON.stringify({
            requestId: "stale-child-after-pull-delete",
            title: "Orphan Tower",
            parentId: "king",
          }),
        },
      ]);
      const pushPromise = race.push();

      await vi.waitFor(() => {
        expect(locks.requestedNames).toEqual([
          "codex-chat-bridge-changes:vault-a",
          "codex-chat-bridge-changes:vault-a",
        ]);
      });
      expect(await waiting("vault-a")).toBeUndefined();
      expect(race.sent).toEqual([]);

      releasePull();
      await pullHolder;
      await pushPromise;

      expect(await waiting("vault-a")).toBeUndefined();
      expect(race.sent).toHaveLength(3);
      for (const reply of race.sent) {
        const parsed = JSON.parse(reply.text);
        expect(parsed.status).not.toBe("stored");
      }
      expect(JSON.parse(race.sent[0].text)).toMatchObject({
        status: "conflict",
      });
    });

    it("does not append to a vault deleted while SW waits for the lock (single-vault and multi-vault)", async () => {
      const locks = useLocks();
      const { withPendingChangesLock } =
        await import("../stores/chat-bridge-changes-lock");

      // Single-vault mode: share removed while waiting on lock.
      await allow();
      let singleEntered!: () => void;
      let releaseSingle!: () => void;
      const singleEnteredPromise = new Promise<void>((resolve) => {
        singleEntered = resolve;
      });
      const singleHolder = withPendingChangesLock("vault-a", async () => {
        singleEntered();
        await new Promise<void>((resolve) => {
          releaseSingle = resolve;
        });
      });
      await singleEnteredPromise;

      const single = setup([], 200, [
        {
          name: "create_entity",
          value: JSON.stringify({ requestId: "sw-del-a", title: "Ghost A" }),
        },
      ]);
      const singlePush = single.push();
      await vi.waitFor(() => {
        expect(locks.requestedNames).toEqual([
          "codex-chat-bridge-changes:vault-a",
          "codex-chat-bridge-changes:vault-a",
        ]);
      });
      expect(await waiting("vault-a")).toBeUndefined();

      await entityDb.appSettings.delete(CHAT_BRIDGE_BACKGROUND_KEY);
      await entityDb.appSettings.delete(CHAT_BRIDGE_CHANGES_PREFIX + "vault-a");
      releaseSingle();
      await singleHolder;
      await singlePush;

      expect(await waiting("vault-a")).toBeUndefined();
      expect(single.sent).toMatchObject([
        { key: "k1", id: "w0", refused: "true" },
      ]);
      expect(single.sent[0].text).toBeUndefined();

      // Multi-vault mode: vault record deleted from CodexCryptica.vaults while waiting on lock.
      const now = Date.now();
      const codexDb = await getDB();
      await codexDb.put("vaults", {
        id: "vault-b",
        name: "Vault B",
        createdAt: 1,
        lastOpenedAt: 1,
        entityCount: 1,
      });
      await allow({ ...share, defaultVisibility: "visible", paused: true });
      await entityDb.appSettings.put({
        key: CHAT_BRIDGE_GRANTS_KEY,
        value: {
          schemaVersion: 1,
          migratedFromLegacy: false,
          syncVersion: 1,
          connections: {
            k1: {
              connectionId: "k1",
              sessionKey: "k1",
              clientId: "client-1",
              clientLabel: "ChatGPT",
              createdAt: now - 1000,
              expiresAt: now + 60_000,
            },
          },
          grants: {
            "g-b": {
              grantId: "g-b",
              connectionId: "k1",
              clientId: "client-1",
              vaultId: "vault-b",
              scope: "read_write",
              version: 1,
              createdAt: now - 1000,
            },
          },
        },
        updatedAt: now,
      });

      let multiEntered!: () => void;
      let releaseMulti!: () => void;
      const multiEnteredPromise = new Promise<void>((resolve) => {
        multiEntered = resolve;
      });
      const multiHolder = withPendingChangesLock("vault-b", async () => {
        multiEntered();
        await new Promise<void>((resolve) => {
          releaseMulti = resolve;
        });
      });
      await multiEnteredPromise;

      const handlers = createChatAnswerVaultHandlers({
        multiVaultEnabled: true,
      });
      const envB = {
        contractVersion: 2 as const,
        requestId: "req-b-del-lock",
        connectionId: "k1",
        clientId: "client-1",
        grantId: "g-b",
        vaultId: "vault-b",
        scope: "read_write" as const,
        expectedVaultId: "vault-b",
        grantVersion: 1,
        admittedAt: now - 500,
        expiresAt: now + 60_000,
      };
      const addPromise = handlers.addChange(
        share,
        {
          kind: "entry",
          requestId: "req-b-del-lock",
          payload: "{}",
          title: "Ghost B",
          id: "ghost-b",
          vaultId: "vault-b",
          grantId: "g-b",
          connectionId: "k1",
          clientId: "client-1",
          scope: "read_write",
          command: {
            name: "create_entity",
            requestId: "req-b-del-lock",
            title: "Ghost B",
            expectedVaultId: "vault-b",
          },
        },
        [],
        envB,
      );

      await vi.waitFor(() => {
        expect(
          locks.requestedNames.filter(
            (name) => name === "codex-chat-bridge-changes:vault-b",
          ),
        ).toHaveLength(2);
      });
      expect(await waiting("vault-b")).toBeUndefined();

      await codexDb.delete("vaults", "vault-b");
      await entityDb.appSettings.delete(CHAT_BRIDGE_CHANGES_PREFIX + "vault-b");
      releaseMulti();
      await multiHolder;

      expect(await addPromise).toBe("ended");
      expect(await waiting("vault-b")).toBeUndefined();
    });

    it("fails cleanly without a stored ack when acquiring the pending-changes lock times out", async () => {
      useLocks({ abortOnRequest: true });
      await allow();

      const { sent, push } = setup([], 200, [
        {
          name: "create_entity",
          value: JSON.stringify({
            requestId: "sw-timeout-1",
            title: "Blocked By Timeout",
          }),
        },
      ]);
      await push();

      expect(await waiting("vault-a")).toBeUndefined();
      expect(sent).toMatchObject([{ key: "k1", id: "w0", refused: "true" }]);
      expect(sent[0].text).toBeUndefined();
    });

    it("fails closed without a stored ack when navigator.locks is unavailable", async () => {
      const originalLocks = Object.getOwnPropertyDescriptor(
        globalThis.navigator,
        "locks",
      );
      delete (globalThis.navigator as { locks?: unknown }).locks;
      try {
        await allow();
        const { sent, push } = setup([], 200, [
          {
            name: "create_entity",
            value: JSON.stringify({
              requestId: "sw-no-locks-1",
              title: "Blocked Without Web Locks",
            }),
          },
        ]);
        await push();

        expect(await waiting("vault-a")).toBeUndefined();
        expect(sent).toMatchObject([{ key: "k1", id: "w0", refused: "true" }]);
        expect(sent[0].text).toBeUndefined();

        const handlers = createChatAnswerVaultHandlers();
        const directRes = await handlers.addChange(
          share,
          {
            kind: "entry",
            requestId: "sw-no-locks-direct",
            payload: "{}",
            title: "Blocked Direct",
            id: "blocked-direct",
            command: {
              name: "create_entity",
              requestId: "sw-no-locks-direct",
              title: "Blocked Direct",
            },
          },
          [],
        );
        expect(directRes).toBe("ended");
        expect(await waiting("vault-a")).toBeUndefined();
      } finally {
        if (originalLocks) {
          Object.defineProperty(globalThis.navigator, "locks", originalLocks);
        }
      }
    });
  });
});
