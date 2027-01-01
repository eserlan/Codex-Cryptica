/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { preloadCode } from "$app/navigation";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as sessionBootstrap from "#lib/services/ai/session-bootstrap.js";
import * as turnstileService from "#lib/services/publishing/turnstile.js";
import * as capacitorBridgeModule from "#lib/services/mobile/capacitor-bridge.js";

const {
  quickNoteScratchpadMock,
  setVaultSessionActiveMock,
  mockProposerStore,
  releasesMockState,
  soloBarMockState,
  randomMockState,
} = vi.hoisted(() => ({
  quickNoteScratchpadMock: vi.fn(() => ({
    $$render: () => "",
  })),
  setVaultSessionActiveMock: vi.fn(),
  mockProposerStore: {
    analyzeEntityById: vi.fn(),
    analyzeAndApplyEntityById: vi.fn(),
    handleManualRemoval: vi.fn().mockResolvedValue(undefined),
  },
  releasesMockState: {
    entries: [{ version: "0.39.0" }] as Array<{ version?: string }>,
    shouldThrow: false,
    reads: 0,
  },
  soloBarMockState: {
    shouldThrow: false,
    reads: 0,
  },
  randomMockState: {
    shouldThrow: false,
    reads: 0,
    ensureLoaded: vi.fn().mockResolvedValue(undefined),
    gate: null as Promise<void> | null,
  },
}));

vi.mock("$app/environment", () => ({ browser: true }));
vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
  match: async (path: string) =>
    path.endsWith("/canvas")
      ? { id: "/(app)/canvas", params: {} }
      : path.endsWith("/map")
        ? { id: "/(app)/map", params: {} }
        : null,
}));
vi.mock("$app/state", () => ({
  page: {
    url: new URL("http://localhost/"),
  },
}));
vi.mock("$app/navigation", () => ({
  preloadCode: vi.fn().mockResolvedValue(undefined),
  beforeNavigate: vi.fn(),
}));
vi.mock("#lib/services/ai/session-bootstrap.js", () => ({
  initAiSession: vi.fn().mockResolvedValue(undefined),
  getAiSessionToken: vi.fn().mockResolvedValue(null),
}));
vi.mock("#lib/components/layout/AppHeader.svelte", () => ({
  default: function AppHeaderMock() {
    return { $$render: () => "<div data-testid='app-header'></div>" };
  },
}));
vi.mock("#lib/components/onboarding/OnboardingHost.svelte", () => ({
  default: function OnboardingHostMock() {
    return { $$render: () => "" };
  },
}));
vi.mock("#lib/components/layout/NotificationToast.svelte", async () => ({
  default: (await import("#lib/components/modals/__tests__/ModalStub.svelte"))
    .default,
}));
vi.mock("#lib/components/layout/FatalErrorOverlay.svelte", () => ({
  default: function FatalErrorOverlayMock() {
    return { $$render: () => "" };
  },
}));
vi.mock("#lib/components/layout/ActivityBar.svelte", () => ({
  default: function ActivityBarMock() {
    return { $$render: () => "<div data-testid='activity-bar'></div>" };
  },
}));
vi.mock("#lib/components/solo/SoloSessionBar.svelte", async () => {
  const mod = await import("./__tests__/SoloSessionBarStub.svelte");
  return {
    get default() {
      soloBarMockState.reads += 1;
      if (soloBarMockState.shouldThrow) {
        throw new Error("SoloSessionBar chunk failed");
      }
      return mod.default;
    },
  };
});
vi.mock("#lib/components/layout/SidebarPanelHost.svelte", () => ({
  default: function SidebarPanelHostMock() {
    return { $$render: () => "<div data-testid='sidebar-host'></div>" };
  },
}));
vi.mock("#lib/components/layout/MobileDemoBanner.svelte", () => ({
  default: function MobileDemoBannerMock() {
    return { $$render: () => "" };
  },
}));
vi.mock("#lib/components/modals/GlobalModalProvider.svelte", () => ({
  default: function GlobalModalProviderMock() {
    return {
      $$render: () => "<div data-testid='global-modal-provider'></div>",
    };
  },
}));
vi.mock("#lib/components/vtt/GuestSessionBootstrap.svelte", () => ({
  default: function GuestSessionBootstrapMock() {
    return { $$render: () => "" };
  },
}));
vi.mock("#lib/components/quicknote/QuickNoteScratchpad.svelte", () => ({
  default: quickNoteScratchpadMock,
}));
vi.mock("#lib/components/layout/EntityExplorerWorkspace.svelte", async () => {
  const mod = await import("./__tests__/EntityExplorerWorkspaceStub.svelte");
  return { default: mod.default };
});
vi.mock("#lib/stores/help.svelte.js", () => ({
  helpStore: {
    init: vi.fn(),
    isInitialized: false,
    hasSeen: vi.fn(() => true),
    activeTour: null,
    openHelpToArticle: vi.fn(),
    startTour: vi.fn(),
  },
}));
vi.mock("#lib/stores/search.svelte.js", () => ({
  searchStore: { isOpen: false },
}));
vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isInitialized: true,
    activeVaultId: "v1",
    selectedEntityId: null,
    entities: {},
    allEntities: [],
    status: "idle",
  },
}));
vi.mock("#lib/stores/vault-registry.svelte.js", () => ({
  vaultRegistry: { activeVaultId: null as string | null },
}));
vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: {
    init: vi.fn().mockResolvedValue(undefined),
    currentThemeId: "workspace",
    hasSavedThemeForVault: vi.fn(async () => true),
  },
}));
vi.mock("#lib/stores/categories.svelte.js", () => ({
  categories: {},
}));
vi.mock("#lib/stores/quicknote.svelte.js", () => ({
  quickNoteStore: {},
}));
vi.mock("@codex/events", () => ({
  // The Shelf subscribes to this bus on mount, so the stub needs the two
  // methods it actually calls rather than being a bare object.
  appEventBus: {
    subscribe: () => () => {},
    emit: () => {},
  },
  CrossTabBroadcaster: class {
    destroy() {}
  },
}));
vi.mock("#lib/services/demo.js", () => ({
  demoService: {
    startDemo: vi.fn(),
  },
}));
vi.mock("#lib/app/onboarding/onboarding-funnel-init.js", () => ({
  initOnboardingFunnel: vi.fn(),
}));
vi.mock("@codex/gdrive-sync", () => ({
  initGDriveSync: vi.fn(),
  configureGDriveSync: vi.fn(),
}));
vi.mock("#lib/stores/proposer.svelte.js", () => ({
  proposerStore: mockProposerStore,
}));
vi.mock("#lib/cloud-bridge/p2p/guest-bootstrap.js", () => ({}));
vi.mock("#lib/config/help-content.js", () => ({
  HELP_ARTICLES: [{ id: "family-tree" }],
}));
vi.mock("#lib/config/index.js", () => ({
  VERSION: "0.0.0",
  PATREON_URL: "https://patreon.com/codexcryptica",
  DISCORD_URL: "https://discord.gg/codexcryptica",
}));
vi.mock("#lib/content/changelog/releases.json", () => ({
  get default() {
    releasesMockState.reads += 1;
    if (releasesMockState.shouldThrow) {
      throw new Error("releases chunk failed");
    }
    return releasesMockState.entries;
  },
}));
vi.mock("schema", async (importOriginal) => {
  const actual = await importOriginal<typeof import("schema")>();
  return {
    ...actual,
    THEMES: {},
    isEntityVisible: vi.fn(),
    DEFAULT_ITEM_TABLE_COLUMNS: [],
  };
});
vi.mock("#lib/app/init/app-init.js", () => ({
  bootSystem: vi.fn(() => true),
  initializeGlobalListeners: vi.fn(() => () => {}),
  setupWindowGlobals: vi.fn(),
  registerServiceWorker: vi.fn(() => ({
    setVaultSessionActive: setVaultSessionActiveMock,
    destroy: vi.fn(),
  })),
}));
vi.mock("#lib/hooks/useGlobalShortcuts.svelte.js", () => ({
  useGlobalShortcuts: vi.fn(() => vi.fn()),
}));
vi.mock("#lib/stores/ui/onboarding.svelte.js", () => ({
  onboardingStore: {
    showChangelog: false,
    isLandingPageVisible: false,
    dismissedLandingPage: true,
    dismissedWorldPage: true,
    skipWelcomeScreen: true,
    lastSeenVersion: "0.0.0",
    goalInvitation: null,
    firstRunGuidanceActive: false,
    markVersionAsSeen: vi.fn(),
  },
}));
vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: {
    isGuestMode: false,
    isDemoMode: false,
    wasConverted: false,
    sharedMode: false,
  },
}));
vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    isAnyModalOpen: false,
    vaultThemePrompt: { open: false, vaultId: null },
    showVaultSwitcher: false,
    showZenMode: false,
    pendingCreateEntity: false,
    showMobileCreateSheet: false,
    closeZenMode: vi.fn(),
    openVaultThemePrompt: vi.fn(),
    openShare: vi.fn(),
    lightbox: { show: false },
  },
}));
vi.mock("#lib/stores/ui/vault-theme-prompt.svelte.js", () => ({
  vaultThemePromptStore: {
    startTracking: vi.fn(),
    pauseTracking: vi.fn(),
    stopTracking: vi.fn(),
    shouldAutoPrompt: vi.fn(() => false),
  },
}));
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {
    confirmationDialog: { open: false },
    notify: vi.fn(),
  },
}));
vi.mock("#lib/stores/ui/discovery-policy.svelte.js", () => ({
  discoveryPolicyStore: {},
}));
vi.mock("#lib/stores/ui/connection-mode.svelte.js", () => ({
  connectionModeStore: {},
}));
vi.mock("#lib/stores/ui/explorer-ui.svelte.js", () => ({
  explorerUIStore: {},
}));
vi.mock("#lib/stores/world.svelte.js", () => ({
  worldStore: {},
}));
vi.mock("#lib/stores/canvas-registry.svelte.js", () => ({
  canvasRegistry: {},
}));
vi.mock("#lib/stores/graph.svelte.js", () => ({
  graph: {},
}));
vi.mock("#lib/stores/oracle.svelte.js", () => ({
  oracle: {
    init: vi.fn(),
    undo: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock("#lib/features/random/index.js", () => ({
  get ensureRandomSourcesLoaded() {
    randomMockState.reads += 1;
    if (randomMockState.shouldThrow) {
      throw new Error("random sources chunk failed");
    }
    return randomMockState.ensureLoaded;
  },
}));
vi.mock("#lib/stores/calendar.svelte.js", () => ({
  calendarStore: {},
}));

import { flushSync } from "svelte";
import LayoutHeader from "./LayoutHeader.svelte";
import {
  registerServiceWorker,
  initializeGlobalListeners,
  bootSystem,
} from "#lib/app/init/app-init.js";
import { useGlobalShortcuts } from "#lib/hooks/useGlobalShortcuts.svelte.js";
import { oracleShell } from "#lib/stores/oracle/shell-facade.svelte.js";
import { oracle } from "#lib/stores/oracle.svelte.js";
import { searchStore } from "#lib/stores/search.svelte.js";
import LayoutTestHost from "./__tests__/LayoutTestHost.svelte";
import SoloSessionBarStub from "./__tests__/SoloSessionBarStub.svelte";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
import { helpStore } from "#lib/stores/help.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { themeStore } from "#lib/stores/theme.svelte.js";
import { vaultThemePromptStore } from "#lib/stores/ui/vault-theme-prompt.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { soloPlayState } from "#lib/stores/ui/solo-play-state.svelte.js";
import { page } from "$app/state";
import {
  hasConnectionProposer,
  setConnectionProposer,
} from "#lib/stores/oracle/hooks.js";
import { vaultEventBus } from "#lib/stores/vault/events.svelte.js";

describe("+layout.svelte", () => {
  beforeAll(() => {
    if (!Element.prototype.animate) {
      Element.prototype.animate = vi.fn().mockReturnValue({
        finished: Promise.resolve(),
        cancel: vi.fn(),
      }) as any;
    }
    if (!(globalThis as any).requestIdleCallback) {
      (globalThis as any).requestIdleCallback = (cb: () => void) => {
        cb();
        return 1;
      };
    }
    if (!(globalThis as any).ResizeObserver) {
      (globalThis as any).ResizeObserver = class {
        observe() {}
        disconnect() {}
      };
    }
  });

  beforeEach(() => {
    oracleShell.resetForTests();
    vi.mocked(oracle.undo).mockClear();
    setConnectionProposer(null);
    mockProposerStore.handleManualRemoval.mockClear();
    releasesMockState.entries = [{ version: "0.39.0" }];
    releasesMockState.shouldThrow = false;
    releasesMockState.reads = 0;
    soloBarMockState.shouldThrow = false;
    soloBarMockState.reads = 0;
    randomMockState.shouldThrow = false;
    randomMockState.reads = 0;
    randomMockState.ensureLoaded.mockClear();
    randomMockState.ensureLoaded.mockResolvedValue(undefined);
    soloPlayState.setLiveActiveReader(null);
    (vaultRegistry as any).activeVaultId = null;
    localStorage.clear();
    soloPlayState.refresh();
    layoutUIStore.leftSidebarOpen = false;
    layoutUIStore.activeSidebarTool = "none";
    layoutUIStore.isWideViewport = false;
    layoutUIStore.focusedEntityId = null;
    (vault as any).activeVaultId = "v1";
    (vault as any).allEntities = [];
    helpStore.activeTour = null;
    helpStore.isInitialized = false;
    page.url = new URL("http://localhost/") as typeof page.url;
    vi.mocked(helpStore.hasSeen).mockReturnValue(true);
    (onboardingStore as any).isLandingPageVisible = false;
    onboardingStore.dismissedWorldPage = true;
    onboardingStore.showChangelog = false;
    onboardingStore.lastSeenVersion = "0.0.0";
    vi.mocked(onboardingStore.markVersionAsSeen).mockClear();
    onboardingStore.goalInvitation = null;
    onboardingStore.firstRunGuidanceActive = false;
    sessionModeStore.isGuestMode = false;
    sessionModeStore.isDemoMode = false;
    sessionModeStore.sharedMode = false;
    (modalUIStore as any).isAnyModalOpen = false;
    modalUIStore.showVaultSwitcher = false;
    vi.mocked(modalUIStore.openVaultThemePrompt).mockClear();
    vi.mocked(themeStore.hasSavedThemeForVault).mockClear();
    vi.mocked(themeStore.hasSavedThemeForVault).mockResolvedValue(true);
    vi.mocked(vaultThemePromptStore.shouldAutoPrompt).mockClear();
    vi.mocked(vaultThemePromptStore.shouldAutoPrompt).mockReturnValue(false);
    searchStore.isOpen = false;
    quickNoteScratchpadMock.mockClear();
    setVaultSessionActiveMock.mockClear();
  });

  it("activates offline shell caching only for an open local vault route", async () => {
    render(LayoutTestHost);

    await waitFor(() => {
      expect(setVaultSessionActiveMock).toHaveBeenCalledWith(true);
    });
  });

  it("does not preload map or canvas chunks before a vault session exists", async () => {
    (vault as any).activeVaultId = null;
    vi.mocked(preloadCode).mockClear();
    render(LayoutTestHost);
    await tick();
    expect(preloadCode).not.toHaveBeenCalled();
  });

  it("keeps offline shell caching inactive on non-vault app routes", async () => {
    page.url = new URL("http://localhost/dice") as typeof page.url;

    render(LayoutTestHost);

    await waitFor(() => {
      expect(setVaultSessionActiveMock).toHaveBeenCalled();
    });
    expect(setVaultSessionActiveMock).not.toHaveBeenCalledWith(true);
    expect(setVaultSessionActiveMock).toHaveBeenLastCalledWith(false);
  });

  it("keeps route content mounted beneath the app shell", () => {
    render(LayoutTestHost);
    expect(screen.getByTestId("layout-children")).toBeTruthy();
  });

  it("does not mount an application footer in the standard application shell (#5527)", () => {
    render(LayoutTestHost);

    expect(screen.queryByTestId("app-footer")).toBeNull();
    expect(document.querySelector("footer")).toBeNull();
  });

  it("keeps the dice pop-out free of the application shell and global overlays", () => {
    page.url = new URL("http://localhost/dice") as typeof page.url;

    render(LayoutTestHost);

    expect(screen.queryByTestId("app-header")).toBeNull();
    expect(screen.queryByTestId("app-footer")).toBeNull();
    expect(screen.queryByTestId("global-modal-provider")).toBeNull();
    expect(quickNoteScratchpadMock).not.toHaveBeenCalled();
  });

  it("syncs --app-viewport-height from visualViewport instead of trusting 100dvh alone", () => {
    const listeners = new Map<string, () => void>();
    const originalVisualViewport = window.visualViewport;
    (window as any).visualViewport = {
      height: 742,
      addEventListener: (type: string, listener: () => void) =>
        listeners.set(type, listener),
      removeEventListener: (type: string) => listeners.delete(type),
    };

    try {
      const { unmount } = render(LayoutTestHost);

      expect(
        document.documentElement.style.getPropertyValue(
          "--app-viewport-height",
        ),
      ).toBe("742px");

      // Simulate the mobile browser's toolbar collapsing/expanding, changing
      // the actually-visible height without a full window resize.
      (window.visualViewport as any).height = 690;
      listeners.get("resize")?.();

      expect(
        document.documentElement.style.getPropertyValue(
          "--app-viewport-height",
        ),
      ).toBe("690px");

      unmount();
      expect(listeners.size).toBe(0);
    } finally {
      (window as any).visualViewport = originalVisualViewport;
      document.documentElement.style.removeProperty("--app-viewport-height");
    }
  });

  it("leaves --app-viewport-height alone when the browser has no visualViewport", () => {
    const originalVisualViewport = window.visualViewport;
    (window as any).visualViewport = undefined;
    document.documentElement.style.removeProperty("--app-viewport-height");

    try {
      const { unmount } = render(LayoutTestHost);

      expect(
        document.documentElement.style.getPropertyValue(
          "--app-viewport-height",
        ),
      ).toBe("");

      unmount();
    } finally {
      (window as any).visualViewport = originalVisualViewport;
      document.documentElement.style.removeProperty("--app-viewport-height");
    }
  });

  it("does not open the in-app Help modal for standalone Help hashes", async () => {
    vi.useFakeTimers();
    helpStore.isInitialized = true;
    page.url = new URL(
      "http://localhost/help#help/family-tree",
    ) as typeof page.url;

    render(LayoutTestHost);
    await tick();
    await vi.advanceTimersByTimeAsync(100);

    expect(helpStore.openHelpToArticle).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("opens known Help hashes from metadata without preloading article bodies", async () => {
    vi.useFakeTimers();
    vi.mocked(helpStore.openHelpToArticle).mockClear();
    helpStore.isInitialized = true;
    page.url = new URL(
      "http://localhost/world#help/family-tree",
    ) as typeof page.url;

    render(LayoutTestHost);
    await tick();
    await vi.advanceTimersByTimeAsync(100);

    expect(helpStore.openHelpToArticle).toHaveBeenCalledWith("family-tree");
    vi.useRealTimers();
  });

  it("mounts the QuickNote scratchpad outside guest mode", () => {
    render(LayoutTestHost);

    expect(quickNoteScratchpadMock).toHaveBeenCalledTimes(1);
  });

  it("does not mount the QuickNote scratchpad in guest mode", () => {
    sessionModeStore.isGuestMode = true;

    render(LayoutTestHost);

    expect(quickNoteScratchpadMock).not.toHaveBeenCalled();
  });

  it("shows the Explorer workspace overlay when the desktop workspace is eligible", async () => {
    layoutUIStore.leftSidebarOpen = true;
    layoutUIStore.activeSidebarTool = "explorer";
    layoutUIStore.isWideViewport = true;
    layoutUIStore.openEntityExplorerWorkspace("entity-1");

    render(LayoutTestHost);
    await tick();

    expect(screen.getByTestId("entity-explorer-workspace").textContent).toBe(
      "entity-1",
    );
    expect(screen.getByTestId("layout-children")).toBeTruthy();
  });

  it("hides the Explorer workspace overlay when Explorer closes or Oracle becomes active", async () => {
    layoutUIStore.leftSidebarOpen = true;
    layoutUIStore.activeSidebarTool = "explorer";
    layoutUIStore.isWideViewport = true;
    layoutUIStore.openEntityExplorerWorkspace("entity-1");

    render(LayoutTestHost);
    await tick();
    expect(screen.getByTestId("entity-explorer-workspace")).toBeTruthy();

    layoutUIStore.leftSidebarOpen = false;
    await tick();
    expect(screen.queryByTestId("entity-explorer-workspace")).toBeNull();

    layoutUIStore.leftSidebarOpen = true;
    layoutUIStore.activeSidebarTool = "oracle";
    await tick();
    expect(screen.queryByTestId("entity-explorer-workspace")).toBeNull();
  });

  it("shows or hides the overlay once as the viewport crosses the desktop threshold", async () => {
    layoutUIStore.leftSidebarOpen = true;
    layoutUIStore.activeSidebarTool = "explorer";
    layoutUIStore.openEntityExplorerWorkspace("entity-1");

    render(LayoutTestHost);
    await tick();
    expect(screen.queryByTestId("entity-explorer-workspace")).toBeNull();

    layoutUIStore.isWideViewport = true;
    await tick();
    expect(screen.getByTestId("entity-explorer-workspace")).toBeTruthy();

    layoutUIStore.isWideViewport = false;
    await tick();
    expect(screen.queryByTestId("entity-explorer-workspace")).toBeNull();
  });

  it("returns to route content instead of full-page focus when Explorer closes after opening the workspace reader", async () => {
    layoutUIStore.leftSidebarOpen = true;
    layoutUIStore.activeSidebarTool = "explorer";
    layoutUIStore.isWideViewport = true;
    layoutUIStore.openEntityExplorerWorkspace("entity-1");

    render(LayoutTestHost);
    await tick();
    expect(screen.getByTestId("entity-explorer-workspace")).toBeTruthy();

    layoutUIStore.closeSidebar();
    await tick();

    expect(screen.queryByTestId("entity-explorer-workspace")).toBeNull();
    expect(layoutUIStore.mainViewMode).toBe("visualization");
    expect(layoutUIStore.focusedEntityId).toBeNull();
    expect(screen.getByTestId("layout-children")).toBeTruthy();
  });

  it("marks route content inert while the Explorer workspace overlay is active", async () => {
    layoutUIStore.leftSidebarOpen = true;
    layoutUIStore.activeSidebarTool = "explorer";
    layoutUIStore.isWideViewport = true;
    layoutUIStore.openEntityExplorerWorkspace("entity-1");

    render(LayoutTestHost);
    await tick();

    const routeContent = screen.getByTestId("layout-route-content");
    expect(routeContent.getAttribute("aria-hidden")).toBe("true");
    expect((routeContent as HTMLElement & { inert?: boolean }).inert).toBe(
      true,
    );
  });

  it("does not prompt for vault theme before the user has created content", async () => {
    vi.mocked(themeStore.hasSavedThemeForVault).mockResolvedValue(false);

    render(LayoutTestHost);
    await tick();

    expect(themeStore.hasSavedThemeForVault).not.toHaveBeenCalled();
    expect(modalUIStore.openVaultThemePrompt).not.toHaveBeenCalled();
  });

  it("prompts for vault theme after onboarding and meaningful vault engagement when no saved theme exists", async () => {
    (vault as any).allEntities = [{ id: "entity-1", title: "First Entity" }];
    vi.mocked(vaultThemePromptStore.shouldAutoPrompt).mockReturnValue(true);
    vi.mocked(themeStore.hasSavedThemeForVault).mockResolvedValue(false);

    render(LayoutTestHost);

    await waitFor(() =>
      expect(modalUIStore.openVaultThemePrompt).toHaveBeenCalledWith("v1"),
    );
  });

  it("does not prompt when the delayed engagement threshold has not been reached", async () => {
    (vault as any).allEntities = [{ id: "entity-1", title: "First Entity" }];
    vi.mocked(vaultThemePromptStore.shouldAutoPrompt).mockReturnValue(false);
    vi.mocked(themeStore.hasSavedThemeForVault).mockResolvedValue(false);

    render(LayoutTestHost);
    await tick();

    expect(themeStore.hasSavedThemeForVault).not.toHaveBeenCalled();
    expect(modalUIStore.openVaultThemePrompt).not.toHaveBeenCalled();
  });

  it("does not interrupt active guide or modal with the vault theme prompt", async () => {
    (vault as any).allEntities = [{ id: "entity-1", title: "First Entity" }];
    helpStore.activeTour = {
      id: "initial-onboarding",
      currentStepIndex: 0,
      steps: [],
    };
    vi.mocked(themeStore.hasSavedThemeForVault).mockResolvedValue(false);

    render(LayoutTestHost);
    await tick();

    expect(themeStore.hasSavedThemeForVault).not.toHaveBeenCalled();
    expect(modalUIStore.openVaultThemePrompt).not.toHaveBeenCalled();
  });

  it("never starts the welcome tour itself (the goal invitation replaces it)", async () => {
    vi.mocked(helpStore.hasSeen).mockReturnValue(false);

    render(LayoutTestHost);
    await tick();

    expect(helpStore.startTour).not.toHaveBeenCalled();
  });

  it("prompts for the vault theme after the goal invitation, without the tour (FR-003a)", async () => {
    vi.mocked(helpStore.hasSeen).mockReturnValue(false);
    onboardingStore.goalInvitation = "explore";
    (vault as any).allEntities = [{ id: "entity-1", title: "First Entity" }];
    vi.mocked(vaultThemePromptStore.shouldAutoPrompt).mockReturnValue(true);
    vi.mocked(themeStore.hasSavedThemeForVault).mockResolvedValue(false);

    render(LayoutTestHost);

    await waitFor(() =>
      expect(modalUIStore.openVaultThemePrompt).toHaveBeenCalledWith("v1"),
    );
  });

  it("holds the vault theme prompt while guided setup is showing", async () => {
    onboardingStore.firstRunGuidanceActive = true;
    (vault as any).allEntities = [{ id: "entity-1", title: "First Entity" }];
    vi.mocked(vaultThemePromptStore.shouldAutoPrompt).mockReturnValue(true);
    vi.mocked(themeStore.hasSavedThemeForVault).mockResolvedValue(false);

    render(LayoutTestHost);
    await tick();

    expect(modalUIStore.openVaultThemePrompt).not.toHaveBeenCalled();
  });

  it("wires capacitorBridge.init and initAiSession on mount without eagerly solving Turnstile or calling getAiSessionToken", async () => {
    const capSpy = vi
      .spyOn(capacitorBridgeModule.capacitorBridge, "init")
      .mockResolvedValue(undefined);
    const initAiSpy = vi.spyOn(sessionBootstrap, "initAiSession");
    const turnstileSpy = vi.spyOn(turnstileService, "getSessionTurnstileToken");
    const sessionTokenSpy = vi.spyOn(sessionBootstrap, "getAiSessionToken");

    try {
      render(LayoutTestHost);
      await tick();

      await waitFor(() => {
        expect(capSpy).toHaveBeenCalledTimes(1);
        expect(initAiSpy).toHaveBeenCalledTimes(1);
      });

      expect(turnstileSpy).not.toHaveBeenCalled();
      expect(sessionTokenSpy).not.toHaveBeenCalled();
      expect(
        document.head.querySelectorAll("#codex-turnstile-script"),
      ).toHaveLength(0);
    } finally {
      capSpy.mockRestore();
      initAiSpy.mockRestore();
      turnstileSpy.mockRestore();
      sessionTokenSpy.mockRestore();
    }
  });

  describe("LayoutWorkspace", () => {
    it("keeps route children and suppresses the reader overlay on pop-out routes", () => {
      layoutUIStore.leftSidebarOpen = true;
      layoutUIStore.activeSidebarTool = "explorer";
      layoutUIStore.isWideViewport = true;
      layoutUIStore.focusedEntityId = "entity-1";
      page.url = new URL("http://localhost/dice") as typeof page.url;
      render(LayoutTestHost);
      expect(screen.getByTestId("layout-children").textContent).toBe(
        "Route Content",
      );
      expect(
        screen.queryByTestId("entity-explorer-workspace-overlay"),
      ).toBeNull();
      expect(
        screen.getByTestId("layout-route-content").hasAttribute("inert"),
      ).toBe(false);
    });
  });

  describe("LayoutHeader", () => {
    it("renders the cold welcome navigation", () => {
      render(LayoutHeader, { visible: true, coldWelcome: true });
      expect(screen.getByTestId("cold-welcome-wordmark").textContent).toContain(
        "Codex Cryptica",
      );
      expect(
        screen.getByRole("link", { name: "Explore" }).getAttribute("href"),
      ).toBe("/(marketing)/explore");
      expect(
        screen.getByRole("link", { name: "Generators" }).getAttribute("href"),
      ).toBe("/(marketing)/generators");
    });
    it("hides the header when chrome is suppressed", () => {
      const { container } = render(LayoutHeader, {
        visible: false,
        coldWelcome: true,
      });
      expect(container.querySelector("header")).toBeNull();
      expect(screen.queryByTestId("cold-welcome-wordmark")).toBeNull();
    });

    it("does not load SoloSessionBar or reserve bar height when no solo session is active", async () => {
      render(LayoutHeader, { visible: true, coldWelcome: false });
      await tick();

      expect(soloBarMockState.reads).toBe(0);
      expect(screen.queryByTestId("solo-bar-loading")).toBeNull();
      expect(screen.queryByTestId("solo-bar-load-error")).toBeNull();
      expect(screen.queryByTestId("solo-bar-stub")).toBeNull();
    });

    it("does not load SoloSessionBar in guest mode even when a solo session exists", async () => {
      sessionModeStore.isGuestMode = true;
      soloPlayState.setLiveActiveReader(() => true);

      render(LayoutHeader, { visible: true, coldWelcome: false });
      await tick();

      expect(soloBarMockState.reads).toBe(0);
      expect(screen.queryByTestId("solo-bar-loading")).toBeNull();
      expect(screen.queryByTestId("solo-bar-stub")).toBeNull();
    });

    it("reserves height while loading and mounts SoloSessionBar once an active session loads", async () => {
      let resolveLoad!: (mod: { default: typeof SoloSessionBarStub }) => void;
      const loadSoloBar = vi.fn(
        () =>
          new Promise<{ default: typeof SoloSessionBarStub }>((resolve) => {
            resolveLoad = resolve;
          }),
      );
      soloPlayState.setLiveActiveReader(() => true);

      render(LayoutHeader, {
        visible: true,
        coldWelcome: false,
        loadSoloBar: loadSoloBar as any,
      });
      await tick();

      const loading = screen.getByTestId("solo-bar-loading");
      expect(loading.className).toContain("min-h-10");
      expect(loadSoloBar).toHaveBeenCalledTimes(1);

      // Re-triggering reactive read while in-flight keeps single-flight promise.
      soloPlayState.setLiveActiveReader(() => true);
      await tick();
      expect(loadSoloBar).toHaveBeenCalledTimes(1);

      resolveLoad({ default: SoloSessionBarStub });
      await waitFor(() => {
        expect(screen.getByTestId("solo-bar-stub")).toBeTruthy();
      });
      expect(screen.queryByTestId("solo-bar-loading")).toBeNull();
    });

    it("shows inline retry UI on chunk failure and recovers on retry", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      soloBarMockState.shouldThrow = true;
      soloPlayState.setLiveActiveReader(() => true);

      try {
        render(LayoutHeader, { visible: true, coldWelcome: false });

        const errorBar = await waitFor(() =>
          screen.getByTestId("solo-bar-load-error"),
        );
        expect(errorBar.className).toContain("min-h-10");
        expect(errorBar.className).toContain("bg-theme-surface");
        expect(errorBar.className).toContain("border-theme-border");
        expect(
          errorBar.querySelector(".icon-\\[lucide--alert-circle\\]"),
        ).toBeTruthy();
        expect(soloBarMockState.reads).toBe(1);

        soloBarMockState.shouldThrow = false;
        await fireEvent.click(screen.getByTestId("solo-bar-retry"));

        await waitFor(() => {
          expect(screen.getByTestId("solo-bar-stub")).toBeTruthy();
        });
        expect(soloBarMockState.reads).toBe(2);
        expect(screen.queryByTestId("solo-bar-load-error")).toBeNull();
      } finally {
        warnSpy.mockRestore();
      }
    });

    it("ignores late resolution and rejection when LayoutHeader unmounts mid-import", async () => {
      let rejectLoad!: (reason?: unknown) => void;
      const loadSoloBar = vi.fn(
        () =>
          new Promise<{ default: typeof SoloSessionBarStub }>(
            (_resolve, rej) => {
              rejectLoad = rej;
            },
          ),
      );
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      soloPlayState.setLiveActiveReader(() => true);

      try {
        const { unmount } = render(LayoutHeader, {
          visible: true,
          coldWelcome: false,
          loadSoloBar: loadSoloBar as any,
        });
        await tick();
        expect(screen.getByTestId("solo-bar-loading")).toBeTruthy();

        unmount();
        rejectLoad(new Error("aborted after unmount"));
        await Promise.resolve();
        await Promise.resolve();

        expect(warnSpy).not.toHaveBeenCalled();
        expect(screen.queryByTestId("solo-bar-load-error")).toBeNull();
        expect(screen.queryByTestId("solo-bar-stub")).toBeNull();
      } finally {
        warnSpy.mockRestore();
      }
    });
  });

  describe("layout browser integration", () => {
    it("blurs focused background controls before making the shell inert", async () => {
      const button = document.createElement("button");
      document.body.append(button);
      button.focus();
      const blur = vi.spyOn(button, "blur");
      searchStore.isOpen = true;
      try {
        const { container } = render(LayoutTestHost);
        await tick();
        expect(blur).toHaveBeenCalledOnce();
        expect(
          (container.querySelector(".contents") as HTMLElement).inert,
        ).toBe(true);
        expect(
          container.querySelector(".contents")?.getAttribute("aria-hidden"),
        ).toBe("true");
      } finally {
        button.remove();
      }
    });
    it("keeps messages usable while a modal makes the background inert", async () => {
      searchStore.isOpen = true;
      render(LayoutTestHost);
      await tick();
      const toast = screen.getByTestId("modal-stub");
      expect(toast.closest("[inert], [aria-hidden=true]")).toBeNull();
    });
    it("keeps the background interactive without an open modal", () => {
      const { container } = render(LayoutTestHost);
      expect(container.querySelector(".contents")?.hasAttribute("inert")).toBe(
        false,
      );
      expect(
        container.querySelector(".contents")?.hasAttribute("aria-hidden"),
      ).toBe(false);
    });
  });

  describe("layout bootstrap lifecycle", () => {
    it("installs global listeners before booting and destroys the service worker session", async () => {
      vi.mocked(initializeGlobalListeners).mockClear();
      vi.mocked(bootSystem).mockClear();
      const { unmount } = render(LayoutTestHost);
      await waitFor(() => expect(setVaultSessionActiveMock).toHaveBeenCalled());
      expect(
        vi.mocked(initializeGlobalListeners).mock.invocationCallOrder[0],
      ).toBeLessThan(vi.mocked(bootSystem).mock.invocationCallOrder[0]);
      const session = vi
        .mocked(registerServiceWorker)
        .mock.results.at(-1)!.value;
      unmount();
      expect(session.destroy).toHaveBeenCalledOnce();
    });
    it("does not enable local vault caching for guest sessions", async () => {
      sessionModeStore.isGuestMode = true;
      render(LayoutTestHost);
      await waitFor(() =>
        expect(setVaultSessionActiveMock).toHaveBeenCalledWith(false),
      );
      expect(setVaultSessionActiveMock).not.toHaveBeenCalledWith(true);
    });
  });

  describe("layout onboarding lifecycle", () => {
    it("cancels pending Help hash navigation when the layout unmounts", async () => {
      vi.useFakeTimers();
      vi.mocked(helpStore.openHelpToArticle).mockClear();
      helpStore.isInitialized = true;
      page.url = new URL(
        "http://localhost/world#help/family-tree",
      ) as typeof page.url;
      try {
        const { unmount } = render(LayoutTestHost);
        await tick();
        unmount();
        await vi.advanceTimersByTimeAsync(100);
        expect(helpStore.openHelpToArticle).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not read releases.json when lastSeenVersion is already recorded", async () => {
      onboardingStore.lastSeenVersion = "0.39.0";
      render(LayoutTestHost);
      await tick();
      expect(releasesMockState.reads).toBe(0);
      expect(onboardingStore.markVersionAsSeen).not.toHaveBeenCalled();
    });

    it("dynamically loads releases.json on first launch and records the latest release version", async () => {
      onboardingStore.lastSeenVersion = null;
      releasesMockState.entries = [{ version: "0.39.0" }];

      render(LayoutTestHost);

      await waitFor(() => {
        expect(onboardingStore.markVersionAsSeen).toHaveBeenCalledWith(
          "0.39.0",
        );
      });
      expect(releasesMockState.reads).toBe(1);
    });

    it("falls back to VERSION and logs a warning when releases.json fails to load", async () => {
      onboardingStore.lastSeenVersion = null;
      releasesMockState.shouldThrow = true;
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      try {
        render(LayoutTestHost);

        await waitFor(() => {
          expect(onboardingStore.markVersionAsSeen).toHaveBeenCalledWith(
            "0.0.0",
          );
        });
        expect(warnSpy).toHaveBeenCalled();
      } finally {
        warnSpy.mockRestore();
      }
    });

    it("falls back to VERSION when releases.json is empty", async () => {
      onboardingStore.lastSeenVersion = null;
      releasesMockState.entries = [];

      render(LayoutTestHost);

      await waitFor(() => {
        expect(onboardingStore.markVersionAsSeen).toHaveBeenCalledWith("0.0.0");
      });
    });

    it("skips marking version as seen if the layout unmounts before releases.json resolves", async () => {
      onboardingStore.lastSeenVersion = null;
      releasesMockState.entries = [{ version: "0.39.0" }];
      const { unmount } = render(LayoutTestHost);
      unmount();
      await tick();
      await Promise.resolve();
      await Promise.resolve();
      expect(onboardingStore.markVersionAsSeen).not.toHaveBeenCalled();
    });
  });

  describe("proposer deferral and CONNECTION_REMOVED replay", () => {
    it("does not eagerly load the proposer on mount before idle warmup or events", async () => {
      const originalIdle = (globalThis as any).requestIdleCallback;
      const queuedCallbacks: Array<() => void> = [];
      (globalThis as any).requestIdleCallback = vi.fn((cb: () => void) => {
        queuedCallbacks.push(cb);
        return queuedCallbacks.length;
      });

      try {
        const { unmount } = render(LayoutTestHost);
        await tick();

        expect(hasConnectionProposer()).toBe(false);
        expect(queuedCallbacks).toHaveLength(1);

        queuedCallbacks[0]();
        await waitFor(() => {
          expect(hasConnectionProposer()).toBe(true);
        });

        unmount();
      } finally {
        (globalThis as any).requestIdleCallback = originalIdle;
      }
    });

    it("skips idle proposer warmup in guest mode", async () => {
      const originalIdle = (globalThis as any).requestIdleCallback;
      const idleSpy = vi.fn(() => 1);
      (globalThis as any).requestIdleCallback = idleSpy;
      sessionModeStore.isGuestMode = true;

      try {
        const { unmount } = render(LayoutTestHost);
        await tick();

        expect(hasConnectionProposer()).toBe(false);
        expect(idleSpy).not.toHaveBeenCalled();

        unmount();
      } finally {
        (globalThis as any).requestIdleCallback = originalIdle;
      }
    });

    it("loads proposer and replays CONNECTION_REMOVED fired before proposer was loaded", async () => {
      const originalIdle = (globalThis as any).requestIdleCallback;
      (globalThis as any).requestIdleCallback = vi.fn(() => 1);

      try {
        const { unmount } = render(LayoutTestHost);
        await tick();
        expect(hasConnectionProposer()).toBe(false);

        vaultEventBus.emit({
          type: "CONNECTION_REMOVED",
          vaultId: "v1",
          sourceId: "entity-a",
          targetId: "entity-b",
          connectionType: "ally_of",
        });

        await waitFor(() => {
          expect(mockProposerStore.handleManualRemoval).toHaveBeenCalledWith(
            "v1",
            "entity-a",
            "entity-b",
            "ally_of",
          );
        });
        expect(mockProposerStore.handleManualRemoval).toHaveBeenCalledTimes(1);

        // Once proposer is loaded, layout-bootstrap does not replay events for it.
        vaultEventBus.emit({
          type: "CONNECTION_REMOVED",
          vaultId: "v1",
          sourceId: "entity-c",
          targetId: "entity-d",
          connectionType: "rival_of",
        });
        await tick();
        expect(mockProposerStore.handleManualRemoval).toHaveBeenCalledTimes(1);

        unmount();
      } finally {
        (globalThis as any).requestIdleCallback = originalIdle;
      }
    });

    it("drops queued CONNECTION_REMOVED events if the vault is deleted or switched before proposer loads", async () => {
      const originalIdle = (globalThis as any).requestIdleCallback;
      (globalThis as any).requestIdleCallback = vi.fn(() => 1);

      try {
        const { unmount } = render(LayoutTestHost);
        await tick();

        vaultEventBus.emit({
          type: "CONNECTION_REMOVED",
          vaultId: "v1",
          sourceId: "entity-a",
          targetId: "entity-b",
          connectionType: "ally_of",
        });
        vaultEventBus.emit({
          type: "VAULT_DELETED",
          vaultId: "v1",
        });

        await waitFor(() => {
          expect(hasConnectionProposer()).toBe(true);
        });
        expect(mockProposerStore.handleManualRemoval).not.toHaveBeenCalled();

        setConnectionProposer(null);
        vaultEventBus.emit({
          type: "CONNECTION_REMOVED",
          vaultId: "v1",
          sourceId: "entity-a",
          targetId: "entity-b",
          connectionType: "ally_of",
        });
        (vault as any).activeVaultId = "v2";
        vaultEventBus.emit({
          type: "VAULT_SWITCHED",
          vaultId: "v2",
        });

        await waitFor(() => {
          expect(hasConnectionProposer()).toBe(true);
        });
        expect(mockProposerStore.handleManualRemoval).not.toHaveBeenCalled();

        unmount();
      } finally {
        (globalThis as any).requestIdleCallback = originalIdle;
      }
    });
  });

  describe("deferred random-source loading and oracle shell shortcuts (#6502 slice 3)", () => {
    it("does not load random sources when no active vault exists", async () => {
      (vault as any).activeVaultId = null;

      render(LayoutTestHost);
      await tick();

      expect(randomMockState.reads).toBe(0);
      expect(randomMockState.ensureLoaded).not.toHaveBeenCalled();
    });

    it("dynamically loads random sources when an active vault is open", async () => {
      render(LayoutTestHost);

      await waitFor(() => {
        expect(randomMockState.ensureLoaded).toHaveBeenCalledTimes(1);
      });
    });

    it("ignores stale random-source loads when the active vault switches mid-import", async () => {
      flushSync(() => {
        render(LayoutTestHost);
      });
      (vault as any).activeVaultId = "v2";

      await tick();
      await Promise.resolve();
      await Promise.resolve();

      expect(randomMockState.ensureLoaded).not.toHaveBeenCalled();
    });

    it("ignores stale random-source loads when the layout unmounts mid-import", async () => {
      let unmount!: () => void;
      flushSync(() => {
        ({ unmount } = render(LayoutTestHost));
      });
      unmount();

      await tick();
      await Promise.resolve();
      await Promise.resolve();

      expect(randomMockState.ensureLoaded).not.toHaveBeenCalled();
    });

    it("logs a warning without crashing when random-source loading fails", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      randomMockState.shouldThrow = true;

      try {
        render(LayoutTestHost);

        await waitFor(() => {
          expect(randomMockState.reads).toBe(1);
        });
        expect(warnSpy).toHaveBeenCalledWith(
          "[RandomSources] Failed to load random sources",
          expect.any(Error),
        );
      } finally {
        warnSpy.mockRestore();
      }
    });

    it("passes oracleShell to useGlobalShortcuts and lazily executes undo()", async () => {
      render(LayoutTestHost);
      await tick();

      const shortcutConfig = vi
        .mocked(useGlobalShortcuts)
        .mock.calls.at(-1)?.[0];
      expect(shortcutConfig?.oracle).toBe(oracleShell);

      await shortcutConfig!.oracle.undo();
      expect(oracle.undo).toHaveBeenCalledTimes(1);
    });
  });
});
