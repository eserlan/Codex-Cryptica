import { render, screen, fireEvent } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "$app/state";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
import { focusEntity } from "#lib/stores/ui/navigation.js";
import { demoService } from "#lib/services/demo.js";
import { trackWelcomeFirstClick } from "#lib/services/analytics/welcome-first-click.js";
import { vault } from "#lib/stores/vault.svelte.js";
import WelcomeScreen from "./WelcomeScreen.svelte";
import RootMetadata from "./RootMetadata.svelte";
import FrontPageOverlay from "./FrontPageOverlay.svelte";
import AppWorkspace from "./AppWorkspace.svelte";
import GraphSurface from "./GraphSurface.svelte";
import { PageComponents } from "./page-components.svelte.js";
import GraphStub from "./__tests__/GraphViewStub.svelte";
import FrontPageStub from "./__tests__/FrontPageStub.svelte";
import EmbeddedStub from "./__tests__/EmbeddedEntityViewStub.svelte";

vi.mock("$app/state", () => ({ page: { url: new URL("http://localhost/") } }));
vi.mock("$app/environment", () => ({ browser: true, building: false }));
vi.mock("$app/paths", () => ({ resolve: (path: string) => path }));
vi.mock("#lib/config/index.js", () => ({
  SCHEMA_ORG: { "@type": "WebApplication" },
  VERSION: "test",
}));
vi.mock("#lib/stores/ui/onboarding.svelte.js", () => ({
  onboardingStore: {
    isLandingPageVisible: false,
    skipWelcomeScreen: true,
    dismissedWorldPage: false,
    dismissLandingPage: vi.fn(),
    dismissWorldPage: vi.fn(),
    toggleWelcomeScreen: vi.fn(),
  },
}));
vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    isAnyModalOpen: false,
    openVaultSwitcher: vi.fn(),
    openQuickStartModal: vi.fn(),
  },
}));
vi.mock("#lib/stores/ui/layout-ui.svelte.js", () => ({
  layoutUIStore: {
    mainViewMode: "graph",
    focusedEntityId: null,
    isEntityExplorerWorkspace: false,
  },
}));
vi.mock("#lib/stores/ui/navigation.js", () => ({ focusEntity: vi.fn() }));
vi.mock("#lib/services/demo.js", () => ({
  demoService: { startDemo: vi.fn() },
}));
vi.mock("#lib/services/analytics/welcome-first-click.js", () => ({
  trackWelcomeFirstClick: vi.fn(),
}));
vi.mock("#lib/components/welcome/WelcomeGraphPreview.svelte", async () => ({
  default: (await import("./__tests__/GraphViewStub.svelte")).default,
}));
vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: { resolveJargon: (key: string) => key },
}));
vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isInitialized: true,
    activeVaultId: "v1",
    selectedEntityId: null,
    entities: {},
    bootDiagnostics: {
      status: "ready",
      activePhase: "ready",
      errorCode: null,
      formatDiagnosticSummary: () => "Ready",
    },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  page.url = new URL("http://localhost/");
  Object.assign(onboardingStore, {
    isLandingPageVisible: false,
    dismissedWorldPage: false,
    skipWelcomeScreen: true,
  });
  Object.assign(layoutUIStore, {
    mainViewMode: "graph",
    focusedEntityId: null,
    isEntityExplorerWorkspace: false,
  });
  Object.assign(vault, { selectedEntityId: null, isInitialized: true });
  modalUIStore.isAnyModalOpen = false;
  if (!Element.prototype.animate) {
    Element.prototype.animate = vi
      .fn()
      .mockReturnValue({ finished: Promise.resolve(), cancel: vi.fn() });
  }
});

describe("WelcomeScreen", () => {
  it("renders the product highlight icons when visible", () => {
    const { container } = render(WelcomeScreen);
    for (const icon of ["hard-drive", "network", "sparkles"]) {
      const highlight = container.querySelector(
        `[aria-label="Codex Cryptica product highlights"] .icon-\\[lucide--${icon}\\]`,
      );
      expect(highlight).not.toBeNull();
      expect(highlight?.getAttribute("aria-hidden")).toBe("true");
    }
    expect(container.querySelector('[class*="{point.icon}"]')).toBeNull();
  });

  it("omits product highlights when initially hidden", () => {
    const { container } = render(WelcomeScreen, { visible: false });
    expect(
      container.querySelector(
        '[aria-label="Codex Cryptica product highlights"]',
      ),
    ).toBeNull();
  });

  it("tracks and opens Quick Start, demos and existing vaults through their original actions", async () => {
    render(WelcomeScreen);
    await fireEvent.click(screen.getByTestId("welcome-quick-start-button"));
    expect(trackWelcomeFirstClick).toHaveBeenLastCalledWith("quick_start");
    expect(modalUIStore.openQuickStartModal).toHaveBeenCalledOnce();
    expect(onboardingStore.dismissLandingPage).toHaveBeenCalledOnce();
    await fireEvent.click(screen.getByTestId("welcome-demo-button"));
    expect(demoService.startDemo).toHaveBeenCalledWith("fantasy");
    expect(trackWelcomeFirstClick).toHaveBeenLastCalledWith("demo");
    await fireEvent.click(screen.getByTestId("welcome-open-button"));
    expect(modalUIStore.openVaultSwitcher).toHaveBeenCalledWith("open");
    expect(trackWelcomeFirstClick).toHaveBeenLastCalledWith("open_vault");
  });

  it("does not start a demo when the theme disclosure is opened", async () => {
    render(WelcomeScreen);
    await fireEvent.click(screen.getByText("Or start from a themed vault"));
    expect(demoService.startDemo).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("button", { name: "vampire" }));
    expect(demoService.startDemo).toHaveBeenCalledWith("vampire");
    expect(trackWelcomeFirstClick).toHaveBeenLastCalledWith("themed_demo");
  });
});

describe("RootMetadata", () => {
  it("publishes metadata and includes structured data only while the landing page is visible", async () => {
    Object.assign(onboardingStore, { isLandingPageVisible: true });
    const { rerender } = render(RootMetadata, { isGuestMode: false });
    expect(
      document.head
        .querySelector('link[rel="canonical"]')
        ?.getAttribute("href"),
    ).toBe("https://codexcryptica.com/");
    expect(
      document.head.querySelector('script[type="application/ld+json"]')
        ?.textContent,
    ).toContain("WebApplication");
    Object.assign(onboardingStore, { isLandingPageVisible: false });
    await rerender({ isGuestMode: false });
    expect(
      document.head.querySelector('script[type="application/ld+json"]'),
    ).toBeNull();
    expect(
      document.head.querySelector('meta[property="og:title"]'),
    ).toBeTruthy();
  });

  it.each(["guest", "demo"])("omits public metadata in %s mode", (mode) => {
    if (mode === "demo") page.url = new URL("http://localhost/?demo=fantasy");
    render(RootMetadata, { isGuestMode: mode === "guest" });
    expect(document.head.querySelector('meta[property="og:title"]')).toBeNull();
    expect(
      document.head.querySelector('script[type="application/ld+json"]'),
    ).toBeNull();
  });
});

describe("FrontPageOverlay", () => {
  it("dismisses on direct keyboard activation and through its mobile footer", async () => {
    render(FrontPageOverlay, { FrontPage: FrontPageStub });
    await fireEvent.keyDown(screen.getByTestId("front-page-overlay"), {
      key: "Enter",
    });
    expect(onboardingStore.dismissWorldPage).toHaveBeenCalledOnce();
    await fireEvent.click(screen.getByTestId("enter-world-button"));
    expect(onboardingStore.dismissWorldPage).toHaveBeenCalledTimes(2);
  });

  it("ignores bubbled clicks and keys from content inside the overlay", async () => {
    render(FrontPageOverlay, { FrontPage: FrontPageStub });
    await fireEvent.click(screen.getByTestId("front-page-stub"));
    await fireEvent.keyDown(screen.getByTestId("front-page-stub"), {
      key: " ",
    });
    expect(onboardingStore.dismissWorldPage).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByTestId("front-page-overlay"));
    expect(onboardingStore.dismissWorldPage).toHaveBeenCalledOnce();
  });
});

describe("AppWorkspace", () => {
  function workspace(isPickerOpen = false, showWorldPage = true) {
    const components = new PageComponents();
    components.GraphView = GraphStub;
    components.FrontPage = FrontPageStub;
    components.EmbeddedEntityView = EmbeddedStub;
    render(AppWorkspace, {
      components,
      isGuestMode: false,
      isShowingAppSurface: true,
      isPickerOpen,
      showWorldPage,
    });
  }

  it("renders the graph and world page and dismisses the world page on Escape", async () => {
    workspace();
    expect(screen.getByTestId("graph-view-stub")).toBeTruthy();
    expect(screen.getByTestId("front-page-overlay")).toBeTruthy();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onboardingStore.dismissWorldPage).toHaveBeenCalledOnce();
  });

  it.each(["modal", "picker"])("leaves Escape to an open %s", async (owner) => {
    modalUIStore.isAnyModalOpen = owner === "modal";
    Object.assign(vault, { selectedEntityId: "selected" });
    workspace(owner === "picker");
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(vault.selectedEntityId).toBe("selected");
    expect(onboardingStore.dismissWorldPage).not.toHaveBeenCalled();
  });

  it("leaves the world page out where only the graph is wanted", async () => {
    workspace(false, false);
    expect(screen.getByTestId("graph-view-stub")).toBeTruthy();
    expect(screen.queryByTestId("front-page-stub")).toBeNull();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onboardingStore.dismissWorldPage).not.toHaveBeenCalled();
  });

  it("closes focused content before clearing graph selection", async () => {
    Object.assign(layoutUIStore, {
      mainViewMode: "focus",
      focusedEntityId: "entity",
    });
    Object.assign(vault, { selectedEntityId: "selected" });
    workspace();
    expect(screen.getByTestId("embedded-entity-view-stub")).toBeTruthy();
    expect(screen.queryByTestId("graph-view-stub")).toBeNull();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(focusEntity).toHaveBeenCalledWith(null);
    expect(vault.selectedEntityId).toBe("selected");
  });
});

describe("GraphSurface", () => {
  it("shows the loading placeholder until the graph is available", async () => {
    const components = new PageComponents();
    const { rerender } = render(GraphSurface, {
      components,
      isGuestMode: false,
    });
    expect(screen.getByText("graph_loading")).toBeTruthy();
    expect(screen.queryByTestId("graph-view-stub")).toBeNull();
    components.GraphView = GraphStub;
    await rerender({ components, isGuestMode: false });
    expect(screen.getByTestId("graph-view-stub")).toBeTruthy();
  });

  it("shows graph chunk recovery and retries the loader", async () => {
    const components = new PageComponents();
    components.graphChunkStatus = "error";
    components.graphChunkReason = "offline";
    const retry = vi
      .spyOn(components, "loadGraphView")
      .mockImplementation(() => {});
    render(GraphSurface, { components, isGuestMode: false });
    expect(screen.queryByTestId("graph-view-stub")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(retry).toHaveBeenCalledOnce();
    expect(
      screen.getByRole("link", { name: "Open Entity Table" }),
    ).toBeTruthy();
  });
});
