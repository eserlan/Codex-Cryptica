import { beforeEach, describe, expect, it, vi } from "vitest";
import { goToFrontPage, openFrontPage } from "./app-header-actions";
import { goto } from "$app/navigation";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { guestVault } from "#lib/stores/guest-vault.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

const mocks = vi.hoisted(() => ({
  closeSidebar: vi.fn(),
  closeZenMode: vi.fn(),
  toggleWelcomeScreen: vi.fn(),
  restoreWorldPage: vi.fn(),
  openLightbox: vi.fn(),
  closeLightbox: vi.fn(),
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    selectedEntityId: "entity-1",
  },
}));

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));
vi.mock("$app/paths", () => ({
  resolve: (route: string, params?: Record<string, string>) =>
    route
      .replace(/\/\([^)]+\)/g, "")
      .replace(/\[(\w+)\]/g, (_, key) => params?.[key] ?? "") || "/",
}));

describe("goToFrontPage", () => {
  beforeEach(() => {
    vi.mocked(goto).mockClear();
    sessionModeStore.isGuestMode = false;
    guestVault.publishId = null;
    modalUIStore.closeZenMode = vi.fn();
    layoutUIStore.closeSidebar = vi.fn();
    onboardingStore.toggleWelcomeScreen = vi.fn();
    onboardingStore.restoreWorldPage = vi.fn();
  });

  it("goes to the front page", () => {
    goToFrontPage();

    expect(onboardingStore.toggleWelcomeScreen).toHaveBeenCalledWith(true);
    expect(goto).toHaveBeenCalledWith("/");
  });

  it("keeps a published-world visitor on that world's page", () => {
    sessionModeStore.isGuestMode = true;
    guestVault.publishId = "pub-1";

    goToFrontPage();

    expect(onboardingStore.toggleWelcomeScreen).not.toHaveBeenCalled();
    expect(goto).toHaveBeenCalledWith("/guest/pub-1");
    sessionModeStore.isGuestMode = false;
    guestVault.publishId = null;
  });
});

describe("openFrontPage", () => {
  beforeEach(() => {
    onboardingStore.dismissedLandingPage = false;
    mocks.closeSidebar.mockClear();
    mocks.closeZenMode.mockClear();
    mocks.toggleWelcomeScreen.mockClear();
    mocks.restoreWorldPage.mockClear();
    layoutUIStore.closeSidebar = mocks.closeSidebar;
    modalUIStore.closeZenMode = mocks.closeZenMode;
    onboardingStore.toggleWelcomeScreen = mocks.toggleWelcomeScreen;
    onboardingStore.restoreWorldPage = mocks.restoreWorldPage;
    vault.selectedEntityId = "entity-1";
  });

  it("restores and persists the front page overlay", () => {
    openFrontPage();

    expect(layoutUIStore.closeSidebar).toHaveBeenCalled();
    expect(modalUIStore.closeZenMode).toHaveBeenCalled();
    expect(onboardingStore.toggleWelcomeScreen).toHaveBeenCalledWith(true);
    expect(onboardingStore.dismissedLandingPage).toBe(true);
    expect(onboardingStore.restoreWorldPage).toHaveBeenCalled();
    expect(vault.selectedEntityId).toBe(null);
  });
});
