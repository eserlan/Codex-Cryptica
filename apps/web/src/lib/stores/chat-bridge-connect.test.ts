import type { BridgeState } from "chat-bridge-engine";
import { describe, expect, it, vi } from "vitest";
import { vault } from "./vault.svelte";
import {
  ChatBridgeConnect,
  type ChatBridgeConnectDependencies,
} from "./chat-bridge-connect.svelte";

const address = "https://chatgpt.com/callback?code=c";
const off: BridgeState = {
  status: "off",
  grant: null,
  pairingCode: null,
  codeExpiresAt: null,
  client: null,
  endReason: null,
};
const sharing: BridgeState = {
  ...off,
  status: "connecting",
  grant: { vaultId: "a", expiresAt: 1 },
  pairingCode: "code",
  codeExpiresAt: 1,
};
type Requests = ChatBridgeConnectDependencies["requests"];

function setup({
  afterStart = sharing,
  obstacle = null as string | null,
  requests: answers = {} as Partial<Requests>,
} = {}) {
  const bridge = {
    state: off,
    get isActive() {
      return this.state.status !== "off" && this.state.status !== "ended";
    },
    acceptAll: vi.fn(),
    start: vi.fn(async () => {
      bridge.state = afterStart;
    }),
    disconnect: vi.fn(() => {
      bridge.state = { ...off, status: "ended", endReason: "disconnected" };
    }),
  };
  const requests = {
    show: vi.fn<Requests["show"]>(async () => ({
      ok: true,
      value: { client: "ChatGPT", expiresAt: 9 },
    })),
    approve: vi.fn<Requests["approve"]>(async () => ({
      ok: true,
      value: address,
    })),
    decline: vi.fn<Requests["decline"]>(async () => ({
      ok: true,
      value: address + "&error=access_denied",
    })),
    ...answers,
  };
  const sendToSignInPage = vi.fn();
  const setOpen = vi.fn();
  const enterApp = vi.fn();
  const announce = vi.fn();
  const open = {
    id: "a" as string | null,
    name: "Dalespire",
    isEmpty: false,
  };
  const createSample = vi.fn(async () => {
    Object.assign(open, { id: "s", name: "Sample World", isEmpty: false });
  });
  const connect = new ChatBridgeConnect({
    requests,
    bridge,
    obstacle: () => obstacle,
    vault: () => open,
    createSample,
    sendToSignInPage,
    setOpen,
    enterApp,
    announce,
  });
  return {
    connect,
    bridge,
    requests,
    sendToSignInPage,
    setOpen,
    enterApp,
    announce,
    vault: open,
    createSample,
  };
}

describe("ChatBridgeConnect", () => {
  it("asks first, and shares nothing until the user allows it", async () => {
    const { connect, bridge, requests, setOpen, enterApp, sendToSignInPage } =
      setup();
    await connect.open("t");
    // The welcome page loads no vault, so there would be nothing to share.
    expect(enterApp).toHaveBeenCalledTimes(1);
    expect(setOpen).toHaveBeenCalledWith(true);
    expect(connect.step).toEqual({
      name: "asking",
      client: "ChatGPT",
      error: null,
    });
    expect(bridge.start).not.toHaveBeenCalled();
    expect(bridge.acceptAll).not.toHaveBeenCalled();
    expect(requests.approve).not.toHaveBeenCalled();
    expect(sendToSignInPage).not.toHaveBeenCalled();
  });

  it("shares the vault and lets the sign-in page continue", async () => {
    const { connect, bridge, requests, sendToSignInPage, announce } = setup();
    await connect.open("t");
    expect(announce).not.toHaveBeenCalled();
    await connect.allow();
    expect(announce).toHaveBeenCalledOnce();
    expect(bridge.start).toHaveBeenCalledOnce();
    expect(bridge.acceptAll).toHaveBeenCalledOnce();
    expect(requests.approve).toHaveBeenCalledExactlyOnceWith("t", "code");
    expect(sendToSignInPage).toHaveBeenCalledExactlyOnceWith(address);
    expect(connect.step).toEqual({
      name: "done",
      client: "ChatGPT",
      vaultName: "Dalespire",
      address,
    });
    expect(bridge.disconnect).not.toHaveBeenCalled();
  });

  it("allows once when clicked twice", async () => {
    const { connect, bridge, requests } = setup();
    await connect.open("t");
    await Promise.all([connect.allow(), connect.allow()]);
    expect(bridge.start).toHaveBeenCalledTimes(1);
    expect(requests.approve).toHaveBeenCalledTimes(1);
  });

  it("keeps the request when the vault could not be shared", async () => {
    const refused = { ...off, status: "ended", endReason: "refused" } as const;
    const { connect, bridge, requests } = setup({ afterStart: refused });
    await connect.open("t");
    await connect.allow();
    expect(requests.approve).not.toHaveBeenCalled();
    expect(connect.step).toMatchObject({
      name: "asking",
      error: expect.stringContaining("could not confirm"),
    });
    bridge.start.mockImplementation(async () => {
      bridge.state = sharing;
    });
    await connect.allow();
    expect(connect.step.name).toBe("done");
  });

  it("does not approve when another vault got shared", async () => {
    const { connect, requests } = setup({
      afterStart: { ...sharing, grant: { vaultId: "b", expiresAt: 1 } },
    });
    await connect.open("t");
    await connect.allow();
    expect(requests.approve).not.toHaveBeenCalled();
    expect(connect.step.name).toBe("asking");
  });

  it.each(["expired", "refused", "unreachable"] as const)(
    "stops sharing when the approval is %s",
    async (reason) => {
      const { connect, bridge, sendToSignInPage } = setup({
        requests: { approve: async () => ({ ok: false, reason }) },
      });
      await connect.open("t");
      await connect.allow();
      expect(bridge.disconnect).toHaveBeenCalledTimes(1);
      expect(sendToSignInPage).not.toHaveBeenCalled();
      expect(bridge.acceptAll).not.toHaveBeenCalled();
      expect(connect.step.name).toBe("failed");
    },
  );

  it("does not say it is connected when the share ended meanwhile", async () => {
    const { connect, bridge, sendToSignInPage } = setup({
      requests: {
        approve: async () => {
          bridge.state = {
            ...off,
            status: "ended",
            endReason: "vault-changed",
          };
          return { ok: true, value: address };
        },
      },
    });
    await connect.open("t");
    await connect.allow();
    expect(connect.step).toEqual({
      name: "failed",
      message: "ChatGPT was disconnected because you changed vault.",
    });
    expect(sendToSignInPage).not.toHaveBeenCalled();
  });

  it("shares nothing while something stands in the way", async () => {
    const { connect, bridge } = setup({ obstacle: "AI is off" });
    await connect.open("t");
    await connect.allow();
    expect(connect.obstacle).toBe("AI is off");
    expect(bridge.start).not.toHaveBeenCalled();
  });

  it("waits until the real vault can be read", () => {
    const wasReady = vault.isInitialized;
    const id = vi.spyOn(vault, "activeVaultId", "get").mockReturnValue("a");
    const name = vi.spyOn(vault, "vaultName", "get").mockReturnValue("Dale");
    try {
      const connect = new ChatBridgeConnect();
      vault.isInitialized = false;
      expect(connect.vaultName).toBeNull();
      vault.isInitialized = true;
      expect(connect.vaultName).toBe("Dale");
    } finally {
      vault.isInitialized = wasReady;
      id.mockRestore();
      name.mockRestore();
    }
  });

  it("shares nothing without an open vault", async () => {
    const { connect, bridge, vault: open } = setup();
    open.id = null;
    await connect.open("t");
    await connect.allow();
    expect(bridge.start).not.toHaveBeenCalled();
  });

  it("offers a sample world for an empty vault, and still asks before sharing", async () => {
    const { connect, bridge, createSample, vault: open } = setup();
    await connect.open("t");
    expect(connect.offersSample).toBe(false);
    await connect.useSample();
    expect(createSample).not.toHaveBeenCalled();

    open.isEmpty = true;
    expect(connect.offersSample).toBe(true);
    const making = connect.useSample();
    expect(connect.step.name).toBe("preparing");
    // Nothing may interrupt it halfway.
    connect.close();
    await Promise.all([
      connect.decline(),
      connect.allow(),
      connect.useSample(),
    ]);
    await making;
    expect(createSample).toHaveBeenCalledOnce();
    expect(connect.step).toMatchObject({ name: "asking", error: null });
    expect(connect.vaultName).toBe("Sample World");
    expect(connect.offersSample).toBe(false);
    expect(bridge.start).not.toHaveBeenCalled();
  });

  it("keeps the request when the sample could not be made", async () => {
    const { connect, createSample, vault: open, requests } = setup();
    open.isEmpty = true;
    createSample.mockRejectedValueOnce(new Error("offline"));
    await connect.open("t");
    await connect.useSample();
    expect(connect.step).toMatchObject({
      name: "asking",
      error: expect.stringContaining("could not be made"),
    });
    expect(connect.offersSample).toBe(true);
    expect(requests.decline).not.toHaveBeenCalled();
  });

  it("tells the client when the user cancels", async () => {
    const { connect, bridge, requests, setOpen, sendToSignInPage } = setup();
    await connect.open("t");
    await connect.decline();
    expect(requests.decline).toHaveBeenCalledExactlyOnceWith("t");
    expect(sendToSignInPage).toHaveBeenCalledExactlyOnceWith(
      address + "&error=access_denied",
    );
    expect(setOpen).toHaveBeenLastCalledWith(false);
    expect(bridge.start).not.toHaveBeenCalled();
  });

  it("closing leaves the request open", async () => {
    const { connect, requests, setOpen } = setup();
    await connect.open("t");
    connect.close();
    expect(setOpen).toHaveBeenLastCalledWith(false);
    expect(requests.decline).not.toHaveBeenCalled();
    await connect.allow();
    expect(requests.approve).not.toHaveBeenCalled();
  });

  it("explains an expired request, and ignores an answer that is late", async () => {
    const { connect } = setup({
      requests: { show: async () => ({ ok: false, reason: "expired" }) },
    });
    await connect.open("t");
    expect(connect.step).toMatchObject({
      name: "failed",
      message: expect.stringContaining("expired"),
    });
    const late = setup();
    const opening = late.connect.open("t");
    late.connect.close();
    await opening;
    expect(late.connect.step.name).toBe("loading");
  });

  it("sends initialGrant with chosen scope to /approve when multiVaultEnabled is true", async () => {
    const bridge = {
      state: off,
      get isActive() {
        return this.state.status !== "off" && this.state.status !== "ended";
      },
      acceptAll: vi.fn(),
      start: vi.fn(async () => {
        bridge.state = {
          ...sharing,
          grant: { vaultId: "a", expiresAt: 12345 },
        };
      }),
      disconnect: vi.fn(),
    };
    const approve = vi.fn<Requests["approve"]>(async () => ({
      ok: true,
      value: address,
    }));
    const connect = new ChatBridgeConnect({
      requests: {
        show: async () => ({
          ok: true,
          value: { client: "ChatGPT", expiresAt: 9 },
        }),
        approve,
        decline: async () => ({ ok: true, value: address }),
      },
      bridge,
      isMultiVaultEnabled: () => true,
      obstacle: () => null,
      vault: () => ({ id: "a", name: "Dalespire", isEmpty: false }),
      sendToSignInPage: vi.fn(),
      setOpen: vi.fn(),
      enterApp: vi.fn(),
      announce: vi.fn(),
    });

    await connect.open("t");
    connect.setScope("read");
    await connect.allow();

    expect(approve).toHaveBeenCalledOnce();
    const [ticket, code, initialGrant] = approve.mock.calls[0];
    expect(ticket).toBe("t");
    expect(code).toBe("code");
    expect(initialGrant).toMatchObject({
      vaultId: "a",
      scope: "read",
      expiresAt: 12345,
    });
    expect(bridge.acceptAll).toHaveBeenCalledWith(
      expect.objectContaining({
        clientName: "ChatGPT",
        scope: "read",
        consentVersion: 1,
      }),
    );
  });
});
