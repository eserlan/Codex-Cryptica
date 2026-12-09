/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isInitialized: true,
    isGuest: false,
    allEntities: [{ id: "e1" }],
    vaultName: "My World",
    activeVaultId: "vault-1" as string | null,
    status: "idle",
    errorMessage: "",
    failedFiles: [],
    hasFolderHandle: false,
    isDirty: false,
    loadPhase: "idle",
    syncStats: { total: 0, progress: 0 },
    createEntity: vi.fn(async () => "new-id"),
    saveToFolder: vi.fn(async () => {}),
    getActiveFolderHandle: vi.fn(async () => null),
    getActiveVaultHandle: vi.fn(async () => null),
    folderMirror: undefined as any,
  },
}));

const mockEntityTemplateStore = vi.hoisted(() => ({
  loaded: true,
  templatesFor: vi.fn(() => [
    {
      id: "tmpl-char-default",
      name: "Default Character",
      entityType: "character",
    },
    {
      id: "tmpl-char-operative",
      name: "Syndicate Operative",
      entityType: "character",
    },
  ]),
  effectiveDefaultFor: vi.fn(() => "tmpl-char-default"),
}));

vi.mock("#lib/stores/entity-templates/entity-template-store.svelte.js", () => ({
  entityTemplateStore: mockEntityTemplateStore,
}));

const profile = vi.hoisted(() => ({ isTalesOfTheValiant: false }));

vi.mock("#lib/stores/system-profile.svelte.js", () => ({
  systemProfileStore: {
    get isTalesOfTheValiant() {
      return profile.isTalesOfTheValiant;
    },
  },
}));

vi.mock("#lib/stores/categories.svelte.js", () => ({
  categories: { list: [{ id: "character", label: "Character" }] },
}));

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: {
    jargon: { vault: "World", entity: "Entity" },
    worldThemeId: "fantasy",
    resolveJargon: (key: string) => key,
  },
}));

vi.mock("#lib/services/demo.js", () => ({
  demoService: {
    startDemo: vi.fn(),
    exitDemo: vi.fn(),
    convertToWorld: vi.fn(),
  },
}));

vi.mock("#lib/cloud-bridge/p2p/guest-service.js", () => ({
  p2pGuestService: { leaveSession: vi.fn() },
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));
vi.mock("$app/navigation", () => ({ goto: vi.fn() }));

vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: {
    isDemoMode: false,
    isGuestMode: false,
    guestUsername: null as string | null,
  },
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { notify: vi.fn() },
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    pendingCreateEntity: false,
    pendingCreateDate: null,
    showVaultSwitcher: false,
    openVaultSwitcher: vi.fn(),
    openSettings: vi.fn(),
    openGeneratorWorkflow: vi.fn(),
    openStatBlockImport: vi.fn(),
    openShare: vi.fn(),
  },
}));

vi.mock("#lib/stores/ui/layout-ui.svelte.js", () => ({
  layoutUIStore: { isMobile: false },
}));

vi.mock("#lib/stores/online.svelte.js", () => ({
  onlineStatus: { current: true },
}));

vi.mock("#lib/stores/ui/navigation.js", () => ({
  openImportWindow: vi.fn(),
}));

vi.mock("#lib/services/EntityTemplateService.svelte.js", () => ({
  entityTemplateService: {
    resolveTemplate: vi.fn(async () => ""),
    extractSummary: vi.fn(() => ""),
  },
}));

vi.mock("#lib/stores/proposer.svelte.js", () => ({
  proposerStore: { draftEntity: null, clearDraftEntity: vi.fn() },
}));

import VaultControls from "./VaultControls.svelte";
import { vault } from "#lib/stores/vault.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { guidedModeStore } from "#lib/stores/ui/guided-mode.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

describe("VaultControls", () => {
  beforeEach(() => {
    guidedModeStore.setGuidedMode(true);
    modalUIStore.pendingCreateEntity = false;
    vault.status = "idle";
    vault.errorMessage = "";
    sessionModeStore.isDemoMode = false;
  });

  it("hides the vault-actions/save cluster in Guided Mode", () => {
    render(VaultControls);

    expect(screen.queryByTestId("vault-actions-menu-button")).toBeNull();
    // The vault switcher stays available for navigation.
    expect(
      screen.getByRole("button", { name: "Switch Vault: My World" }),
    ).toBeTruthy();
  });

  it("shows the grouped vault actions in Full Toolbox mode", () => {
    guidedModeStore.setGuidedMode(false);
    render(VaultControls);

    expect(screen.getByTestId("vault-actions-menu-button")).toBeTruthy();
  });

  it("uses the appearance-owned danger surface for vault load errors", () => {
    vault.status = "error";
    vault.errorMessage = "Vault could not be loaded";
    render(VaultControls);

    const error = screen.getByText("Vault could not be loaded");
    expect(error.className).toContain("bg-chrome-danger/15");
    expect(error.className).not.toContain("bg-theme-danger");
  });

  it("keeps the Demo conversion action secondary in the header", () => {
    sessionModeStore.isDemoMode = true;
    render(VaultControls);

    const makeThisMine = screen.getByRole("button", {
      name: "Make this my Vault",
    });
    expect(makeThisMine.className).toContain("border");
    expect(makeThisMine.className).toContain("text-chrome-accent");
    expect(makeThisMine.className).not.toContain("bg-chrome-accent");
  });

  it("no longer exposes the redundant generator button in the header (superseded by sidebar and footer)", () => {
    guidedModeStore.setGuidedMode(false);
    render(VaultControls);

    expect(screen.queryByTestId("open-generator-button")).toBeNull();
  });

  it("no longer exposes the standalone NEW ENTITY toggle (superseded by header + Create)", () => {
    guidedModeStore.setGuidedMode(false);
    render(VaultControls);

    expect(screen.queryByTestId("new-entity-button")).toBeNull();
  });

  it("renders template archetype selector when multiple templates exist for new entity type", () => {
    guidedModeStore.setGuidedMode(false);
    modalUIStore.pendingCreateEntity = true;
    render(VaultControls);

    const templateSelect = screen.getByTestId(
      "new-entity-template-select",
    ) as HTMLSelectElement;
    expect(templateSelect).toBeTruthy();
    expect(templateSelect.value).toBe("tmpl-char-default");
  });

  it("passes selected templateId to entityTemplateService.resolveTemplate on entity creation", async () => {
    const { entityTemplateService } =
      await import("#lib/services/EntityTemplateService.svelte.js");
    guidedModeStore.setGuidedMode(false);
    modalUIStore.pendingCreateEntity = true;
    render(VaultControls);

    const titleInput = screen.getByTestId("new-entity-title-input");
    await fireEvent.input(titleInput, { target: { value: "Bob Operative" } });

    const templateSelect = screen.getByTestId("new-entity-template-select");
    await fireEvent.change(templateSelect, {
      target: { value: "tmpl-char-operative" },
    });

    const form = titleInput.closest("form")!;
    await fireEvent.submit(form);

    expect(entityTemplateService.resolveTemplate).toHaveBeenCalledWith(
      "character",
      "fantasy",
      null,
      { templateId: "tmpl-char-operative" },
    );
  });
});

describe("VaultControls: stat block import entry point", () => {
  beforeEach(() => {
    guidedModeStore.setGuidedMode(false);
    profile.isTalesOfTheValiant = false;
  });

  it("offers FROM STAT BLOCK in a ToV vault and opens the import", async () => {
    profile.isTalesOfTheValiant = true;
    modalUIStore.pendingCreateEntity = true;
    render(VaultControls);
    await fireEvent.click(screen.getByTestId("new-entity-from-stat-block"));
    expect(modalUIStore.openStatBlockImport).toHaveBeenCalledWith({});
  });

  it("does not offer FROM STAT BLOCK in other vaults", () => {
    modalUIStore.pendingCreateEntity = true;
    render(VaultControls);
    expect(screen.queryByTestId("new-entity-from-stat-block")).toBeNull();
  });

  it("keeps inline create form actions secondary so header Create remains the sole filled primary button (#5526)", () => {
    profile.isTalesOfTheValiant = true;
    modalUIStore.pendingCreateEntity = true;
    const { container } = render(VaultControls);
    expect(container.querySelectorAll("button.bg-chrome-accent")).toHaveLength(
      0,
    );
    expect(container.querySelectorAll("button.bg-theme-primary")).toHaveLength(
      0,
    );
    expect(
      screen.getByTestId("new-entity-from-stat-block").className.split(/\s+/),
    ).toContain("text-chrome-accent");
    expect(
      screen.getByRole("button", { name: "ADD" }).className.split(/\s+/),
    ).toContain("text-chrome-accent");
  });

  it.each([
    ["a GM", false, false, null, true],
    ["a published visitor", true, true, null, true],
    ["a live player", true, true, "Rin", false],
  ])(
    "decides Switch Vault visibility for %s (#5519)",
    async (_who, isGuestVault, guestMode, username, shown) => {
      const { vault } = await import("#lib/stores/vault.svelte.js");
      const { sessionModeStore } =
        await import("#lib/stores/ui/session-mode.svelte.js");
      const origGuest = vault.isGuest;
      const origName = vault.vaultName;
      (vault as any).isGuest = isGuestVault;
      (vault as any).vaultName = isGuestVault ? "Guest Vault" : "My World";
      sessionModeStore.isGuestMode = guestMode;
      sessionModeStore.guestUsername = username;

      try {
        render(VaultControls, { props: { orientation: "vertical" } });
        expect(screen.queryByTestId("open-vault-button") !== null).toBe(shown);
        if (isGuestVault) {
          expect(screen.getByTestId("exit-guest-mode-button")).toBeTruthy();
        }
      } finally {
        (vault as any).isGuest = origGuest;
        (vault as any).vaultName = origName;
        sessionModeStore.isGuestMode = false;
        sessionModeStore.guestUsername = null;
      }
    },
  );
});

describe("VaultControls: write-through mirror indicator states", () => {
  beforeEach(() => {
    guidedModeStore.setGuidedMode(false);
    vault.status = "idle";
    (vault as any).folderMirror = undefined;
  });

  it("shows GRANT ACCESS calling folderMirror.grantAccess when permission_required", async () => {
    const grantAccess = vi.fn(async () => true);
    (vault as any).folderMirror = {
      state: "permission_required",
      autoMirrorEnabled: true,
      pendingCount: 2,
      conflicts: [],
      errors: [],
      grantAccess,
    };

    render(VaultControls);
    const btn = screen.getByTestId("grant-access-button");
    await fireEvent.click(btn);
    expect(grantAccess).toHaveBeenCalledWith("vault-1");
  });

  it("shows MIRROR PAUSED on conflict_or_error and jumps directly to local-folder-mirror settings", async () => {
    (vault as any).folderMirror = {
      state: "conflict_or_error",
      autoMirrorEnabled: true,
      pendingCount: 0,
      conflicts: [{ filePath: "hero.md" }],
      errors: [],
    };

    render(VaultControls);
    const btn = screen.getByTestId("mirror-conflict-button");
    await fireEvent.click(btn);
    expect(modalUIStore.openSettings).toHaveBeenCalledWith(
      "vault",
      "local-folder-mirror",
    );
  });

  it("shows pending and up_to_date indicators when auto-mirror is active", () => {
    (vault as any).folderMirror = {
      state: "pending",
      autoMirrorEnabled: true,
      pendingCount: 3,
      conflicts: [],
      errors: [],
    };
    const { unmount } = render(VaultControls);
    expect(screen.getByTestId("mirror-pending-indicator")).toBeTruthy();
    unmount();

    (vault as any).folderMirror = {
      state: "up_to_date",
      autoMirrorEnabled: true,
      pendingCount: 0,
      conflicts: [],
      errors: [],
    };
    render(VaultControls);
    expect(screen.getByTestId("mirror-up-to-date-indicator")).toBeTruthy();
  });
});
