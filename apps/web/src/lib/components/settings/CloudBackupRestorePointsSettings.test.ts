import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rollback = vi.hoisted(() => ({
  points: [] as Array<{ date: string; revision: number; entityCount: number }>,
  loadState: "ready" as string,
  loadedVaultId: "v1" as string | null,
  busyDate: null as string | null,
  result: null as {
    outcome: string;
    date: string;
    trashEvicted?: {
      evictedCount: number;
      usedBytes: number;
      maxBytes: number;
    };
  } | null,
  resultVaultId: "v1" as string | null,
  load: vi.fn(async () => {}),
  preview: vi.fn(),
  rollBack: vi.fn(async () => {}),
}));
const checkGate = vi.hoisted(() =>
  vi.fn(async (_vaultId: string) => ({
    remaining: 0,
    needsConfirmation: false,
  })),
);
vi.mock("#lib/stores/cloud-backup.svelte.js", () => ({
  cloudBackupStore: { rollback },
}));
vi.mock("#lib/stores/pending-changes-gate.js", async () => {
  const actual = await vi.importActual<
    typeof import("#lib/stores/pending-changes-gate.js")
  >("#lib/stores/pending-changes-gate.js");
  return { ...actual, checkPendingChangesBeforeAction: checkGate };
});

import CloudBackupRestorePointsSettings from "./CloudBackupRestorePointsSettings.svelte";

const confirm = vi.fn();
const onError = vi.fn();

function show(
  overrides: {
    vaultId?: string;
    vaultName?: string;
    activeVaultId?: () => string | null;
    onError?: (message: string) => void;
  } = {},
) {
  return render(CloudBackupRestorePointsSettings, {
    vaultId: "v1",
    confirm,
    onError,
    ...overrides,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  checkGate.mockResolvedValue({ remaining: 0, needsConfirmation: false });
  Object.assign(rollback, {
    points: [{ date: "2026-11-01", revision: 4, entityCount: 9 }],
    loadState: "ready",
    loadedVaultId: "v1",
    busyDate: null,
    result: null,
    resultVaultId: "v1",
  });
});

describe("CloudBackupRestorePointsSettings", () => {
  it("lists the points with their entity count", () => {
    show();
    expect(screen.getByText("9 entities")).toBeTruthy();
    expect(screen.getByRole("status").getAttribute("aria-live")).toBe("polite");
    expect(
      screen.getByRole("button", { name: "Roll back to this day" }),
    ).toBeTruthy();
  });

  it("confirms with the three counts, then rolls back at the previewed revision", async () => {
    rollback.preview.mockResolvedValue({
      revision: 7,
      changed: 3,
      returning: 1,
      trashed: 2,
    });
    confirm.mockResolvedValue(true);
    show();
    await fireEvent.click(
      screen.getByRole("button", { name: "Roll back to this day" }),
    );
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    const options = confirm.mock.calls[0][0];
    expect(options.message).toContain(
      "3 items will change, 1 will come back from the trash and 2 will go to the trash.",
    );
    expect(options).toMatchObject({
      confirmLabel: "Roll back",
      isDangerous: true,
    });
    expect(options.title).toMatch(/^Roll back to .*2026.*\?$/);
    await waitFor(() =>
      expect(rollback.rollBack).toHaveBeenCalledWith("v1", "2026-11-01", 7),
    );
  });

  it("sends no commit when the owner cancels", async () => {
    rollback.preview.mockResolvedValue({
      revision: 7,
      changed: 1,
      returning: 0,
      trashed: 0,
    });
    confirm.mockResolvedValue(false);
    show();
    await fireEvent.click(
      screen.getByRole("button", { name: "Roll back to this day" }),
    );
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(rollback.rollBack).not.toHaveBeenCalled();
  });

  it("skips the confirmation when nothing would change", async () => {
    rollback.preview.mockImplementation(async () => {
      rollback.result = { outcome: "matches", date: "2026-11-01" };
      return null;
    });
    show();
    await fireEvent.click(
      screen.getByRole("button", { name: "Roll back to this day" }),
    );
    await waitFor(() => expect(rollback.preview).toHaveBeenCalled());
    expect(confirm).not.toHaveBeenCalled();
    expect(rollback.rollBack).not.toHaveBeenCalled();
  });

  it("shows the success and matching messages as a status", () => {
    rollback.result = { outcome: "rolledBack", date: "2026-11-01" };
    show();
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent?.trim()).toMatch(/^Rolled back to .*2026\.$/);
  });

  it("shows the matching message", () => {
    rollback.result = { outcome: "matches", date: "2026-11-01" };
    show();
    expect(screen.getByRole("status").textContent?.trim()).toBe(
      "This vault already matches that day.",
    );
  });

  it.each([
    [
      "changed",
      "The vault changed since you checked. Press Roll back again to see the new numbers.",
    ],
    ["gone", "That restore point no longer exists."],
    ["failed", "Couldn't roll back. Nothing was changed. Try again later."],
  ])("shows %s as an alert", (outcome, text) => {
    rollback.result = { outcome, date: "2026-11-01" };
    show();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(text);
    expect(alert.className).toContain("text-theme-text");
    expect(alert.className).toContain("bg-theme-danger/10");
    expect(alert.className).toContain("border-theme-danger/40");
  });

  it("explains a failed list and an empty list", () => {
    rollback.loadState = "failed";
    show();
    expect(screen.getByRole("alert").textContent).toContain(
      "Couldn't load restore points. Check your connection and press Refresh.",
    );
  });

  it("explains an empty list", () => {
    rollback.points = [];
    show();
    expect(
      screen.getByText(/No restore points yet\. One is kept for each day/),
    ).toBeTruthy();
  });

  it("hides the section when the worker does not support it", () => {
    rollback.loadState = "unsupported";
    show();
    expect(screen.queryByText("Restore points")).toBeNull();
  });

  it("qualifies retention copy and warns before and after rollback eviction", async () => {
    rollback.preview.mockResolvedValueOnce({
      revision: 4,
      changed: 1,
      returning: 0,
      trashed: 3,
      trashEvicted: {
        evictedCount: 2,
        usedBytes: 49 * 1024 * 1024,
        maxBytes: 50 * 1024 * 1024,
      },
    });
    confirm.mockResolvedValueOnce(false);
    show();
    await fireEvent.click(
      screen.getByRole("button", { name: "Roll back to this day" }),
    );
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    const msg = confirm.mock.calls[0][0].message as string;
    expect(msg).toContain("up to 30 days, subject to the 50 MB trash limit");
    expect(msg).toContain("2 older trash items");

    rollback.result = {
      outcome: "rolledBack",
      date: "2026-11-01",
      trashEvicted: {
        evictedCount: 2,
        usedBytes: 49 * 1024 * 1024,
        maxBytes: 50 * 1024 * 1024,
      },
    };
    show();
    const warning = screen.getByText(
      /Shared trash reached its 50 MB limit\. 2 older deleted items/,
    );
    expect(warning).toBeTruthy();
    const status = warning.closest('[role="status"]');
    expect(status?.getAttribute("aria-live")).toBe("polite");
    expect(status?.textContent).toContain(warning.textContent);
    expect(
      warning.parentElement
        ?.querySelector('[aria-hidden="true"]')
        ?.classList.contains("text-theme-text"),
    ).toBe(true);
  });

  it("includes the target vault name or ID in the rollback confirmation copy", async () => {
    rollback.preview.mockResolvedValueOnce({
      revision: 7,
      changed: 1,
      returning: 0,
      trashed: 0,
    });
    confirm.mockResolvedValueOnce(false);
    show({ vaultName: "Saltmere" });
    await fireEvent.click(
      screen.getByRole("button", { name: "Roll back to this day" }),
    );
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm.mock.calls[0][0].message).toContain(
      'Roll back "Saltmere" to',
    );
  });

  it("aborts and displays an alert when the pending-changes preflight fails", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    checkGate.mockRejectedValueOnce(new Error("IndexedDB unavailable"));
    show();
    await fireEvent.click(
      screen.getByRole("button", { name: "Roll back to this day" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "Could not check for waiting chat-app changes.",
      ),
    );
    expect(onError).toHaveBeenCalledWith(
      expect.stringContaining("Could not check for waiting chat-app changes."),
    );
    expect(rollback.preview).not.toHaveBeenCalled();
    expect(rollback.rollBack).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it("aborts before preview and alerts if the active vault changes during confirmation", async () => {
    let liveVaultId = "v1";
    checkGate.mockResolvedValueOnce({ remaining: 2, needsConfirmation: true });
    confirm.mockImplementationOnce(async () => {
      liveVaultId = "v2";
      return true;
    });
    show({ vaultName: "Saltmere", activeVaultId: () => liveVaultId });
    await fireEvent.click(
      screen.getByRole("button", { name: "Roll back to this day" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        'The active vault changed from "Saltmere". Rollback was cancelled.',
      ),
    );
    expect(onError).toHaveBeenCalledWith(
      'The active vault changed from "Saltmere". Rollback was cancelled.',
    );
    expect(rollback.preview).not.toHaveBeenCalled();
    expect(rollback.rollBack).not.toHaveBeenCalled();
  });

  it("aborts after preview if the active vault changes during preview", async () => {
    let liveVaultId = "v1";
    rollback.preview.mockImplementationOnce(async () => {
      liveVaultId = "v2";
      return null;
    });
    show({ vaultName: "Saltmere", activeVaultId: () => liveVaultId });
    await fireEvent.click(
      screen.getByRole("button", { name: "Roll back to this day" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        'The active vault changed from "Saltmere". Rollback was cancelled.',
      ),
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(rollback.rollBack).not.toHaveBeenCalled();
  });

  it("aborts before commit and alerts if the active vault changes during rollback confirmation", async () => {
    let liveVaultId = "v1";
    rollback.preview.mockResolvedValueOnce({
      revision: 7,
      changed: 2,
      returning: 0,
      trashed: 1,
    });
    confirm.mockImplementationOnce(async () => {
      liveVaultId = "v2";
      return true;
    });
    show({ vaultName: "Saltmere", activeVaultId: () => liveVaultId });
    await fireEvent.click(
      screen.getByRole("button", { name: "Roll back to this day" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        'The active vault changed from "Saltmere". Rollback was cancelled.',
      ),
    );
    expect(onError).toHaveBeenCalledWith(
      'The active vault changed from "Saltmere". Rollback was cancelled.',
    );
    expect(rollback.rollBack).not.toHaveBeenCalled();
  });

  it("uses semantic high-contrast disabled styles without disabled:opacity-50 on both action buttons", () => {
    show();
    for (const name of ["Roll back to this day", "Refresh restore points"]) {
      const btn = screen.getByRole("button", { name });
      expect(btn.className).not.toContain("disabled:opacity-50");
      expect(btn.className).toContain("disabled:cursor-not-allowed");
      expect(btn.className).toContain("disabled:border-theme-border");
      expect(btn.className).toContain("disabled:bg-theme-surface");
      expect(btn.className).toContain("disabled:text-theme-text");
      expect(btn.className).toContain("enabled:hover:text-theme-text");
      expect(btn.className).not.toMatch(/(?<!enabled:)hover:text-theme-text/);
    }
  });
});
