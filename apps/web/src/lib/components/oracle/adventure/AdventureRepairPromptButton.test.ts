/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/svelte";
import AdventureRepairPromptButton from "./AdventureRepairPromptButton.svelte";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("AdventureRepairPromptButton", () => {
  it("copies the provided repair prompt, updates icon/live status, and clears after timeout", async () => {
    vi.useFakeTimers();
    const copyToClipboard = vi.fn(async () => true);

    render(AdventureRepairPromptButton, {
      props: {
        repairPrompt: "Repair prompt body",
        copyToClipboard,
      },
    });

    const button = screen.getByRole("button", { name: "Copy repair prompt" });
    await fireEvent.click(button);
    expect(copyToClipboard).toHaveBeenCalledWith("Repair prompt body");

    const status = screen.getByTestId("adventure-repair-prompt-status");
    await waitFor(() => {
      expect(status.textContent?.trim()).toBe(
        "Repair prompt copied to clipboard.",
      );
    });
    expect(button.innerHTML).toContain("icon-[lucide--check]");

    vi.advanceTimersByTime(2200);
    await waitFor(() => {
      expect(status.textContent?.trim()).toBe("");
    });
    expect(button.innerHTML).toContain("icon-[lucide--copy]");
  });

  it("ignores stale resolutions and clears timers on unmount", async () => {
    let resolveFirst!: (ok: boolean) => void;
    let resolveSecond!: (ok: boolean) => void;
    const copyToClipboard = vi
      .fn<() => Promise<boolean>>()
      .mockImplementationOnce(
        () => new Promise((resolve) => (resolveFirst = resolve)),
      )
      .mockImplementationOnce(
        () => new Promise((resolve) => (resolveSecond = resolve)),
      );

    const { unmount } = render(AdventureRepairPromptButton, {
      props: {
        repairPrompt: "Repair prompt body",
        copyToClipboard,
      },
    });

    const button = screen.getByRole("button", { name: "Copy repair prompt" });
    await fireEvent.click(button);
    await fireEvent.click(button);

    resolveSecond(true);
    const status = screen.getByTestId("adventure-repair-prompt-status");
    await waitFor(() => {
      expect(status.textContent?.trim()).toBe(
        "Repair prompt copied to clipboard.",
      );
    });

    resolveFirst(false);
    await Promise.resolve();
    expect(status.textContent?.trim()).toBe(
      "Repair prompt copied to clipboard.",
    );

    vi.useFakeTimers();
    let resolvePending!: (ok: boolean) => void;
    copyToClipboard.mockImplementationOnce(
      () => new Promise((resolve) => (resolvePending = resolve)),
    );
    await fireEvent.click(button);
    unmount();
    resolvePending(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
  });
});
