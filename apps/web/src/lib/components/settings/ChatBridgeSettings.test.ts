/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import type { BridgeState } from "chat-bridge-engine";
import { describe, expect, it, vi } from "vitest";
import ChatBridgeSettings from "./ChatBridgeSettings.svelte";

const OFF: BridgeState = {
  status: "off",
  grant: null,
  pairingCode: null,
  codeExpiresAt: null,
  client: null,
  endReason: null,
};
const grant = { vaultId: "a", expiresAt: 0 };
function setup(
  state: Partial<BridgeState> = {},
  {
    isGuest = false,
    aiDisabled = false,
    flagOn = true,
    hasPassword = false,
  } = {},
) {
  const status = state.status ?? "off";
  const bridge = {
    state: { ...OFF, ...state },
    writesEnabled: false,
    isActive: status !== "off" && status !== "ended",
    hasPassword,
    start: vi.fn(async () => {}),
    disconnect: vi.fn(),
    forgetPassword: vi.fn(),
  };
  const writeText = vi.fn(async (_: string) => {});
  const props = {
    bridge,
    vault: { vaultName: "Dalespire", isGuest },
    policy: { aiDisabled },
    clipboard: { writeText },
    flags: { isEnabled: () => flagOn },
  };
  const view = render(ChatBridgeSettings, { props });
  return { bridge, writeText, props, ...view };
}
const submit = () =>
  screen.getByRole("button", {
    name: "Get a pairing code",
  }) as HTMLButtonElement;

describe("ChatBridgeSettings", () => {
  it("says the whole vault is shared before starting", async () => {
    const { bridge } = setup();
    expect(screen.getByText("Dalespire")).toBeTruthy();
    expect(
      screen.getByText(/hidden from players and GM-only lore/),
    ).toBeTruthy();
    const password = screen.getByLabelText(/Trial password/);
    expect(submit().disabled).toBe(true);
    await fireEvent.input(password, { target: { value: " secret " } });
    await fireEvent.click(submit());
    expect(bridge.start).toHaveBeenCalledWith("secret");
    expect((password as HTMLInputElement).value).toBe("");
  });

  it("asks for no password once it is saved, and can forget it", async () => {
    const { bridge } = setup({}, { hasPassword: true });
    expect(screen.queryByLabelText(/Trial password/)).toBeNull();
    await fireEvent.click(submit());
    expect(bridge.start).toHaveBeenCalledWith(undefined);
    await fireEvent.click(screen.getByRole("button", { name: /Forget/ }));
    expect(bridge.forgetPassword).toHaveBeenCalled();
  });

  it("says it is reconnecting and keeps an unused code in view", () => {
    setup({ status: "reconnecting", grant, pairingCode: "the-code" });
    expect(screen.getByText(/Trying again/)).toBeTruthy();
    expect(screen.getByText("the-code")).toBeTruthy();
  });

  it("shows the code to copy while waiting", async () => {
    const { writeText } = setup({
      status: "waiting-for-client",
      grant,
      pairingCode: "the-code",
      codeExpiresAt: 0,
    });
    expect(screen.getByText(/Nothing is shared yet/)).toBeTruthy();
    await fireEvent.click(
      screen.getByRole("button", { name: "Copy Pairing code" }),
    );
    expect(writeText).toHaveBeenCalledWith("the-code");
  });

  it("names the client and the vault, and disconnects", async () => {
    const { bridge } = setup({ status: "paired", grant, client: "ChatGPT" });
    expect(screen.getByText("ChatGPT")).toBeTruthy();
    expect(screen.getByText("Dalespire")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(bridge.disconnect).toHaveBeenCalled();
  });

  it("keeps direct edits off until enabled for a write-capable pairing", async () => {
    const { bridge } = setup({
      status: "paired",
      client: "ChatGPT",
      grant,
      canWrite: true,
    });
    const toggle = screen.getByRole("checkbox");
    expect(bridge.writesEnabled).toBe(false);
    await fireEvent.click(toggle);
    expect(bridge.writesEnabled).toBe(true);
  });

  it("explains why sharing ended", () => {
    setup({ status: "ended", endReason: "vault-changed" });
    expect(screen.getByText(/because you changed vault/)).toBeTruthy();
  });

  it("is hidden while its flag is off", () => {
    setup({}, { flagOn: false });
    expect(screen.queryByTestId("chat-bridge-settings")).toBeNull();
  });

  it("is hidden for guests, and turning AI off ends a live share", () => {
    setup({}, { isGuest: true });
    expect(screen.queryByTestId("chat-bridge-settings")).toBeNull();
    const { bridge } = setup(
      { status: "paired", grant, client: "ChatGPT" },
      { aiDisabled: true },
    );
    expect(screen.queryByTestId("chat-bridge-settings")).toBeNull();
    expect(bridge.disconnect).toHaveBeenCalled();
  });
});
