/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { ChatConnectStep } from "#lib/stores/chat-bridge-connect.svelte.js";
import { CONNECT_CHALLENGE_ID } from "#lib/services/publishing/turnstile.js";
import ChatConnectModal from "./ChatConnectModal.svelte";

const asking: ChatConnectStep = {
  name: "asking",
  client: "ChatGPT",
  error: null,
};

function setup(
  step: ChatConnectStep = asking,
  {
    obstacle = null as string | null,
    client = null as string | null,
    vaultName = "Dalespire" as string | null,
    offersSample = false,
  } = {},
) {
  const connect = {
    step,
    vaultName,
    obstacle,
    offersSample,
    useSample: vi.fn(async () => {}),
    allow: vi.fn(async () => {}),
    decline: vi.fn(async () => {}),
    close: vi.fn(),
  };
  const bridge = {
    state: {
      status: client ? ("paired" as const) : ("off" as const),
      grant: null,
      pairingCode: null,
      codeExpiresAt: null,
      client,
      endReason: null,
    },
  };
  const clipboard = { writeText: vi.fn(async (_: string) => {}) };
  render(ChatConnectModal, { props: { connect, bridge, clipboard } });
  return { ...connect, clipboard };
}
const button = (name: string) =>
  screen.queryByRole("button", { name }) as HTMLButtonElement | null;

describe("ChatConnectModal", () => {
  it("names the vault, the client and what is shared", async () => {
    const connect = setup();
    expect(screen.getByText("Dalespire")).toBeTruthy();
    expect(screen.getByText("ChatGPT")).toBeTruthy();
    expect(screen.getByText(/GM-only lore/)).toBeTruthy();
    expect(screen.getByText(/change entries at once/)).toBeTruthy();
    expect(
      screen.getByText(/images in your vault, including ones hidden/),
    ).toBeTruthy();
    expect(screen.getByText(/in the background or closed/)).toBeTruthy();
    expect(
      screen.getByText(/relay's memory for up to 120 seconds/),
    ).toBeTruthy();
    // A check that needs a click must be reachable inside the dialog.
    expect(
      screen
        .getByRole("dialog")
        .contains(document.getElementById(CONNECT_CHALLENGE_ID)),
    ).toBe(true);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Connect ChatGPT" }),
    );
    await fireEvent.click(button("Allow")!);
    expect(connect.allow).toHaveBeenCalledOnce();
  });

  it("speaks of Claude and Anthropic when Claude asks", () => {
    setup({ name: "asking", client: "Claude", error: null });
    const dialog = screen.getByRole("dialog");
    expect(screen.getByRole("heading").textContent).toBe("Connect Claude");
    expect(dialog.textContent).toContain("relay to Anthropic");
    expect(dialog.textContent).toContain("your own Claude");
    expect(dialog.textContent).not.toMatch(/ChatGPT|OpenAI/);
    cleanup();
    const address = "https://claude.ai/api/mcp/auth_callback?code=c";
    setup({ name: "done", client: "Claude", vaultName: "Dalespire", address });
    expect(screen.getByRole("link", { name: "Finish in Claude" })).toBeTruthy();
    expect(screen.getByText(/turn on the connector/)).toBeTruthy();
  });

  it("says that Claude Code runs on this computer, and names Anthropic", () => {
    setup({ name: "asking", client: "Claude Code", error: null });
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("relay to Anthropic");
    expect(dialog.textContent).toContain("a program on this computer");
    expect(dialog.textContent).not.toMatch(/ChatGPT|OpenAI/);
    cleanup();
    setup({ name: "asking", client: "Claude", error: null });
    expect(screen.queryByText(/a program on this computer/)).toBeNull();
    cleanup();
    const address = "http://localhost:3118/callback?code=c";
    const client = "Claude Code";
    setup({ name: "done", client, vaultName: "Dalespire", address });
    expect(screen.getByText(/To try it, send this/)).toBeTruthy();
    expect(screen.queryByText(/pick the plugin/)).toBeNull();
  });

  it("cancels, and warns before it replaces a connection", async () => {
    const connect = setup(asking, { client: "Older chat" });
    expect(screen.getByText(/replaces the current connection/)).toBeTruthy();
    await fireEvent.click(button("Cancel")!);
    expect(connect.decline).toHaveBeenCalledTimes(1);
    expect(connect.allow).not.toHaveBeenCalled();
  });

  it.each([
    ["an obstacle", asking, { obstacle: "AI is off" }, "AI is off"],
    [
      "a failure",
      { name: "failed", message: "It has expired" } as const,
      {},
      "It has expired",
    ],
  ])("explains %s without offering Allow", async (_, step, options, text) => {
    const connect = setup(step, options);
    expect(screen.getByRole("alert").textContent).toBe(text);
    expect(button("Allow")).toBeNull();
    await fireEvent.click(button("Close")!);
    expect(connect.close).toHaveBeenCalledTimes(1);
  });

  it("waits for a vault before it offers Allow", () => {
    setup(asking, { vaultName: null });
    expect(screen.getByText("Opening your vault…")).toBeTruthy();
    expect(button("Allow")).toBeNull();
  });

  it("offers a sample world only for an empty vault", async () => {
    const connect = setup(asking, { offersSample: true });
    expect(screen.getByText(/This vault is empty/)).toBeTruthy();
    await fireEvent.click(button("Use a sample world")!);
    expect(connect.useSample).toHaveBeenCalledOnce();
    expect(connect.allow).not.toHaveBeenCalled();
    cleanup();
    setup();
    expect(button("Use a sample world")).toBeNull();
  });

  it("cannot be closed or allowed while the sample is made", async () => {
    const connect = setup({ name: "preparing", client: "ChatGPT" });
    expect(screen.getByText("Making a sample world…")).toBeTruthy();
    expect(button("Allow")).toBeNull();
    expect(button("Close")!.disabled).toBe(true);
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(connect.close).not.toHaveBeenCalled();
  });

  it("cannot be closed or clicked again while it connects", async () => {
    const connect = setup({ name: "working", client: "ChatGPT" });
    expect(button("Connecting…")!.disabled).toBe(true);
    expect(button("Cancel")!.disabled).toBe(true);
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(connect.close).not.toHaveBeenCalled();
  });

  it("offers a way on when the sign-in page is gone", () => {
    const address = "https://chatgpt.com/callback?code=c";
    setup({ name: "done", client: "ChatGPT", vaultName: "Dalespire", address });
    const link = screen.getByRole("link", { name: "Finish in ChatGPT" });
    expect(link.getAttribute("href")).toBe(address);
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(button("Allow")).toBeNull();
  });

  it("gives a first prompt to copy, or says that it could not", async () => {
    const { clipboard } = setup({
      name: "done",
      client: "ChatGPT",
      vaultName: "Dalespire",
      address: "https://chatgpt.com/callback",
    });
    await fireEvent.click(button("Copy prompt")!);
    const [prompt] = clipboard.writeText.mock.calls[0];
    expect(screen.getByText(prompt)).toBeTruthy();
    expect(await screen.findByText("Prompt copied.")).toBeTruthy();
    clipboard.writeText.mockRejectedValueOnce(new Error("denied"));
    await fireEvent.click(button("Copy prompt")!);
    expect(await screen.findByText(/Could not copy/)).toBeTruthy();
  });

  it("shows read-only vs read/write choice only when multiVaultEnabled is true", async () => {
    setup();
    expect(screen.queryByRole("radio", { name: "Read only" })).toBeNull();
    cleanup();

    const setScope = vi.fn();
    const connect = {
      step: asking,
      vaultName: "Dalespire",
      obstacle: null,
      offersSample: false,
      multiVaultEnabled: true,
      selectedScope: "read" as const,
      setScope,
      useSample: vi.fn(async () => {}),
      allow: vi.fn(async () => {}),
      decline: vi.fn(async () => {}),
      close: vi.fn(),
    };
    render(ChatConnectModal, {
      props: {
        connect,
        bridge: {
          state: {
            status: "off" as const,
            grant: null,
            pairingCode: null,
            codeExpiresAt: null,
            client: null,
            endReason: null,
          },
        },
        clipboard: { writeText: vi.fn(async () => {}) },
      },
    });
    const readOnly = screen.getByRole("radio", {
      name: "Read only",
    }) as HTMLInputElement;
    const readWrite = screen.getByRole("radio", {
      name: "Read & write",
    }) as HTMLInputElement;
    expect(readOnly.checked).toBe(true);
    expect(screen.queryByText(/create and change entries at once/)).toBeNull();
    await fireEvent.click(readWrite);
    expect(setScope).toHaveBeenCalledWith("read_write");
  });
});
