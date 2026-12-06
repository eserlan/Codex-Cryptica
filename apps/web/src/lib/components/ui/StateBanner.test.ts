/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import StateBanner from "./StateBanner.svelte";

describe("StateBanner", () => {
  it("renders error variant with alert role, primary/secondary actions, and dismiss", async () => {
    const onAction = vi.fn();
    const onSecondaryAction = vi.fn();
    const onDismiss = vi.fn();

    render(StateBanner, {
      variant: "error",
      message: "Could not save changes.",
      actionLabel: "Retry",
      actionTestId: "retry-btn",
      onAction,
      secondaryActionLabel: "Cancel",
      onSecondaryAction,
      onDismiss,
    });

    const banner = screen.getByRole("alert");
    expect(banner.textContent).toContain("Could not save changes.");
    expect(
      banner.querySelector(".icon-\\[lucide--alert-circle\\]"),
    ).toBeTruthy();

    await fireEvent.click(screen.getByTestId("retry-btn"));
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(onAction).toHaveBeenCalledOnce();
    expect(onSecondaryAction).toHaveBeenCalledOnce();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("renders loading and undo variants with status role and omits actions when not provided", () => {
    const { unmount } = render(StateBanner, {
      variant: "loading",
      message: "Loading vault...",
    });

    const loadingBanner = screen.getByRole("status");
    expect(loadingBanner.textContent).toContain("Loading vault...");
    expect(
      loadingBanner.querySelector(".icon-\\[lucide--loader-2\\]"),
    ).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    unmount();

    const onUndo = vi.fn();
    render(StateBanner, {
      variant: "undo",
      message: "Saved 4 hexes.",
      actionLabel: "Undo",
      onAction: onUndo,
    });

    const undoBanner = screen.getByRole("status");
    expect(
      undoBanner.querySelector(".icon-\\[lucide--rotate-ccw\\]"),
    ).toBeTruthy();
    const undoButton = screen.getByRole("button", { name: "Undo" });
    expect(undoButton.className).toContain("min-h-11");
    expect(undoButton.className).not.toContain("uppercase");
  });
});
