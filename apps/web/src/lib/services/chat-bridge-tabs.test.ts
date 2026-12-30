import { describe, expect, it, vi } from "vitest";
import { CHAT_BRIDGE_CHANNEL } from "#lib/config/chat-bridge.js";
import {
  announceConnected,
  createConnectionNews,
  onConnectedElsewhere,
} from "./chat-bridge-tabs";

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("telling other tabs about a connection", () => {
  it("reaches another tab until it stops, and never its own", async () => {
    const announce = () => createConnectionNews("other").announceConnected();
    const listener = vi.fn();
    const stop = onConnectedElsewhere(listener);
    announceConnected();
    await settle();
    expect(listener).not.toHaveBeenCalled();
    announce();
    await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce());
    stop();
    announce();
    await settle();
    expect(listener).toHaveBeenCalledOnce();
  });

  it.each([
    ["the older", 1, 2],
    ["one of two that connect at the same moment", 1, 1],
  ])("lets only %s tab give way", async (_, atA, atB) => {
    const a = createConnectionNews("a", () => atA);
    const b = createConnectionNews("b", () => atB);
    const giveWay = { a: vi.fn(), b: vi.fn() };
    const stops = [
      a.onConnectedElsewhere(giveWay.a),
      b.onConnectedElsewhere(giveWay.b),
    ];
    // Both are connected before either hears of the other.
    a.announceConnected();
    b.announceConnected();
    await vi.waitFor(() => expect(giveWay.a).toHaveBeenCalledOnce());
    await settle();
    expect(giveWay.b).not.toHaveBeenCalled();
    stops.forEach((stop) => stop());
  });

  it("ignores the other messages on the channel", async () => {
    const listener = vi.fn();
    const stop = onConnectedElsewhere(listener);
    const channel = new BroadcastChannel(CHAT_BRIDGE_CHANNEL);
    channel.postMessage("new-changes");
    await settle();
    expect(listener).not.toHaveBeenCalled();
    channel.close();
    stop();
  });

  it("does nothing in a browser without channels", () => {
    expect(() => announceConnected(() => null)).not.toThrow();
    expect(() => onConnectedElsewhere(vi.fn(), () => null)()).not.toThrow();
  });
});
