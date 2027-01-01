/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import type { BridgeState } from "chat-bridge-engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chatBridgeChanges } from "#lib/stores/chat-bridge-changes.svelte.js";
import ChatBridgeSettings from "./ChatBridgeSettings.svelte";
import ChatBridgeStart from "./ChatBridgeStart.svelte";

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
    background = {} as object,
    includesImages = true,
    activeConnectionId = "conn-active" as string | null,
    grantsStore = undefined as Record<string, unknown> | undefined,
  } = {},
) {
  const status = state.status ?? "off";
  const bridge = {
    state: { ...OFF, ...state },
    isActive: status !== "off" && status !== "ended",
    activeConnectionId:
      status !== "off" && status !== "ended" ? activeConnectionId : null,
    disconnect: vi.fn(),
    background: {
      isSupported: true,
      isOn: false,
      isBusy: false,
      failure: null,
      ...background,
    },
    turnOnBackground: vi.fn(async () => {}),
    includesImages,
    clientName: state.client ?? "ChatGPT",
  };
  let connectElsewhere = () => {};
  const stopListening = vi.fn();
  const writeText = vi.fn(async (_: string) => {});
  const props = {
    bridge,
    ...(grantsStore ? { grantsStore: grantsStore as never } : {}),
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
    expect(screen.getByText("Dalespire", { selector: "strong" })).toBeTruthy();
    expect(
      screen.getByText(/hidden from players and GM-only lore/),
    ).toBeTruthy();
    expect(screen.getByText(/saved at once/)).toBeTruthy();
    expect(screen.getByText(/see and download your images/)).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Open ChatGPT plugins" })
        .getAttribute("href"),
    ).toBe("https://chatgpt.com/plugins");
    expect(screen.getByText("Open Codex Cryptica to allow this")).toBeTruthy();
    expect(screen.queryByText(/password/i)).toBeNull();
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
  });

  it("shows Claude's own steps, where the relay accepts it", async () => {
    const writeText = vi.fn(async (_: string) => {});
    const { container } = render(ChatBridgeStart, {
      props: {
        vaultName: "Dalespire",
        clipboard: { writeText },
        offersClaude: true,
      },
    });
    expect(
      screen.getByRole<HTMLInputElement>("radio", { name: "ChatGPT" }).checked,
    ).toBe(true);
    await fireEvent.click(screen.getByRole("radio", { name: "Claude" }));
    expect(
      screen
        .getByRole("link", { name: "Open Claude connectors" })
        .getAttribute("href"),
    ).toBe("https://claude.ai/customize/connectors");
    const text = container.textContent?.replace(/\s+/g, " ");
    expect(text).toContain("relay to Anthropic");
    expect(text).toContain("Connect again from Claude");
    expect(text?.match(/ChatGPT|OpenAI/g)).toEqual(["ChatGPT"]);
    expect(
      screen.queryByRole("button", { name: "Copy Description" }),
    ).toBeNull();
    await fireEvent.click(
      screen.getByRole("button", { name: "Copy Server URL" }),
    );
    expect(writeText).toHaveBeenCalledWith(
      expect.stringMatching(/^https:.*\/mcp$/),
    );
  });

  it("offers no choice where the relay only accepts ChatGPT", () => {
    const clipboard = { writeText: vi.fn(async (_: string) => {}) };
    render(ChatBridgeStart, {
      props: { vaultName: "Dalespire", clipboard, offersClaude: false },
    });
    expect(screen.queryByRole("radio")).toBeNull();
    expect(
      screen.getByRole("link", { name: "Open ChatGPT plugins" }),
    ).toBeTruthy();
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

  it.each(["ChatGPT", "Claude"])(
    "names %s, and disconnects",
    async (client) => {
      const { bridge, container } = setup({ status: "paired", grant, client });
      expect(screen.getByText(client)).toBeTruthy();
      const other = client === "Claude" ? "ChatGPT" : "Claude";
      expect(container.textContent).not.toContain(other);
      expect(
        screen.getByText("Dalespire", { selector: "strong" }),
      ).toBeTruthy();
      await fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
      expect(bridge.disconnect).toHaveBeenCalled();
    },
  );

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

  it("has no switches, as Allow covered everything", () => {
    setup(paired, { background: { isOn: true } });
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(
      screen.getAllByRole("button").map((button) => button.textContent?.trim()),
    ).toEqual(["Disconnect"]);
    expect(screen.getByText(/in the background\s+or closed/)).toBeTruthy();
    expect(screen.queryByText(/Keep this tab open/)).toBeNull();
    expect(screen.queryByText(/before images were included/)).toBeNull();
  });

  it("asks for notifications while the browser has not allowed them", async () => {
    const { bridge, unmount } = setup(paired);
    expect(screen.getByText(/Keep this tab open/)).toBeTruthy();
    const name = "Allow notifications";
    await fireEvent.click(screen.getByRole("button", { name }));
    expect(bridge.turnOnBackground).toHaveBeenCalledOnce();
    unmount();
    setup(paired, { background: { isSupported: false } });
    expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.getByText(/Keep this tab open/)).toBeTruthy();
  });

  it("explains blocked notifications", () => {
    setup(paired, { background: { failure: "blocked" } });
    expect(screen.getByText(/blocks notifications/)).toBeTruthy();
  });

  it("tells an older connection without images to connect again", () => {
    setup(paired, { includesImages: false });
    expect(screen.getByText(/before images were included/)).toBeTruthy();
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

  describe("with changes that wait for the user", () => {
    afterEach(() => {
      chatBridgeChanges.problems = [];
    });
    const wait = () => {
      chatBridgeChanges.problems = [
        {
          kind: "entry",
          requestId: "c",
          payload: "",
          title: "Queen",
          problem: "ended",
          id: "queen",
          command: { name: "create_entity", requestId: "c", title: "Queen" },
        },
      ];
    };

    it.each([{ aiDisabled: true }, { flagOn: false }, {}])(
      "lists them and pending diagnostics with %o",
      (options) => {
        wait();
        setup({}, options);
        expect(screen.getAllByText("New entry: Queen")).toHaveLength(1);
        expect(screen.getByTestId("chat-bridge-pending")).toBeTruthy();
      },
    );

    it("never shows them or pending diagnostics to a guest", () => {
      wait();
      setup({}, { isGuest: true, aiDisabled: true });
      expect(screen.queryByText("New entry: Queen")).toBeNull();
      expect(screen.queryByTestId("chat-bridge-pending")).toBeNull();
    });
  });

  it("is hidden for guests, and turning AI off ends a live share", () => {
    setup({}, { isGuest: true });
    expect(screen.queryByTestId("chat-bridge-settings")).toBeNull();
    expect(screen.queryByTestId("chat-bridge-pending")).toBeNull();
    const { bridge } = setup(
      { status: "paired", grant, client: "ChatGPT" },
      { aiDisabled: true },
    );
    expect(screen.queryByTestId("chat-bridge-settings")).toBeNull();
    expect(screen.getByTestId("chat-bridge-pending")).toBeTruthy();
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

  it("only disconnects the active tab bridge when the disconnected connectionId matches", async () => {
    const now = Date.now();
    const connections = [
      {
        connectionId: "conn-active",
        sessionKey: `conn-active.${"a".repeat(64)}`,
        clientId: "client-1",
        clientName: "ChatGPT",
        oauthScopeCeiling: "read_write",
        createdAt: now - 10_000,
        expiresAt: now + 60_000,
        version: 1,
      },
      {
        connectionId: "conn-other",
        sessionKey: `conn-other.${"b".repeat(64)}`,
        clientId: "client-2",
        clientName: "Claude",
        oauthScopeCeiling: "read",
        createdAt: now - 5_000,
        expiresAt: now + 60_000,
        version: 1,
      },
    ];
    const grantsStore = {
      activeConnections: connections,
      corrupt: false,
      syncError: null,
      grantsForConnection: () => [],
      addGrant: vi.fn(async () => null),
      updateGrantScope: vi.fn(async () => null),
      revokeGrant: vi.fn(async () => null),
      disconnectConnection: vi.fn(async () => null),
      resetCorruptRegistry: vi.fn(async () => {}),
    };
    const { bridge } = setup(
      { status: "paired", grant, client: "ChatGPT" },
      { grantsStore },
    );

    const disconnectButtons = screen.getAllByRole("button", {
      name: "Disconnect",
    });
    // Button 0 is ChatBridgeLive's Disconnect; buttons 1 and 2 belong to conn-active and conn-other.
    await fireEvent.click(disconnectButtons[2]);
    expect(grantsStore.disconnectConnection).toHaveBeenCalledWith(
      "conn-other",
      "connection_disconnected",
    );
    expect(bridge.disconnect).toHaveBeenCalledWith("conn-other");

    await fireEvent.click(disconnectButtons[1]);
    expect(grantsStore.disconnectConnection).toHaveBeenCalledWith(
      "conn-active",
      "connection_disconnected",
    );
    expect(bridge.disconnect).toHaveBeenCalledWith("conn-active");
  });

  it("wires multi-vault selection and availability into ChatBridgeLive and ChatBridgeConnections", async () => {
    const now = Date.now();
    const bridge = {
      state: {
        status: "paired" as const,
        grant: { vaultId: "a", expiresAt: now + 86_400_000 },
        pairingCode: null,
        codeExpiresAt: null,
        client: "ChatGPT",
        canWrite: true,
        paused: true,
        selectedVaultId: "b",
        endReason: null,
      },
      selectedVaultId: "b",
      getVaultAvailability: vi.fn(async (vaultId: string) => ({
        vaultId,
        displayName: vaultId === "b" ? "Irondeep" : "Saltmarsh",
        availability: "ready" as const,
      })),
      isActive: true,
      disconnect: vi.fn(),
      background: {
        isSupported: true,
        isOn: false,
        isBusy: false,
        failure: null,
      },
      turnOnBackground: vi.fn(async () => {}),
      includesImages: true,
    };
    const grantsStore = {
      activeConnections: [
        {
          connectionId: "conn-1",
          sessionKey: "conn-1.secret",
          clientId: "client-1",
          clientName: "ChatGPT",
          oauthScopeCeiling: "read_write" as const,
          createdAt: now - 1000,
          expiresAt: now + 86_400_000,
          version: 1,
        },
      ],
      corrupt: false,
      syncError: null,
      grantsForConnection: () => [
        {
          grantId: "g-b",
          connectionId: "conn-1",
          vaultId: "b",
          scope: "read" as const,
          createdAt: now - 1000,
          updatedAt: now - 1000,
          expiresAt: now + 86_400_000,
          consentVersion: 1,
          imagesConsented: true,
          version: 1,
        },
      ],
      addGrant: vi.fn(),
      updateGrantScope: vi.fn(),
      revokeGrant: vi.fn(),
      disconnectConnection: vi.fn(),
      resetCorruptRegistry: vi.fn(),
    };

    render(ChatBridgeSettings, {
      props: {
        bridge,
        grantsStore,
        vault: { vaultName: "Dalespire", isGuest: false },
        policy: { aiDisabled: false, aiDisabledSyncError: null },
        clipboard: { writeText: vi.fn(async () => {}) },
        flags: { isEnabled: () => true },
        vaults: {
          availableVaults: [
            { id: "a", name: "Saltmarsh" },
            { id: "b", name: "Irondeep" },
          ] as never,
        },
        whenConnectedElsewhere: () => () => {},
      },
    });

    await vi.waitFor(() => {
      const status = screen.getAllByRole("status")[0].textContent ?? "";
      expect(status).toContain("Selected: Irondeep — ready");
      expect(status).not.toContain("Paused.");
    });
    expect(
      screen.getByTestId("chat-bridge-selected-badge-b").textContent,
    ).toContain("Selected");
    expect(
      screen.getByTestId("chat-bridge-selected-vault-conn-1").textContent,
    ).toContain("Irondeep");
  });
});
