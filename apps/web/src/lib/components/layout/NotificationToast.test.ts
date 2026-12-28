/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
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
    // Without it, centring leaves the toast half the screen on a phone.
    expect(toast.className).toContain("w-max");
    const actionBtn = screen.getByRole("button", { name: "Undo" });
    expect(actionBtn.className).toContain("border-current/75");
    expect(actionBtn.className).toContain("focus-visible:ring-current");
    expect(actionBtn.className).not.toContain("uppercase");
    expect(actionBtn.className).toContain("min-h-11");

    const dismissBtn = screen.getByRole("button", {
      name: "Dismiss notification",
    });
    expect(dismissBtn.className).toContain("border-current/75");
    expect(dismissBtn.className).toContain("focus-visible:ring-current");
    expect(dismissBtn.className).toContain("min-h-11");
    expect(dismissBtn.className).toContain("min-w-11");

    const message = screen.getByText("An entity was deleted.");
    expect(message.className).not.toContain("uppercase");
    expect(message.className).not.toContain("text-micro");

    expect(
      toast.querySelector(".icon-\\[lucide--info\\]")?.className,
    ).toContain("text-blue-500");
  });

  it("stays closed for the rest of a series once dismissed", async () => {
    // jsdom has no Web Animations, which the fade needs.
    Element.prototype.animate ??= vi.fn(
      () => ({ cancel: vi.fn(), currentTime: 0 }) as unknown as Animation,
    );
    notificationStore.notifySeries("toast-test", "Edit 1");
    render(NotificationToast);
    await fireEvent.click(
      screen.getByRole("button", { name: "Dismiss notification" }),
    );
    notificationStore.notifySeries("toast-test", "Edit 2");
    expect(notificationStore.notification).toBeNull();
  });

  it("uses alert role and readable theme text for error toasts", () => {
    notificationStore.notify("Save failed.", "error");
    render(NotificationToast);

    const toast = screen.getByRole("alert");
    expect(toast.textContent).toContain("Save failed.");
    // red-500 text on a light theme surface is only about 3:1.
    expect(toast.className).toContain("text-theme-text");
    expect(toast.className).not.toContain("text-red-500");
    expect(
      toast.querySelector(".icon-\\[lucide--alert-circle\\]")?.className,
    ).toContain("text-red-500");
  });

  it("uses readable theme text for success toasts while keeping accent on the icon", () => {
    notificationStore.notify(
      "Image received from ChatGPT for The Crooked Copper.",
      "success",
    );
    render(NotificationToast);

    const toast = screen.getByTestId("toast-success");
    expect(toast.className).toContain("text-theme-text");
    expect(toast.className).not.toContain("text-theme-primary");
    expect(
      toast.querySelector(".icon-\\[lucide--check-circle\\]")?.className,
    ).toContain("text-theme-primary");
  });
});
