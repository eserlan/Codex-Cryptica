import { describe, expect, it, vi } from "vitest";
import { CHAT_BRIDGE_CHANNEL } from "#lib/config/chat-bridge.js";
import { announceConnected, onConnectedElsewhere } from "./chat-bridge-tabs";

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("telling other tabs about a connection", () => {
  it("reaches another tab until it stops, and never its own", async () => {
    const announce = () => announceConnected(undefined, "another tab");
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
