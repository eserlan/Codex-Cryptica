import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const KEY = `3f2b9c1a-1111-4222-8333-444455556666:${"a".repeat(64)}`;

const store = vi.hoisted(() => ({
  errorMessage: null as string | null,
  attachToExistingBackup: vi.fn(async () => true),
}));
const checkGate = vi.hoisted(() =>
  vi.fn(async (_vaultId: string) => ({
    remaining: 0,
    needsConfirmation: false,
  })),
);
const notifications = vi.hoisted(() => ({
  notify: vi.fn(),
  confirm: vi.fn(async () => true),
}));

vi.mock("#lib/stores/cloud-backup.svelte.js", () => ({
  cloudBackupStore: store,
}));
vi.mock("#lib/stores/pending-changes-gate.js", async () => {
  const actual = await vi.importActual<
    typeof import("#lib/stores/pending-changes-gate.js")
  >("#lib/stores/pending-changes-gate.js");
  return { ...actual, checkPendingChangesBeforeAction: checkGate };
});
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: notifications,
}));

import CloudBackupAttach from "./CloudBackupAttach.svelte";

async function openAndFill(
  props: {
    vaultId?: string;
    vaultName?: string;
    activeVaultId?: () => string | null;
  } = {},
) {
  render(CloudBackupAttach, {
    vaultId: "v1",
    vaultName: "Saltmere",
    ...props,
  });
  await fireEvent.click(
    screen.getByRole("button", {
      name: "Attach this vault to an existing backup",
    }),
  );
  await fireEvent.input(screen.getByLabelText("Recovery key"), {
    target: { value: KEY },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  store.errorMessage = null;
  store.attachToExistingBackup.mockResolvedValue(true);
  checkGate.mockResolvedValue({ remaining: 0, needsConfirmation: false });
  notifications.confirm.mockResolvedValue(true);
});

describe("CloudBackupAttach", () => {
  it("aborts and shows a visible alert when pending-changes preflight fails", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    checkGate.mockRejectedValueOnce(new Error("IndexedDB unavailable"));
    await openAndFill();
    await fireEvent.click(
      screen.getByRole("button", { name: "Attach to this backup" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "Could not check for waiting chat-app changes.",
      ),
    );
    expect(store.attachToExistingBackup).not.toHaveBeenCalled();
    expect(notifications.notify).toHaveBeenCalledWith(
      expect.stringContaining("Could not check for waiting chat-app changes."),
      "error",
    );
    errSpy.mockRestore();
  });

  it("aborts and shows an alert when the active vault changes mid-flow", async () => {
    let liveVaultId = "v1";
    checkGate.mockResolvedValueOnce({ remaining: 2, needsConfirmation: true });
    notifications.confirm.mockImplementationOnce(async () => {
      liveVaultId = "v2";
      return true;
    });
    await openAndFill({ activeVaultId: () => liveVaultId });
    await fireEvent.click(
      screen.getByRole("button", { name: "Attach to this backup" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        'The active vault changed from "Saltmere". Attaching to the backup was cancelled.',
      ),
    );
    expect(store.attachToExistingBackup).not.toHaveBeenCalled();
    expect(notifications.notify).toHaveBeenCalledWith(
      'The active vault changed from "Saltmere". Attaching to the backup was cancelled.',
      "error",
    );
  });

  it("confirms with the target vault label and attaches using captured vault identity", async () => {
    await openAndFill({ activeVaultId: () => "v1" });
    checkGate.mockResolvedValueOnce({ remaining: 1, needsConfirmation: true });
    await fireEvent.click(
      screen.getByRole("button", { name: "Attach to this backup" }),
    );
    await waitFor(() =>
      expect(store.attachToExistingBackup).toHaveBeenCalledWith(
        "v1",
        "3f2b9c1a-1111-4222-8333-444455556666",
        "a".repeat(64),
        "Saltmere",
      ),
    );
    expect(notifications.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('"Saltmere"'),
      }),
    );
  });

  it("uses semantic high-contrast disabled styles instead of disabled:opacity-50", async () => {
    await openAndFill();
    await fireEvent.input(screen.getByLabelText("Recovery key"), {
      target: { value: "" },
    });
    const btn = screen.getByRole("button", { name: "Attach to this backup" });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    expect(btn.className).not.toContain("disabled:opacity-50");
    expect(btn.className).toContain("cursor-not-allowed");
    expect(btn.className).toContain("border-theme-text/70");
    expect(btn.className).toContain("bg-theme-surface");
    expect(btn.className).toContain("text-theme-text");
  });
});
