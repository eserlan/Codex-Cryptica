/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import PendingImportNotice from "./PendingImportNotice.svelte";

describe("PendingImportNotice", () => {
  it("retries and discards through the callbacks", async () => {
    const onRetry = vi.fn();
    const onDiscard = vi.fn();
    render(PendingImportNotice, { props: { onRetry, onDiscard } });

    expect(screen.getByRole("alert").textContent).toContain(
      "Your generated draft hasn't been added yet.",
    );
    await fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await fireEvent.click(screen.getByRole("button", { name: "Discard" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it("disables retry and discard while a run is in flight", () => {
    const onDiscard = vi.fn();
    render(PendingImportNotice, {
      props: { isRetrying: true, onRetry: vi.fn(), onDiscard },
    });

    const retry = screen.getByRole("button", { name: "Retry" });
    const discard = screen.getByRole("button", { name: "Discard" });
    expect(retry.hasAttribute("disabled")).toBe(true);
    expect(discard.hasAttribute("disabled")).toBe(true);
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it("renders custom storage error details and action label", async () => {
    const onRetry = vi.fn();
    render(PendingImportNotice, {
      props: {
        message: "Browser storage is full. Free up space and retry.",
        actionLabel: "Choose vault",
        onRetry,
        onDiscard: vi.fn(),
      },
    });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Browser storage is full.");
    await fireEvent.click(screen.getByRole("button", { name: "Choose vault" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
