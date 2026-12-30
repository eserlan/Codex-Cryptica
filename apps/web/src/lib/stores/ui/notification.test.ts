import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Stub $state before importing the store
(global as any).$state = (v: any) => v;

import { NotificationStore } from "./notification.svelte";

describe("NotificationStore", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sets and clears a notification", () => {
    const store = new NotificationStore();
    expect(store.notification).toBeNull();

    store.notify("Hello");
    expect(store.notification).toEqual({
      message: "Hello",
      type: "success",
      persistent: false,
    });

    vi.advanceTimersByTime(5000);
    expect(store.notification).toBeNull();
  });

  it("replaces an existing notification and resets the timer", () => {
    const store = new NotificationStore();

    store.notify("First");
    vi.advanceTimersByTime(2500);

    store.notify("Second", "error");
    expect(store.notification).toEqual({
      message: "Second",
      type: "error",
      persistent: false,
    });

    vi.advanceTimersByTime(2500);
    expect(store.notification).not.toBeNull(); // Should not clear yet

    vi.advanceTimersByTime(7000);
    expect(store.notification).not.toBeNull(); // Error notifications stay visible longer

    vi.advanceTimersByTime(2500);
    expect(store.notification).toBeNull(); // Clears after 12000 total from second notify
  });

  it("keeps error notifications visible longer", () => {
    const store = new NotificationStore();

    store.notify("Error", "error");

    vi.advanceTimersByTime(5000);
    expect(store.notification).toEqual({
      message: "Error",
      type: "error",
      persistent: false,
    });

    vi.advanceTimersByTime(7000);
    expect(store.notification).toBeNull();
  });

  it("handles persistent notifications", () => {
    const store = new NotificationStore();

    store.notify("Persistent", "info", true);
    vi.advanceTimersByTime(10000);
    expect(store.notification).not.toBeNull();

    store.clearNotification();
    expect(store.notification).toBeNull();
  });

  it("sets and clears global error", () => {
    const store = new NotificationStore();

    store.setGlobalError("Error", "Stack");
    expect(store.globalError).toEqual({ message: "Error", stack: "Stack" });

    store.clearGlobalError();
    expect(store.globalError).toBeNull();
  });

  it("handles confirm dialog", async () => {
    const store = new NotificationStore();

    const promise = store.confirm({ title: "Title", message: "Message" });
    expect(store.confirmationDialog.open).toBe(true);
    expect(store.confirmationDialog.title).toBe("Title");

    store.resolveConfirmation(true);

    const result = await promise;
    expect(result).toBe(true);
    expect(store.confirmationDialog.open).toBe(false);
  });

  it("returns false for new confirm calls if dialog is already open", async () => {
    const store = new NotificationStore();

    const promise1 = store.confirm({ title: "1", message: "1" });
    const promise2 = store.confirm({ title: "2", message: "2" });

    const result2 = await promise2;
    expect(result2).toBe(false); // Second call fails immediately

    store.resolveConfirmation(true);
    const result1 = await promise1;
    expect(result1).toBe(true);
  });

  it("resolves pending confirmation on disconnect", async () => {
    const store = new NotificationStore();

    const promise = store.confirm({ title: "Title", message: "Message" });
    store.disconnect();

    const result = await promise;
    expect(result).toBe(false);
  });

  it("runs a toast's action once and clears the toast", () => {
    const store = new NotificationStore();
    const run = vi.fn();
    store.notify("Mara deleted Dock", "info", false, { label: "Undo", run });
    expect(store.notification?.action?.label).toBe("Undo");

    store.runNotificationAction();
    store.runNotificationAction();
    expect(run).toHaveBeenCalledTimes(1);
    expect(store.notification).toBeNull();
  });

  it("keeps a toast with an action for 12 seconds", () => {
    const store = new NotificationStore();
    store.notify("Mara deleted Dock", "info", false, {
      label: "Undo",
      run: vi.fn(),
    });
    vi.advanceTimersByTime(11_999);
    expect(store.notification).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(store.notification).toBeNull();
  });

  it("keeps a dismissed series quiet until it pauses", () => {
    const store = new NotificationStore();
    store.notifySeries("chatgpt", "Edit 1");
    expect(store.notification?.message).toBe("Edit 1");
    store.dismissNotification();

    vi.advanceTimersByTime(20_000);
    store.notifySeries("chatgpt", "Edit 2");
    vi.advanceTimersByTime(20_000);
    store.notifySeries("chatgpt", "Edit 3");
    expect(store.notification).toBeNull();

    vi.advanceTimersByTime(30_000);
    store.notifySeries("chatgpt", "Edit 4");
    expect(store.notification?.message).toBe("Edit 4");
  });

  it("does not quieten a series that ran out, or any other toast", () => {
    const store = new NotificationStore();
    store.notifySeries("chatgpt", "Edit 1");
    vi.advanceTimersByTime(5000);
    store.notifySeries("chatgpt", "Edit 2");
    expect(store.notification?.message).toBe("Edit 2");

    store.dismissNotification();
    store.notify("Connection lost", "error");
    expect(store.notification?.message).toBe("Connection lost");
    store.dismissNotification();
    store.notify("Saved");
    expect(store.notification?.message).toBe("Saved");
  });

  it("does nothing when the toast has no action", () => {
    const store = new NotificationStore();
    store.notify("Hello");
    store.runNotificationAction();
    expect(store.notification).toBeNull();
  });

  it("supports an optional action on notifySeries with 12s duration and single execution", () => {
    const store = new NotificationStore();
    const run = vi.fn();

    store.notifySeries("chatgpt", "Added image to Dock", {
      label: "Undo",
      run,
    });
    expect(store.notification).toEqual({
      message: "Added image to Dock",
      type: "info",
      persistent: false,
      series: "chatgpt",
      action: { label: "Undo", run },
    });

    vi.advanceTimersByTime(11_999);
    expect(store.notification).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(store.notification).toBeNull();

    store.notifySeries("chatgpt", "Added image 2 to Dock", {
      label: "Undo",
      run,
    });
    store.runNotificationAction();
    store.runNotificationAction();
    expect(run).toHaveBeenCalledTimes(1);
    expect(store.notification).toBeNull();
  });

  it("suppresses notifySeries with action for 30s when manually dismissed", () => {
    const store = new NotificationStore();
    const run1 = vi.fn();
    const run2 = vi.fn();

    store.notifySeries("chatgpt", "Added image 1", {
      label: "Undo",
      run: run1,
    });
    store.dismissNotification();
    expect(store.notification).toBeNull();

    vi.advanceTimersByTime(20_000);
    store.notifySeries("chatgpt", "Added image 2", {
      label: "Undo",
      run: run2,
    });
    expect(store.notification).toBeNull();

    vi.advanceTimersByTime(30_000);
    store.notifySeries("chatgpt", "Added image 3", {
      label: "Undo",
      run: run2,
    });
    expect(store.notification?.message).toBe("Added image 3");
    expect(store.notification?.action?.label).toBe("Undo");
  });

  it("updates and clears action cleanly when replacing an existing series toast", () => {
    const store = new NotificationStore();
    const run1 = vi.fn();
    const run2 = vi.fn();

    store.notifySeries("chatgpt", "Edit 1", { label: "Undo 1", run: run1 });
    expect(store.notification?.action?.label).toBe("Undo 1");

    store.notifySeries("chatgpt", "Edit 2", { label: "Undo 2", run: run2 });
    expect(store.notification?.action?.label).toBe("Undo 2");
    expect(store.notification?.series).toBe("chatgpt");

    store.notifySeries("chatgpt", "Edit 3");
    expect(store.notification).toEqual({
      message: "Edit 3",
      type: "info",
      persistent: false,
      series: "chatgpt",
    });
    expect(store.notification?.action).toBeUndefined();

    // Without action, display duration returns to 5s
    vi.advanceTimersByTime(4999);
    expect(store.notification).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(store.notification).toBeNull();
  });
});
