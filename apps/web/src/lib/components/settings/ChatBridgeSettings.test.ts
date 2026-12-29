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
    aiDisabledSyncError = null as string | null,
    flagOn = true,
    hasPassword = false,
    background = {} as object,
  } = {},
) {
  const status = state.status ?? "off";
  const bridge = {
    state: { ...OFF, ...state },
    isActive: status !== "off" && status !== "ended",
    hasPassword,
    disconnect: vi.fn(),
    forgetPassword: vi.fn(),
    background: {
      isSupported: true,
      isOn: false,
      isBusy: false,
      failure: null,
      ...background,
    },
    setBackground: vi.fn(async () => {}),
    directImageTransfer: false,
    setDirectImageTransfer: vi.fn(),
    outboundImageExport: false,
    setOutboundImageExport: vi.fn(),
  };
  let connectElsewhere = () => {};
  const stopListening = vi.fn();
  const writeText = vi.fn(async (_: string) => {});
  const props = {
    bridge,
    vault: { vaultName: "Dalespire", isGuest },
    policy: { aiDisabled, aiDisabledSyncError },
    clipboard: { writeText },
    flags: { isEnabled: () => flagOn },
    vaults: { availableVaults: [{ id: "a", name: "Saltmarsh" }] as never },
    whenConnectedElsewhere: (listener: () => void) => {
      connectElsewhere = listener;
      return stopListening;
    },
  };
  const view = render(ChatBridgeSettings, { props });
  return {
    bridge,
    writeText,
    props,
    stopListening,
    connectElsewhere: () => connectElsewhere(),
    ...view,
  };
}
describe("ChatBridgeSettings", () => {
  it("says the whole vault is shared, and how to start from ChatGPT", async () => {
    const { writeText } = setup();
    expect(screen.getByText("Dalespire")).toBeTruthy();
    expect(
      screen.getByText(/hidden from players and GM-only lore/),
    ).toBeTruthy();
    expect(screen.getByText(/saved at once/)).toBeTruthy();
    expect(screen.getByText(/outbound image previews or exports/)).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Open ChatGPT plugins" })
        .getAttribute("href"),
    ).toBe("https://chatgpt.com/plugins");
    expect(screen.getByText("Open Codex Cryptica to allow this")).toBeTruthy();
    expect(screen.getByText(/trial password ready/)).toBeTruthy();
    for (const [name, value] of [
      ["Name", "Codex Cryptica"],
      ["Description", "Read and edit my Codex Cryptica vault."],
      ["Server URL", expect.stringMatching(/^https:.*\/mcp$/)],
    ]) {
      await fireEvent.click(
        screen.getByRole("button", { name: "Copy " + name }),
      );
      expect(writeText).toHaveBeenLastCalledWith(value);
    }
    expect(await screen.findByText("Server URL copied.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Forget/ })).toBeNull();
  });

  it("says so when the address cannot be copied", async () => {
    const { writeText } = setup();
    writeText.mockRejectedValueOnce(new Error("denied"));
    await fireEvent.click(
      screen.getByRole("button", { name: "Copy Server URL" }),
    );
    expect(await screen.findByText(/Could not copy/)).toBeTruthy();
  });

  it("ends the setup once another tab has connected", async () => {
    const { connectElsewhere, stopListening, unmount } = setup();
    connectElsewhere();
    expect(await screen.findByText(/another Codex Cryptica/)).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "Open ChatGPT plugins" }),
    ).toBeNull();
    unmount();
    expect(stopListening).toHaveBeenCalledOnce();
  });

  it("keeps showing its own connection when it hears of one", async () => {
    const { connectElsewhere } = setup({
      status: "paired",
      grant,
      client: "ChatGPT",
    });
    connectElsewhere();
    await Promise.resolve();
    expect(screen.queryByText(/another Codex Cryptica/)).toBeNull();
    expect(screen.getByRole("button", { name: "Disconnect" })).toBeTruthy();
  });

  it("can forget the saved password", async () => {
    const { bridge } = setup({}, { hasPassword: true });
    expect(screen.queryByText(/trial password ready/)).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: /Forget/ }));
    expect(bridge.forgetPassword).toHaveBeenCalled();
  });

  it.each(["waiting-for-client", "reconnecting"] as const)(
    "never shows a pairing code while %s",
    (status) => {
      const { container } = setup({ status, grant, pairingCode: "the-code" });
      expect(container.textContent).toMatch(
        /Nothing is shared yet|Trying again/,
      );
      expect(container.textContent).not.toMatch(/\bcode\b|the-code/i);
    },
  );

  it("names the client and the vault, and disconnects", async () => {
    const { bridge } = setup({ status: "paired", grant, client: "ChatGPT" });
    expect(screen.getByText("ChatGPT")).toBeTruthy();
    expect(screen.getByText("Dalespire")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(bridge.disconnect).toHaveBeenCalled();
  });

  it("shows immediate editing for a write-capable pairing", () => {
    setup({
      status: "paired",
      client: "ChatGPT",
      grant,
      canWrite: true,
    });
    expect(screen.getByText(/saved immediately/)).toBeTruthy();
    // A date, because a share lasts for weeks.
    const status = screen
      .getAllByRole("status")[0]
      .textContent?.replace(/\s+/g, " ");
    expect(status).toMatch(/until\s+[^:.]*(January|December)[^:.]*\./);
    expect(status).toContain("Each use moves that date forward");
  });

  const paired = { status: "paired", grant, client: "ChatGPT" } as const;

  it("offers background answers, and shows them on only once they are", async () => {
    const { bridge } = setup(paired);
    const box = screen.getByRole("checkbox", {
      name: /Answer while this page is in the background/,
    }) as HTMLInputElement;
    expect(screen.getByText(/Keep this tab open/)).toBeTruthy();
    await fireEvent.click(box);
    expect(bridge.setBackground).toHaveBeenCalledWith(true);
    expect(box.checked).toBe(false);
  });

  it("says that only one connection can answer in the background", () => {
    setup(paired);
    expect(
      screen.getByText(/Only one connection in this browser can do this/),
    ).toBeTruthy();
  });

  it("can turn background answers off again", async () => {
    const { bridge } = setup(paired, { background: { isOn: true } });
    expect(screen.queryByText(/Keep this tab open/)).toBeNull();
    await fireEvent.click(
      screen.getByRole("checkbox", {
        name: /Answer while this page is in the background/,
      }),
    );
    expect(bridge.setBackground).toHaveBeenCalledWith(false);
  });

  it("keeps direct ChatGPT image transfers off by default with Cloudflare relay disclosure", async () => {
    const { bridge } = setup(paired);
    const box = screen.getByRole("checkbox", {
      name: /Allow direct image transfers from ChatGPT/,
    }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.getByText(/Cloudflare relay.*120 seconds/)).toBeTruthy();
    await fireEvent.click(box);
    expect(bridge.setDirectImageTransfer).toHaveBeenCalledWith(true);
  });

  it("keeps outbound image previews and exports off by default with Cloudflare relay disclosure", async () => {
    const { bridge } = setup(paired);
    const box = screen.getByRole("checkbox", {
      name: /Allow outbound image previews and exports/,
    }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(
      screen.getByText(
        /Cloudflare in-memory relay buffers.*120 seconds.*Local-only browsing stays on your device/,
      ),
    ).toBeTruthy();
    await fireEvent.click(box);
    expect(bridge.setOutboundImageExport).toHaveBeenCalledWith(true);
    expect(bridge.setDirectImageTransfer).not.toHaveBeenCalled();
  });

  it("explains blocked notifications, and hides what a browser lacks", () => {
    const { unmount } = setup(paired, { background: { failure: "blocked" } });
    expect(screen.getByText(/blocks notifications/)).toBeTruthy();
    unmount();
    setup(paired, { background: { isSupported: false } });
    expect(
      screen.queryByRole("checkbox", {
        name: /Answer while this page is in the background/,
      }),
    ).toBeNull();
  });

  it("shows a pause with the connected vault's name, and Disconnect", async () => {
    const { bridge } = setup({
      status: "paired",
      grant,
      client: "ChatGPT",
      canWrite: true,
      paused: true,
    });
    const status = screen.getAllByRole("status")[0].textContent;
    expect(status).toMatch(/Paused/);
    expect(status).toMatch(/Saltmarsh/);
    expect(status).not.toMatch(/Dalespire|can read/);
    await fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(bridge.disconnect).toHaveBeenCalledOnce();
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

  it("shows an alert when AI Disabled could not be persisted to background storage", () => {
    setup(
      {},
      {
        aiDisabled: true,
        aiDisabledSyncError:
          "Could not save AI Disabled to background storage.",
      },
    );
    expect(screen.queryByTestId("chat-bridge-settings")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not save AI Disabled to background storage.",
    );
  });
});
