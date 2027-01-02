import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  status: "idle",
  role: "owner" as "owner" | "editor" | null,
  linkGone: false,
  syncStopped: false,
  keptLocal: false,
  consented: true,
  lastPushedAt: null,
  uploadProgress: null as { uploaded: number; total: number } | null,
  autoState: "idle",
  knownBackups: [],
  skippedAssets: [] as string[],
  keptAssets: [] as string[],
  skippedEntities: [] as string[],
  backUpNow: vi.fn(async () => true),
  loadKnownBackups: vi.fn(async () => {}),
  restoreIntoNewVault: vi.fn(async () => ({
    vaultTitle: "Restored Vault",
    missingAssets: 0,
  })),
  errorMessage: null as string | null,
  recoveryKey: null,
  sharing: null as { linkVersion: number; enabledAt: string } | null,
  ownerCode: "owner-code" as string | null,
  artworkConsentVersion: 0,
  readAdventureBackup: vi.fn(async () => null),
  setAdventureBackup: vi.fn(async () => false),
  mergeNotice: null,
  rollback: {
    points: [],
    loadState: "unsupported",
    loadedVaultId: null,
    busyDate: null,
    result: null,
    resultVaultId: null,
    load: async () => {},
  },
  trash: {
    items: [],
    loadState: "unsupported",
    restoring: new Set(),
    load: async () => {},
    restore: async () => 0,
  },
}));
const vaultState = vi.hoisted(() => ({
  activeVaultId: "v1",
  entities: {
    e1: { id: "e1", title: "Mira", image: "images/mira.webp" },
    e2: { id: "e2", title: "Fine", image: "images/fine.webp" },
  },
}));
const checkGate = vi.hoisted(() =>
  vi.fn(async (_vaultId: string) => ({
    remaining: 0,
    needsConfirmation: false,
  })),
);

vi.mock("#lib/stores/cloud-backup.svelte.js", () => ({
  cloudBackupStore: store,
}));
vi.mock("#lib/stores/pending-changes-gate.js", () => ({
  checkPendingChangesBeforeAction: checkGate,
}));
vi.mock("#lib/stores/shared-vault-identity.js", () => ({
  sharedVaultIdentity: { displayName: () => "Zed" },
}));
vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: vaultState,
}));
vi.mock("#lib/stores/map-registry.svelte.js", () => ({
  mapRegistry: {
    allMaps: [
      {
        id: "m1",
        name: "Fens",
        assetPath: "maps/fens.webp",
        fogOfWar: { maskPath: "maps/fens_mask.png" },
      },
    ],
  },
}));
vi.mock("#lib/stores/vault-registry.svelte.js", () => ({
  vaultRegistry: { availableVaults: [], listVaults: vi.fn() },
}));
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { confirm: vi.fn(), notify: vi.fn() },
}));

import CloudBackupSettings from "./CloudBackupSettings.svelte";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

beforeEach(() => {
  vi.clearAllMocks();
  vaultState.activeVaultId = "v1";
  checkGate.mockResolvedValue({ remaining: 0, needsConfirmation: false });
  Object.assign(store, {
    status: "idle",
    role: "owner",
    linkGone: false,
    syncStopped: false,
    keptLocal: false,
    autoState: "idle",
    errorMessage: null,
    sharing: null,
    uploadProgress: null,
    skippedAssets: [],
    keptAssets: [],
    skippedEntities: [],
  });
});

describe("CloudBackupSettings for a member of a shared vault", () => {
  it("keeps every owner control for an owner", () => {
    render(CloudBackupSettings);
    for (const name of [
      "Save to cloud",
      "Copy recovery key",
      "Turn off",
      "Delete backup",
    ]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(screen.getAllByText("Share with group").length).toBeGreaterThan(0);
    expect(screen.queryByText(/You joined this shared vault/)).toBeNull();
  });

  it("says why an automatic save failed while it retries", () => {
    store.autoState = "retrying";
    store.errorMessage = "This vault is too large to back up.";
    render(CloudBackupSettings);
    expect(screen.getByRole("alert").textContent).toContain(
      "This vault is too large to back up.",
    );
  });

  it("shows no failure reason once a save is under way", () => {
    store.autoState = "saving";
    store.errorMessage = "This vault is too large to back up.";
    render(CloudBackupSettings);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("hides the failure reason while Save to cloud runs during a retry", () => {
    store.status = "syncing";
    store.autoState = "retrying";
    store.errorMessage = "This vault is too large to back up.";
    render(CloudBackupSettings);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("hides the owner controls for an editor and says who they are", () => {
    store.role = "editor";
    render(CloudBackupSettings);
    for (const name of [
      "Save to cloud",
      "Copy recovery key",
      "Delete backup",
    ]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(screen.queryAllByText("Share with group")).toEqual([]);
    expect(screen.getByRole("button", { name: "Turn off" })).toBeTruthy();
    expect(
      screen.getByText(
        "You joined this shared vault as Zed. The owner manages the link and the shared copy.",
      ),
    ).toBeTruthy();
  });

  it("never offers Keep my version to an editor", () => {
    store.role = "editor";
    store.autoState = "conflict";
    render(CloudBackupSettings);
    expect(
      screen.queryByRole("button", { name: "Keep my version" }),
    ).toBeNull();
  });

  it("shows the kept-local line as a status, not an error", () => {
    store.role = "editor";
    store.keptLocal = true;
    render(CloudBackupSettings);
    const line = screen.getByText(
      "Some changes, such as new images on entries, stay on this device for now. Your other changes still sync.",
    );
    expect(line.getAttribute("role")).toBe("status");
    expect(screen.queryByText(/Sync failed/)).toBeNull();
  });

  it("shows a gone link as an alert", () => {
    store.role = "editor";
    store.linkGone = true;
    render(CloudBackupSettings);
    expect(screen.getByRole("alert").textContent).toContain(
      "This group link no longer works. Ask the owner for the new link.",
    );
  });

  it("shows the server's message when the device cap stops sync", () => {
    store.role = "editor";
    store.syncStopped = true;
    store.errorMessage =
      "This shared vault already has the most devices it allows.";
    render(CloudBackupSettings);
    expect(screen.getByRole("alert").textContent).toContain(
      "most devices it allows",
    );
  });
});

describe("restore points section", () => {
  const sharing = { linkVersion: 1, enabledAt: "2026-11-01T00:00:00Z" };

  it("shows for an owner with sharing on", () => {
    store.sharing = sharing;
    store.rollback.loadState = "ready";
    render(CloudBackupSettings);
    expect(screen.getByText("Restore points")).toBeTruthy();
  });

  it("is hidden for an editor", () => {
    store.role = "editor";
    store.sharing = sharing;
    store.rollback.loadState = "ready";
    render(CloudBackupSettings);
    expect(screen.queryByText("Restore points")).toBeNull();
  });

  it("is hidden with sharing off, and without the owner code", () => {
    store.rollback.loadState = "ready";
    render(CloudBackupSettings);
    expect(screen.queryByText("Restore points")).toBeNull();
    cleanup();
    store.sharing = sharing;
    store.ownerCode = null;
    render(CloudBackupSettings);
    expect(screen.queryByText("Restore points")).toBeNull();
    store.ownerCode = "owner-code";
  });
});

describe("images the last save could not read", () => {
  const region = () =>
    screen.queryByRole("region", { name: "Images that could not be read" });

  it("names each entry and map, and says which copies the backup holds", () => {
    store.skippedAssets = ["images/mira.webp", "maps/fens.webp"];
    store.keptAssets = ["maps/fens.webp"];
    render(CloudBackupSettings);
    const items = [...region()!.querySelectorAll("li")].map((item) =>
      item.textContent!.replace(/\s+/g, " ").trim(),
    );
    expect(items).toEqual([
      "Mira (entry): not in the backup",
      "Fens (map): an earlier copy is still in the backup",
    ]);
  });

  it("says when only a map's fog is affected", () => {
    store.skippedAssets = ["maps/fens_mask.png"];
    store.keptAssets = ["maps/fens_mask.png"];
    render(CloudBackupSettings);
    const [item, ...rest] = region()!.querySelectorAll("li");
    expect(rest).toEqual([]);
    expect(item.textContent!.replace(/\s+/g, " ").trim()).toBe(
      "Fens (map fog): an earlier copy is still in the backup",
    );
    expect(region()!.textContent).toContain("Keep the maps listed here");
  });

  it("shows nothing once no entry or map refers to the image", () => {
    store.skippedAssets = ["images/replaced.webp"];
    render(CloudBackupSettings);
    expect(region()).toBeNull();
  });

  it("says after a save which notes are missing from the backup", async () => {
    store.skippedAssets = ["images/mira.webp", "maps/fens.webp"];
    store.skippedEntities = ["e2"];
    render(CloudBackupSettings);
    await fireEvent.click(
      screen.getByRole("button", { name: "Save to cloud" }),
    );
    await waitFor(() =>
      expect(notificationStore.notify).toHaveBeenCalledWith(
        "Vault saved, but 2 images could not be read on this device (listed in the Cloud Backup panel), and 1 note could not be read and is not in the backup.",
        "info",
      ),
    );
  });

  it("counts only the files being sent", () => {
    store.uploadProgress = { uploaded: 1, total: 2 };
    render(CloudBackupSettings);
    expect(
      screen.getAllByText("Uploading 1 of 2 new or changed files…").length,
    ).toBeGreaterThan(0);
  });
});

describe("restore pending-changes preflight and vault drift guard", () => {
  const KEY = `3f2b9c1a-1111-4222-8333-444455556666:${"a".repeat(64)}`;

  async function openRestoreAndFill() {
    render(CloudBackupSettings);
    await fireEvent.click(
      screen.getByRole("button", { name: "Load a vault from the cloud" }),
    );
    await fireEvent.input(screen.getByLabelText("Recovery key"), {
      target: { value: KEY },
    });
  }

  it("aborts restore and alerts when pending-changes preflight fails", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    checkGate.mockRejectedValueOnce(new Error("IndexedDB unavailable"));
    await openRestoreAndFill();
    await fireEvent.click(
      screen.getByRole("button", { name: "Load from cloud" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "Could not check for waiting chat-app changes.",
      ),
    );
    expect(store.restoreIntoNewVault).not.toHaveBeenCalled();
    expect(notificationStore.notify).toHaveBeenCalledWith(
      expect.stringContaining("Could not check for waiting chat-app changes."),
      "error",
    );
    errSpy.mockRestore();
  });

  it("aborts restore and alerts if the active vault switches during confirmation", async () => {
    checkGate.mockResolvedValueOnce({ remaining: 1, needsConfirmation: true });
    vi.mocked(notificationStore.confirm).mockImplementationOnce(async () => {
      vaultState.activeVaultId = "v2";
      return true;
    });
    await openRestoreAndFill();
    await fireEvent.click(
      screen.getByRole("button", { name: "Load from cloud" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        'The active vault changed from vault "v1". Restoring the backup was cancelled.',
      ),
    );
    expect(store.restoreIntoNewVault).not.toHaveBeenCalled();
    expect(notificationStore.notify).toHaveBeenCalledWith(
      'The active vault changed from vault "v1". Restoring the backup was cancelled.',
      "error",
    );
  });

  it("uses semantic high-contrast disabled styles instead of disabled:opacity-50 on Load from cloud", async () => {
    await openRestoreAndFill();
    await fireEvent.input(screen.getByLabelText("Recovery key"), {
      target: { value: "" },
    });
    const btn = screen.getByRole("button", { name: "Load from cloud" });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    expect(btn.className).not.toContain("disabled:opacity-50");
    expect(btn.className).toContain("cursor-not-allowed");
    expect(btn.className).toContain("border-theme-text/70");
    expect(btn.className).toContain("bg-theme-surface");
    expect(btn.className).toContain("text-theme-text");
  });
});
