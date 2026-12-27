/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
vi.mock("./ChatBridgeSettings.svelte", () => ({ default: () => ({}) }));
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
    ["a GM", false, null],
    ["a published visitor", true, null],
  ])(
    "keeps moved links reachable and shows all settings tabs for %s",
    (_who, guestMode, username) => {
      sessionModeStoreMock.isGuestMode = guestMode;
      sessionModeStoreMock.guestUsername = username;
      render(SettingsModal);

      // All tabs remain reachable for GMs and published visitors.
      for (const tabName of [
        "Vault",
        "AI",
        "Schema",
        "Templates",
        "Theme",
        "Publishing",
        "Help",
        "About",
      ]) {
        expect(screen.getByRole("tab", { name: tabName })).toBeTruthy();
      }

      // Same-tab links stay reachable for GMs and published visitors.
      for (const [name, href] of [
        ["Generators", "/generators"],
        ["Explore", "/explore"],
      ] as const) {
        const link = screen.getByRole("link", { name });
        expect(link.getAttribute("href")).toBe(href);
      }

      // New-tab links stay reachable for GMs and published visitors.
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

  it("shows only the Help tab and panel for a live player (#5519)", () => {
    modalUIStoreMock.activeSettingsTab = "vault";
    sessionModeStoreMock.isGuestMode = true;
    sessionModeStoreMock.guestUsername = "Rin";
    render(SettingsModal);

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(1);
    expect(tabs[0].getAttribute("aria-label")).toBe("Help");
    expect(screen.getByRole("tabpanel").id).toBe("settings-panel-help");
    expect(screen.queryByRole("tab", { name: "Vault" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Publishing" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Templates" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "About" })).toBeNull();
  });
});

describe("SettingsModal phone tab row", () => {
  const original = Element.prototype.scrollIntoView;

  beforeEach(() => {
    modalUIStoreMock.showSettings = true;
    modalUIStoreMock.activeSettingsTab = "about";
    sessionModeStoreMock.isGuestMode = false;
    sessionModeStoreMock.guestUsername = null;
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = original;
  });

  it("scrolls the open tab into view", () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    render(SettingsModal);

    expect(scrolled).toEqual(["settings-tab-about"]);
  });

  it("still opens where scrollIntoView is unavailable", () => {
    Element.prototype.scrollIntoView = undefined as unknown as typeof original;
    render(SettingsModal);

    expect(
      screen.getByRole("tab", { name: "About" }).getAttribute("aria-selected"),
    ).toBe("true");
  });
});
