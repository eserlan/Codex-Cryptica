import { describe, expect, it, vi } from "vitest";
import { ChatBridgeBackground } from "./chat-bridge-background";

const share = { key: "k1", grant: { vaultId: "a", expiresAt: 1000 } };

function setup({
  permission = "granted" as NotificationPermission,
  status = 204,
  hasKey = true,
} = {}) {
  const rows = new Map<string, any>();
  const posts: Record<string, string>[] = [];
  const listeners = new Set<any>();
  const old = { unsubscribe: vi.fn(async () => true) };
  const pushManager = {
    subscribe: vi.fn(async (_options: object) => ({
      endpoint: "https://push/1",
    })),
    getSubscription: vi.fn(async () => old as typeof old | null),
  };
  const deps = {
    table: {
      get: async (key: string) => rows.get(key),
      put: async (row: any) => void rows.set(row.key, row),
      delete: async (key: string) => void rows.delete(key),
    } as never,
    fetch: async (url: string, init?: RequestInit) => {
      if (url.endsWith("/push-key"))
        return new Response(hasKey ? "public-key" : null, {
          status: hasKey ? 200 : 404,
        });
      posts.push(Object.fromEntries(init!.body as URLSearchParams) as never);
      return new Response(null, { status });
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
    await background.turnOff("k1");
    expect(await background.load()).toBeNull();
    expect(posts.at(-1)).toEqual({ key: "k1", address: "" });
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
      expect(rows.size).toBe(0);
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

  it("drops an expired share quietly", async () => {
    const { background, rows } = setup();
    await background.save(
      { ...share, grant: { ...share.grant, expiresAt: 500 } },
      "visible",
    );
    expect(await background.findAbandoned()).toBeNull();
    expect(rows.size).toBe(0);
  });
});
