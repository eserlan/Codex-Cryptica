/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SettingsModal from "./SettingsModal.svelte";

const { modalUIStoreMock, sessionModeStoreMock } = vi.hoisted(() => ({
  modalUIStoreMock: {
    showSettings: true,
    activeSettingsTab: "vault",
    isImporting: false,
  },
  sessionModeStoreMock: {
    isGuestMode: false,
    guestUsername: null as string | null,
  },
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: { isInitialized: true, allEntities: [] },
}));
vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: modalUIStoreMock,
}));
vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: sessionModeStoreMock,
}));
vi.mock("#lib/config/index.js", () => ({
  VERSION: "1.0.0",
  CODENAME: "Codex",
  PATREON_URL: "https://patreon.com/codexcryptica",
}));
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {},
}));
vi.mock("#lib/stores/ui/connection-mode.svelte.js", () => ({
  connectionModeStore: {},
}));
vi.mock("#lib/stores/ui/discovery-policy.svelte.js", () => ({
  discoveryPolicyStore: {},
}));
vi.mock("#lib/stores/ui/onboarding.svelte.js", () => ({
  onboardingStore: {},
}));
vi.mock("#lib/stores/ui/navigation.js", () => ({ openImportWindow: vi.fn() }));
vi.mock("#lib/utils/base-path.js", () => ({ basePath: () => "" }));

// The tabs have their own tests.
vi.mock("./AISettings.svelte", () => ({ default: () => ({}) }));
vi.mock("../timeline/EraEditor.svelte", () => ({ default: () => ({}) }));
vi.mock("./ThemeSelector.svelte", () => ({ default: () => ({}) }));
vi.mock("./CategorySettings.svelte", () => ({ default: () => ({}) }));
vi.mock("./LabelSettings.svelte", () => ({ default: () => ({}) }));
vi.mock("./TemplatesTab.svelte", () => ({ default: () => ({}) }));
vi.mock("../help/HelpTab.svelte", () => ({ default: () => ({}) }));
vi.mock("./VaultSettings.svelte", () => ({ default: () => ({}) }));
vi.mock("./PublishingSettings.svelte", () => ({ default: () => ({}) }));

describe("SettingsModal Vault tab (#5523)", () => {
  it("leaves the Active Archive block to the vault settings", () => {
    render(SettingsModal);

    expect(screen.getByTestId("settings-modal")).toBeTruthy();
    expect(screen.getByText("Archive Importer")).toBeTruthy();
    expect(screen.queryByText("Active Archive")).toBeNull();
    expect(screen.queryByText(/OPFS/)).toBeNull();
  });

  it("does not fade the version line below readable contrast", () => {
    render(SettingsModal);

    expect(screen.getByText(/Version .* Build/).className).not.toMatch(
      /text-chrome-muted\/\d/,
    );
  });
});

describe("SettingsModal moved footer links (#5527, #5513)", () => {
  beforeEach(() => {
    modalUIStoreMock.showSettings = true;
    modalUIStoreMock.activeSettingsTab = "about";
    sessionModeStoreMock.isGuestMode = false;
    sessionModeStoreMock.guestUsername = null;
  });

  it.each([
    ["a GM", false, null, true],
    ["a published visitor", true, null, true],
    ["a live player", true, "Rin", false],
  ])(
    "keeps moved links reachable and enforces same-tab rules for %s",
    (_who, guestMode, username, sameTabShown) => {
      sessionModeStoreMock.isGuestMode = guestMode;
      sessionModeStoreMock.guestUsername = username;
      render(SettingsModal);

      // Help tab is always reachable in Settings.
      expect(screen.getByRole("tab", { name: "Help" })).toBeTruthy();

      // Same-tab links are hidden for live players (#5513).
      for (const [name, href] of [
        ["Generators", "/generators"],
        ["Explore", "/explore"],
      ] as const) {
        const link = screen.queryByRole("link", { name });
        expect(link !== null, name).toBe(sameTabShown);
        if (sameTabShown) {
          expect(link?.getAttribute("href")).toBe(href);
        }
      }

      // New-tab links stay reachable for everyone.
      for (const [name, href] of [
        ["Support on Patreon", "https://patreon.com/codexcryptica"],
        ["Privacy Policy", "/privacy"],
        ["Terms of Service", "/terms"],
      ] as const) {
        const link = screen.getByRole("link", { name });
        expect(link.getAttribute("href")).toBe(href);
        expect(link.getAttribute("target")).toBe("_blank");
      }
    },
  );
});
