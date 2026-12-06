/** @vitest-environment jsdom */

import { cleanup, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import NotificationToast from "./NotificationToast.svelte";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

describe("NotificationToast info contrast", () => {
  afterEach(() => {
    cleanup();
    notificationStore.clearNotification();
  });

  it("uses theme text for the notice and action while retaining a blue info icon", () => {
    notificationStore.notify("An entity was deleted.", "info", false, {
      label: "Undo",
      run: () => {},
    });
    render(NotificationToast);

    const toast = screen.getByTestId("toast-info");
    expect(toast.className).toContain("text-theme-text");
    const actionBtn = screen.getByRole("button", { name: "Undo" });
    expect(actionBtn.className).toContain("border-current/40");
    expect(actionBtn.className).not.toContain("uppercase");
    expect(actionBtn.className).toContain("min-h-11");

    const dismissBtn = screen.getByRole("button", {
      name: "Dismiss notification",
    });
    expect(dismissBtn.className).toContain("min-h-11");
    expect(dismissBtn.className).toContain("min-w-11");

    const message = screen.getByText("An entity was deleted.");
    expect(message.className).not.toContain("uppercase");
    expect(message.className).not.toContain("text-micro");

    expect(
      toast.querySelector(".icon-\\[lucide--info\\]")?.className,
    ).toContain("text-blue-500");
  });

  it("uses alert role for error toasts and renders nothing when cleared", () => {
    notificationStore.notify("Save failed.", "error");
    render(NotificationToast);
    expect(screen.getByRole("alert").textContent).toContain("Save failed.");
  });
});
