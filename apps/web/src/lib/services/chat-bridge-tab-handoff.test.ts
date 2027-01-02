import { describe, expect, it, vi } from "vitest";
import {
  holdTabShare,
  isActiveHolderReply,
  isShareHeldElsewhere,
  isTabHolderQuery,
  probeTabShareHolder,
  toTabHolderReply,
  type TabHandoffChannel,
} from "./chat-bridge-tab-handoff";

function createChannelBus() {
  const peers = new Set<TabHandoffChannel>();
  const posted: unknown[] = [];
  const openChannel = (): TabHandoffChannel => {
    const channel: TabHandoffChannel = {
      onmessage: null,
      postMessage(data: unknown) {
        posted.push(data);
        for (const other of peers) {
          if (other !== channel) {
            other.onmessage?.({ data } as MessageEvent);
          }
        }
      },
      close() {
        peers.delete(channel);
      },
    };
    peers.add(channel);
    return channel;
  };
  return { openChannel, peers, posted };
}

describe("chat-bridge-tab-handoff", () => {
  it("recognizes legacy and structured queries and sanitizes replies without secrets", () => {
    expect(isTabHolderQuery("who")).toBe(true);
    expect(isTabHolderQuery({ type: "who" })).toBe(true);
    expect(isTabHolderQuery("other")).toBe(false);
    expect(isTabHolderQuery(null)).toBe(false);

    const reply = toTabHolderReply({
      activeOnVault: true,
      paused: false,
      connected: true,
      vaultId: "secret-vault-id",
      sessionKey: "secret-key",
    } as never);
    expect(reply).toEqual({
      type: "holder",
      activeOnVault: true,
      paused: false,
      connected: true,
    });
    expect(Object.keys(reply)).toEqual([
      "type",
      "activeOnVault",
      "paused",
      "connected",
    ]);
  });

  it("blocks reclaim when an active, unpaused, connected tab holds the vault", async () => {
    const { openChannel, posted, peers } = createChannelBus();
    const stop = holdTabShare(openChannel, () => ({
      activeOnVault: true,
      paused: false,
      connected: true,
    }));

    expect(await probeTabShareHolder(openChannel, 20)).toBe("held");
    expect(await isShareHeldElsewhere(openChannel, 20)).toBe(true);
    expect(posted).toEqual([
      "who",
      { type: "holder", activeOnVault: true, paused: false, connected: true },
      "who",
      { type: "holder", activeOnVault: true, paused: false, connected: true },
    ]);
    stop();
    expect(peers.size).toBe(0);
  });

  it("yields when the holding tab is paused on another vault or disconnected", async () => {
    for (const state of [
      { activeOnVault: false, paused: true, connected: true },
      { activeOnVault: true, paused: true, connected: true },
      { activeOnVault: true, paused: false, connected: false },
      { activeOnVault: false, paused: false, connected: false },
    ]) {
      const { openChannel } = createChannelBus();
      const stop = holdTabShare(openChannel, () => state);
      expect(await probeTabShareHolder(openChannel, 15)).toBe("free");
      expect(await isShareHeldElsewhere(openChannel, 15)).toBe(false);
      stop();
    }
  });

  it("keeps backward compatibility with legacy 'me' responses", async () => {
    const { openChannel } = createChannelBus();
    const legacy = openChannel();
    legacy.onmessage = ({ data }) => {
      if (data === "who") legacy.postMessage("me");
    };

    expect(isActiveHolderReply("me")).toBe(true);
    expect(await probeTabShareHolder(openChannel, 20)).toBe("held");
    expect(await isShareHeldElsewhere(openChannel, 20)).toBe(true);
    legacy.close();
  });

  it("does not let an early yielding reply shadow a live active holder", async () => {
    const { openChannel } = createChannelBus();
    const yielding = openChannel();
    yielding.onmessage = ({ data }) => {
      if (data === "who") {
        yielding.postMessage({
          type: "holder",
          activeOnVault: false,
          paused: true,
          connected: true,
        });
      }
    };
    const active = openChannel();
    active.onmessage = ({ data }) => {
      if (data === "who") {
        setTimeout(() => {
          active.postMessage({
            type: "holder",
            activeOnVault: true,
            paused: false,
            connected: true,
          });
        }, 5);
      }
    };

    expect(await probeTabShareHolder(openChannel, 40)).toBe("held");
    expect(await isShareHeldElsewhere(openChannel, 40)).toBe(true);
    yielding.close();
    active.close();
  });

  it("reports unknown and fails closed when BroadcastChannel is unavailable or throws", async () => {
    const stopNull = holdTabShare(
      () => null,
      () => ({ activeOnVault: true, paused: false, connected: true }),
    );
    stopNull();
    expect(await probeTabShareHolder(() => null, 10)).toBe("unknown");
    expect(await isShareHeldElsewhere(() => null, 10)).toBe(true);

    const warn = vi.fn();
    const stopThrow = holdTabShare(
      () => {
        warn();
        throw new Error("blocked");
      },
      () => ({ activeOnVault: true, paused: false, connected: true }),
    );
    stopThrow();
    expect(warn).toHaveBeenCalledOnce();
    expect(
      await probeTabShareHolder(() => {
        throw new Error("blocked");
      }, 10),
    ).toBe("unknown");
    expect(
      await isShareHeldElsewhere(() => {
        throw new Error("blocked");
      }, 10),
    ).toBe(true);

    const close = vi.fn();
    const brokenChannel = (): TabHandoffChannel => ({
      onmessage: null,
      postMessage() {
        throw new Error("InvalidStateError");
      },
      close,
    });
    expect(await probeTabShareHolder(brokenChannel, 10)).toBe("unknown");
    expect(await isShareHeldElsewhere(brokenChannel, 10)).toBe(true);
    expect(close).toHaveBeenCalledTimes(2);
  });
});
