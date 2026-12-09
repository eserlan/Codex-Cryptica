/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MirrorPendingEntry } from "@codex/sync-engine";
import LocalFolderMirrorSettings from "./LocalFolderMirrorSettings.svelte";

const mockMirror = vi.hoisted(() => ({
  state: "saved_in_browser" as
    | "saved_in_browser"
    | "pending"
    | "up_to_date"
    | "permission_required"
    | "conflict_or_error",
  supported: true,
  hasFolderHandle: false,
  folderName: null as string | null,
  autoMirrorEnabled: false,
  baselineVerified: false,
  baselineVerifiedAt: null as number | null,
  pendingCount: 0,
  conflicts: [] as MirrorPendingEntry[],
  errors: [] as MirrorPendingEntry[],
  lastMirroredAt: null as number | null,
  hydrate: vi.fn(async () => {}),
  setAutoMirror: vi.fn(async () => true),
  grantAccess: vi.fn(async () => true),
  linkFolder: vi.fn(async () => true),
  unlinkFolder: vi.fn(async () => {}),
  drainNow: vi.fn(async () => ({
    vaultId: "vault-1",
    status: "up_to_date",
    processed: 0,
    written: 0,
    deleted: 0,
    skipped: 0,
    conflicts: 0,
    errors: 0,
    remainingPending: 0,
  })),
  dismissIssue: vi.fn(async () => {}),
}));

const mockVault = vi.hoisted(() => ({
  activeVaultId: "vault-1" as string | null,
  saveToFolder: vi.fn(async () => {}),
  loadFromFolder: vi.fn(async () => {}),
  folderMirror: mockMirror,
}));

const mockModalUI = vi.hoisted(() => ({
  requestedSettingsSection: null as string | null,
}));

const mockNotify = vi.hoisted(() => ({
  notify: vi.fn(),
  confirm: vi.fn(async () => true),
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: mockVault,
}));
vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: mockModalUI,
}));
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: mockNotify,
}));
vi.mock("#lib/utils/fs.js", () => ({
  getFileSystemAccessUnsupportedMessage: () =>
    "Your vault is fully saved in this browser — Firefox does not support live folders.",
}));

describe("LocalFolderMirrorSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVault.activeVaultId = "vault-1";
    mockMirror.state = "saved_in_browser";
    mockMirror.supported = true;
    mockMirror.hasFolderHandle = false;
    mockMirror.folderName = null;
    mockMirror.autoMirrorEnabled = false;
    mockMirror.baselineVerified = false;
    mockMirror.pendingCount = 0;
    mockMirror.conflicts = [];
    mockMirror.errors = [];
    mockModalUI.requestedSettingsSection = null;
  });

  it("never mentions OPFS and disables auto-mirror toggle until folder and baseline are verified", () => {
    const { container } = render(LocalFolderMirrorSettings);

    expect(container.textContent).not.toMatch(/\bOPFS\b/i);
    expect(screen.getByText("Saved in browser")).toBeTruthy();
    const toggle = screen.getByLabelText(
      /Mirror edits to linked folder automatically/i,
    ) as HTMLInputElement;
    expect(toggle.disabled).toBe(true);
    expect(screen.getByText(/verified copy to compare against/i)).toBeTruthy();
  });

  it("renders unsupported browser fallback cleanly", () => {
    mockMirror.supported = false;
    render(LocalFolderMirrorSettings);

    expect(
      screen.getByText(/Firefox does not support live folders/i),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Link folder/i })).toBeNull();
  });

  it("enables toggle when folder and baseline are verified and invokes setAutoMirror", async () => {
    mockMirror.hasFolderHandle = true;
    mockMirror.folderName = "MyCampaignFolder";
    mockMirror.baselineVerified = true;
    mockMirror.state = "saved_in_browser";

    render(LocalFolderMirrorSettings);

    expect(screen.getByText("MyCampaignFolder")).toBeTruthy();
    const toggle = screen.getByLabelText(
      /Mirror edits to linked folder automatically/i,
    ) as HTMLInputElement;
    expect(toggle.disabled).toBe(false);

    await fireEvent.click(toggle);
    expect(mockMirror.setAutoMirror).toHaveBeenCalledWith("vault-1", true);
  });

  it("renders permission_required state with Grant access action", async () => {
    mockMirror.hasFolderHandle = true;
    mockMirror.folderName = "Campaign";
    mockMirror.baselineVerified = true;
    mockMirror.autoMirrorEnabled = true;
    mockMirror.state = "permission_required";

    render(LocalFolderMirrorSettings);
    expect(screen.getByText("Permission required")).toBeTruthy();
    const btn = screen.getByRole("button", { name: /Grant access/i });
    await fireEvent.click(btn);
    expect(mockMirror.grantAccess).toHaveBeenCalledWith("vault-1");
  });

  it("renders conflict_or_error state with affected paths and one-click recovery buttons", async () => {
    mockMirror.hasFolderHandle = true;
    mockMirror.folderName = "Campaign";
    mockMirror.baselineVerified = true;
    mockMirror.autoMirrorEnabled = true;
    mockMirror.state = "conflict_or_error";
    mockMirror.conflicts = [
      {
        vaultId: "vault-1",
        filePath: "characters/hero.md",
        op: "put",
        status: "conflict",
        version: "v1",
        enqueuedAt: 1,
        updatedAt: 2,
        attempts: 0,
        conflictReason: "external_edit",
      },
    ];
    mockMirror.errors = [
      {
        vaultId: "vault-1",
        filePath: "notes/locked.md",
        op: "put",
        status: "error",
        version: "v2",
        enqueuedAt: 1,
        updatedAt: 2,
        attempts: 1,
        lastError: "File locked",
      },
    ];

    render(LocalFolderMirrorSettings);
    expect(screen.getByText("Mirror paused — conflict or error")).toBeTruthy();
    expect(screen.getByText("characters/hero.md")).toBeTruthy();
    expect(screen.getByText("Modified outside Codex")).toBeTruthy();
    expect(screen.getByText("notes/locked.md")).toBeTruthy();
    expect(screen.getByText("File locked")).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: /Retry pending/i }),
    );
    expect(mockMirror.drainNow).toHaveBeenCalledWith("vault-1");

    const dismissButtons = screen.getAllByRole("button", { name: /Dismiss/i });
    expect(dismissButtons).toHaveLength(2);
    await fireEvent.click(dismissButtons[0]);
    expect(mockMirror.dismissIssue).toHaveBeenCalledWith(
      "vault-1",
      "characters/hero.md",
    );
  });
});
