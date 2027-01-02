import { describe, expect, it, vi } from "vitest";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_GRANTS_KEY,
} from "../config/chat-bridge";
import { ChatBridgeBackground } from "./chat-bridge-background";

const share = { key: "k1", grant: { vaultId: "a", expiresAt: 1000 } };

function setup({
  permission = "granted" as NotificationPermission,
  status = 204,
  hasKey = true,
} = {}) {
  const rows = new Map<string, any>();
  const posts: Record<string, string>[] = [];
  const revoked: { fields: Record<string, string>; init: RequestInit }[] = [];
  /** How the relay answers. Tests replace these to fail or to interfere. */
  const relay = {
    subscribe: async () => new Response(null, { status }),
    revoke: async () => new Response(null, { status: 204 }),
  };
  const listeners = new Set<any>();
  const old = { unsubscribe: vi.fn(async () => true) };
  const pushManager = {
    subscribe: vi.fn(async (_options: object) => ({
      endpoint: "https://push/1",
    })),
    getSubscription: vi.fn(async () => old as typeof old | null),
  };
  let txTail: Promise<unknown> = Promise.resolve();
  const runTx = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = txTail.then(fn, fn);
    txTail = run.catch(() => undefined);
    return run;
  };
  const deps = {
    table: {
      get: async (key: string) => rows.get(key),
      put: async (row: any) => void rows.set(row.key, row),
      delete: async (key: string) => void rows.delete(key),
      update: async (key: string, change: (row: any) => boolean | void) => {
        const row = structuredClone(rows.get(key));
        if (row && change(row) !== false) rows.set(key, row);
        return row ? 1 : 0;
      },
      db: {
        transaction: (_mode: string, _table: unknown, fn: () => Promise<any>) =>
          runTx(fn),
      },
    } as never,
    fetch: async (url: string, init?: RequestInit) => {
      if (url.endsWith("/push-key"))
        return new Response(hasKey ? "public-key" : null, {
          status: hasKey ? 200 : 404,
        });
      const fields = Object.fromEntries(init!.body as URLSearchParams);
      if (url.endsWith("/revoke")) {
        revoked.push({ fields, init: init! });
        return relay.revoke();
      }
      posts.push(fields);
      return relay.subscribe();
    },
    notifications: { permission, requestPermission: async () => permission },
    worker: async () => ({ pushManager }) as never,
    openChannel: () => {
      const channel = {
        onmessage: null as any,
        postMessage: (data: string) =>
          listeners.forEach(
            (other) => other !== channel && other.onmessage?.({ data }),
          ),
        close: () => void listeners.delete(channel),
      };
      listeners.add(channel);
      return channel;
    },
    now: () => 500,
  };
  return {
    background: new ChatBridgeBackground(deps),
    deps,
    rows,
    posts,
    revoked,
    relay,
    pushManager,
    old,
    listeners,
  };
}

describe("ChatBridgeBackground", () => {
  it("stores the share and gives the relay the push address", async () => {
    const { background, posts, pushManager } = setup();
    expect(await background.turnOn(share, "hidden", () => true)).toBeNull();
    expect(await background.load()).toMatchObject({
      ...share,
      defaultVisibility: "hidden",
    });
    expect(posts).toEqual([{ key: "k1", address: "https://push/1" }]);
    expect(pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: "public-key",
    });
    await background.forget("k1");
    expect(await background.load()).toBeNull();
  });

  it("gives the relay a new address, but only for a share that is on", async () => {
    const { background, posts, pushManager } = setup();
    await background.refreshAddress("k1");
    expect(posts).toEqual([]);
    await background.turnOn(share, "hidden", () => true);
    pushManager.subscribe.mockResolvedValueOnce({ endpoint: "https://push/2" });
    await background.refreshAddress("k1");
    expect(posts.at(-1)).toEqual({ key: "k1", address: "https://push/2" });

    const denied = setup({ permission: "denied" });
    await denied.background.refreshAddress("k1");
    expect(denied.pushManager.subscribe).not.toHaveBeenCalled();
  });

  it("replaces a subscription made with an older key", async () => {
    const { background, pushManager, old } = setup();
    pushManager.subscribe.mockRejectedValueOnce(new Error("other key"));
    expect(await background.turnOn(share, "visible", () => true)).toBeNull();
    expect(old.unsubscribe).toHaveBeenCalled();
  });

  it("leaves nothing behind when it cannot be set up", async () => {
    const blocked = setup({ permission: "denied" });
    expect(await blocked.background.turnOn(share, "visible", () => true)).toBe(
      "blocked",
    );
    const missing = setup({ hasKey: false });
    const refused = setup({ status: 410 });
    const ended = setup();
    for (const [{ background }, current] of [
      [missing, true],
      [refused, true],
      [ended, false],
    ] as const)
      expect(await background.turnOn(share, "visible", () => current)).toBe(
        "unavailable",
      );
    for (const { rows } of [blocked, missing, refused, ended])
      expect(rows.get(ROW)).toBeUndefined();
    for (const { rows } of [blocked, missing, ended]) expect(rows.size).toBe(0);
    expect(refused.rows.get(CHAT_BRIDGE_AI_DISABLED_KEY)?.value).toBe(false);
  });

  it("is not supported in a browser that cannot be woken", async () => {
    const { deps } = setup();
    const none = new ChatBridgeBackground({ ...deps, notifications: null });
    expect([none.isSupported, none.isAllowed]).toEqual([false, false]);
    expect(await none.turnOn(share, "visible", () => true)).toBe("unavailable");
  });

  it("forgets its own share only", async () => {
    const { background } = setup();
    await background.save(share, "visible");
    await background.forget("another");
    expect(await background.load()).not.toBeNull();
    await background.forget("k1");
    expect(await background.load()).toBeNull();
  });

  it("keeps the chat app's name for the worker and the next page", async () => {
    const { background } = setup();
    await background.save({ ...share, client: "Claude" }, "visible");
    expect(await background.load()).toMatchObject({ client: "Claude" });
    expect(await background.findAbandoned()).toMatchObject({
      client: "Claude",
    });
  });

  it("finds a share whose page is gone, and leaves one that is held", async () => {
    const { background, listeners } = setup();
    expect(await background.findAbandoned()).toBeNull();
    await background.save(share, "visible");
    const release = background.hold();
    expect(await background.findAbandoned()).toBeNull();
    release();
    expect(await background.findAbandoned()).toEqual({
      ...share,
      pairingCode: "",
      codeExpiresAt: 0,
    });
    expect(listeners.size).toBe(0);
  });

  it("allows reclaim when a holding tab is paused or disconnected, while blocking when active or legacy 'me'", async () => {
    const { background, deps } = setup();
    await background.save(share, "visible");

    // Paused on another vault -> yields so reopened tab on the paired vault can claim.
    const releasePaused = background.hold(() => ({
      activeOnVault: false,
      paused: true,
      connected: true,
    }));
    expect(await background.findAbandoned()).toEqual({
      ...share,
      pairingCode: "",
      codeExpiresAt: 0,
    });
    releasePaused();

    // Disconnected / reconnecting -> yields.
    const releaseDisconnected = background.hold(() => ({
      activeOnVault: true,
      paused: false,
      connected: false,
    }));
    expect(await background.findAbandoned()).toEqual({
      ...share,
      pairingCode: "",
      codeExpiresAt: 0,
    });
    releaseDisconnected();

    // Actively holding paired vault -> blocks reclaim.
    const releaseActive = background.hold(() => ({
      activeOnVault: true,
      paused: false,
      connected: true,
    }));
    expect(await background.findAbandoned()).toBeNull();
    releaseActive();

    // Legacy tab responding with string "me" -> blocks reclaim.
    const legacy = deps.openChannel()!;
    legacy.onmessage = ({ data }) => {
      if (data === "who") legacy.postMessage("me");
    };
    expect(await background.findAbandoned()).toBeNull();
    legacy.close();
  });

  it("fails closed on findAbandoned when grant registry in IndexedDB is corrupt", async () => {
    const { background, rows } = setup();
    await background.save(share, "visible");
    rows.set(CHAT_BRIDGE_GRANTS_KEY, {
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: { corrupt: true },
      updatedAt: 500,
    });
    expect(await background.findAbandoned()).toBeNull();
  });

  it("stands down on findAbandoned when BroadcastChannel probing is unavailable or throws", async () => {
    const { deps } = setup();
    const unavailable = new (
      await import("./chat-bridge-background")
    ).ChatBridgeBackground({ ...deps, openChannel: () => null });
    await unavailable.save(share, "visible");
    expect(await unavailable.findAbandoned()).toBeNull();

    const throwing = new (
      await import("./chat-bridge-background")
    ).ChatBridgeBackground({
      ...deps,
      openChannel: () => {
        throw new Error("blocked");
      },
    });
    expect(await throwing.findAbandoned()).toBeNull();
  });

  it("drops an expired share quietly", async () => {
    const { background, rows } = setup();
    await background.save(
      { ...share, grant: { ...share.grant, expiresAt: 500 } },
      "visible",
    );
    expect(await background.findAbandoned()).toBeNull();
    expect(rows.get(ROW)).toBeUndefined();
  });

  const next = { key: "k2", grant: { vaultId: "b", expiresAt: 2000 } };
  const ROW = CHAT_BRIDGE_BACKGROUND_KEY;
  /** A browser whose slot holds the first share. */
  async function held() {
    const context = setup();
    await context.background.turnOn(share, "hidden", () => true);
    const [[key, row]] = context.rows;
    // Saved by an older build of the app, so that restoring is seen to keep it.
    context.rows.set(key, {
      ...row,
      value: { ...row.value, relayUrl: "https://old-relay" },
    });
    return { ...context, key, before: context.rows.get(key) };
  }

  it("ends the share that held the slot, once the new one is set up", async () => {
    const { background, revoked, relay } = await held();
    relay.subscribe = async () => {
      expect(revoked).toEqual([]);
      return new Response(null, { status: 204 });
    };
    expect(await background.turnOn(next, "visible", () => true)).toBeNull();
    expect((await background.load())?.key).toBe("k2");
    expect(revoked).toEqual([
      {
        fields: { key: "k1" },
        init: expect.objectContaining({
          method: "POST",
          credentials: "omit",
          keepalive: true,
        }),
      },
    ]);
  });

  it.each([
    ["is refused", async () => new Response(null, { status: 410 })],
    [
      "cannot be reached",
      async (): Promise<Response> => {
        throw new TypeError("offline");
      },
    ],
  ])("keeps the old share when the relay %s", async (_name, subscribe) => {
    const { background, rows, key, before, revoked, relay } = await held();
    relay.subscribe = subscribe;
    expect(await background.turnOn(next, "visible", () => true)).toBe(
      "unavailable",
    );
    expect(rows.get(key)).toEqual(before);
    expect(revoked).toEqual([]);
  });

  it("leaves the slot alone when it fails before storing", async () => {
    const { background, rows, key, before, revoked, pushManager } =
      await held();
    pushManager.subscribe.mockRejectedValue(new Error("no push"));
    pushManager.getSubscription.mockResolvedValue(null);
    expect(await background.turnOn(next, "visible", () => true)).toBe(
      "unavailable",
    );
    expect(await background.turnOn(next, "visible", () => false)).toBe(
      "unavailable",
    );
    expect(rows.get(key)).toEqual(before);
    expect(revoked).toEqual([]);
  });

  it("keeps the old share when the new one is disconnected meanwhile", async () => {
    // The page forgets the new share itself, or has not got round to it yet.
    for (const forgets of [true, false]) {
      const { background, rows, key, before, revoked, relay } = await held();
      let current = true;
      relay.subscribe = async () => {
        current = false;
        if (forgets) await background.forget("k2");
        return new Response(null, { status: 204 });
      };
      expect(await background.turnOn(next, "visible", () => current)).toBe(
        "unavailable",
      );
      expect(rows.get(key)).toEqual(before);
      expect(revoked).toEqual([]);
    }
  });

  it("leaves a third share that took the slot during set-up", async () => {
    const { background, revoked, relay } = await held();
    relay.subscribe = async () => {
      await background.save({ ...next, key: "k3" }, "visible");
      return new Response(null, { status: 410 });
    };
    await background.turnOn(next, "visible", () => true);
    expect((await background.load())?.key).toBe("k3");
    expect(revoked).toEqual([]);
  });

  it("revokes nothing for the share already in the slot", async () => {
    const { background, revoked, relay } = await held();
    expect(await background.turnOn(share, "visible", () => true)).toBeNull();
    expect(revoked).toEqual([]);
    relay.subscribe = async () => new Response(null, { status: 410 });
    await background.turnOn(share, "visible", () => true);
    expect(await background.load()).toBeNull();
    expect(revoked).toEqual([]);
  });

  it.each([
    ["is refused", async () => new Response(null, { status: 403 })],
    [
      "fails",
      async (): Promise<Response> => {
        throw new TypeError("offline");
      },
    ],
    ["never ends", () => new Promise<Response>(() => {})],
  ])("is still on when ending the old share %s", async (_name, revoke) => {
    const { background, relay, revoked } = await held();
    relay.revoke = revoke;
    expect(await background.turnOn(next, "visible", () => true)).toBeNull();
    expect((await background.load())?.key).toBe("k2");
    expect(revoked).toHaveLength(1);
  });

  it("renews its own share only, and never creates one", async () => {
    const { background, rows } = setup();
    await background.renew(share, "visible");
    expect(rows.size).toBe(0);

    await background.save(next, "visible");
    const before = rows.get(ROW);
    await background.renew(share, "hidden");
    expect(rows.get(ROW)).toEqual(before);

    const grant = { ...next.grant, expiresAt: 3000 };
    await background.renew({ ...next, grant }, "hidden");
    expect(await background.load()).toMatchObject({
      key: "k2",
      grant,
      defaultVisibility: "hidden",
    });
  });

  it("refuses turnOn, save, renew, refreshAddress, and findAbandoned when AI is disabled", async () => {
    const { background, rows, posts } = setup();
    await background.save(share, "visible");
    rows.set(CHAT_BRIDGE_AI_DISABLED_KEY, {
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: true,
      updatedAt: 500,
    });

    expect(await background.turnOn(share, "hidden", () => true)).toBe(
      "unavailable",
    );
    expect(await background.save(next, "visible")).toBe(false);
    await background.renew(
      { ...share, grant: { vaultId: "a", expiresAt: 9 } },
      "hidden",
    );
    expect((await background.load())?.grant.expiresAt).toBe(1000);
    await background.refreshAddress(share.key);
    expect(posts).toEqual([]);
    expect(await background.findAbandoned()).toBeNull();
    expect(await background.load()).toBeNull();
  });

  it("writes explicit CHAT_BRIDGE_AI_DISABLED_KEY: false on save, turnOn, and matching renew", async () => {
    const { background, rows } = setup();

    // Direct save writes CHAT_BRIDGE_AI_DISABLED_KEY: false alongside the share.
    expect(await background.save(share, "visible")).toBe(true);
    expect(rows.get(CHAT_BRIDGE_AI_DISABLED_KEY)).toEqual({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: false,
      updatedAt: 500,
    });

    // Clear AI disabled row to simulate a pre-upgrade stored share without the flag.
    rows.delete(CHAT_BRIDGE_AI_DISABLED_KEY);
    // Mismatched share key must NOT heal the flag.
    await background.renew(next, "hidden");
    expect(rows.get(CHAT_BRIDGE_AI_DISABLED_KEY)).toBeUndefined();

    // Matching share key heals CHAT_BRIDGE_AI_DISABLED_KEY: false.
    await background.renew(
      { ...share, grant: { ...share.grant, expiresAt: 2000 } },
      "hidden",
    );
    expect(rows.get(CHAT_BRIDGE_AI_DISABLED_KEY)).toEqual({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: false,
      updatedAt: 500,
    });

    // turnOn also ensures CHAT_BRIDGE_AI_DISABLED_KEY: false is stored.
    rows.clear();
    expect(await background.turnOn(share, "visible", () => true)).toBeNull();
    expect(rows.get(CHAT_BRIDGE_AI_DISABLED_KEY)).toEqual({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: false,
      updatedAt: 500,
    });
  });

  it("never clears aiDisabled or restores a share when aiDisabled is enabled concurrently with save, renew, or turnOn", async () => {
    const { background, deps, rows, relay } = setup();
    const disableInTx = () =>
      (deps.table as any).db.transaction("rw", deps.table, async () => {
        rows.set(CHAT_BRIDGE_AI_DISABLED_KEY, {
          key: CHAT_BRIDGE_AI_DISABLED_KEY,
          value: true,
          updatedAt: 600,
        });
        rows.delete(ROW);
      });

    // 1. Disabling inside the transaction queue before save runs aborts save cleanly.
    await background.save(share, "visible");
    const [disabledFirst, savedSecond] = await Promise.all([
      disableInTx(),
      background.save(next, "hidden"),
    ]);
    expect(disabledFirst).toBeUndefined();
    expect(savedSecond).toBe(false);
    expect(rows.get(CHAT_BRIDGE_AI_DISABLED_KEY)?.value).toBe(true);
    expect(rows.get(ROW)).toBeUndefined();

    // 2. Disabling while renew is queued must not re-enable AI or revive the share.
    rows.clear();
    await background.save(share, "visible");
    await Promise.all([
      disableInTx(),
      background.renew(
        { ...share, grant: { ...share.grant, expiresAt: 4000 } },
        "hidden",
      ),
    ]);
    expect(rows.get(CHAT_BRIDGE_AI_DISABLED_KEY)?.value).toBe(true);
    expect(rows.get(ROW)).toBeUndefined();

    // 3. Disabling during turnOn's /subscribe request keeps aiDisabled true and does not restore previous.
    rows.clear();
    await background.save(share, "visible");
    relay.subscribe = async () => {
      await disableInTx();
      return new Response(null, { status: 204 });
    };
    expect(await background.turnOn(next, "visible", () => true)).toBe(
      "unavailable",
    );
    expect(rows.get(CHAT_BRIDGE_AI_DISABLED_KEY)?.value).toBe(true);
    expect(rows.get(ROW)).toBeUndefined();
  });
});
