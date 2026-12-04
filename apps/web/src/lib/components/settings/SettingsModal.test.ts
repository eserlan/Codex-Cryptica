/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import SettingsModal from "./SettingsModal.svelte";

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: { isInitialized: true, allEntities: [] },
}));
vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    showSettings: true,
    activeSettingsTab: "vault",
    isImporting: false,
  },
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
