/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { ChatConnectStep } from "#lib/stores/chat-bridge-connect.svelte.js";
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
    hasPassword = true,
    client = null as string | null,
    vaultName = "Dalespire" as string | null,
  } = {},
) {
  const connect = {
    step,
    vaultName,
    obstacle,
    allow: vi.fn(async (_password?: string) => {}),
    decline: vi.fn(async () => {}),
    close: vi.fn(),
  };
  const bridge = {
    hasPassword,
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
    expect(screen.queryByLabelText("Trial password")).toBeNull();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Connect ChatGPT" }),
    );
    await fireEvent.click(button("Allow")!);
    expect(connect.allow).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it("asks for the trial password when none is saved", async () => {
    const connect = setup(asking, { hasPassword: false });
    expect(button("Allow")!.disabled).toBe(true);
    await fireEvent.input(screen.getByLabelText("Trial password"), {
      target: { value: " secret " },
    });
    await fireEvent.click(button("Allow")!);
    expect(connect.allow).toHaveBeenCalledExactlyOnceWith("secret");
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
});
