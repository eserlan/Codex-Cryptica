import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import RoutePage from "./+page.svelte";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { demoService } from "#lib/services/demo.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { feedbackDialog } from "#lib/stores/ui/feedback-dialog.svelte.js";

const { mockRouteState } = vi.hoisted(() => ({
  mockRouteState: {
    rejectGraphImport: false,
  },
}));

vi.mock("$app/state", () => ({
  page: { url: new URL("http://localhost/"), params: {} },
}));
vi.mock("$app/environment", () => ({ browser: true, building: false }));
vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isInitialized: true,
    activeVaultId: "v1",
    selectedEntityId: null,
    entities: {},
    isGuest: false,
    status: "idle",
    retryInit: vi.fn(),
    bootDiagnostics: {
      status: "ready",
      activePhase: "ready",
      errorCode: null,
      formatDiagnosticSummary: () =>
        "Vault startup diagnostics\nStatus: ready\nPhase: ready",
    },
  },
}));
vi.mock("#lib/stores/ui/feedback-dialog.svelte.js", () => ({
  feedbackDialog: {
    open: vi.fn(),
  },
}));
vi.mock("#lib/stores/ui/layout-ui.svelte.js", () => ({
  layoutUIStore: { mainViewMode: "graph", focusedEntityId: null },
}));
vi.mock("#lib/stores/ui/navigation.js", () => ({ focusEntity: vi.fn() }));
vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: {
    resolveJargon: (k: string) => k,
    activeTheme: {
      tokens: {
        background: "#000000",
        primary: "#ffffff",
        surface: "#111111",
      },
    },
  },
}));
vi.mock("#lib/services/demo.js", () => ({
  demoService: { startDemo: vi.fn() },
}));
vi.mock("#lib/config/index.js", () => ({
  SCHEMA_ORG: {},
  DISCORD_URL: "https://discord.gg/5UUMCChF2u",
  REDDIT_URL: "https://www.reddit.com/r/codexcryptica/",
  GITHUB_URL: "https://github.com/eserlan/Codex-Cryptica",
  PATREON_URL: "https://patreon.com/EspenE",
}));

// Stub out the lazily-imported heavy components so dynamic imports resolve instantly
vi.mock("../../lib/components/GraphView.svelte", async () => {
  const stub = (await import("./__tests__/GraphViewStub.svelte")).default;
  return {
    get default() {
      if (mockRouteState.rejectGraphImport) {
        throw new Error("Failed to fetch dynamically imported module");
      }
      return stub;
    },
  };
});
vi.mock("../../lib/components/world/FrontPage.svelte", async () => ({
  default: (await import("./__tests__/FrontPageStub.svelte")).default,
}));
vi.mock("#lib/components/world/FrontPage.svelte", async () => ({
  default: (await import("./__tests__/FrontPageStub.svelte")).default,
}));
vi.mock("../../lib/components/EntityDetailPanel.svelte", async () => ({
  default: (await import("./__tests__/EntityDetailPanelStub.svelte")).default,
}));
vi.mock("../../lib/components/entity/EmbeddedEntityView.svelte", async () => ({
  default: (await import("./__tests__/EmbeddedEntityViewStub.svelte")).default,
}));
vi.mock("../../lib/components/guest/GuestChatPanel.svelte", async () => ({
  default: (await import("./__tests__/EmbeddedEntityViewStub.svelte")).default, // reusing a stub
}));

beforeEach(() => {
  onboardingStore.dismissedWorldPage = false;
  onboardingStore.skipWelcomeScreen = true;
  onboardingStore.dismissedLandingPage = true;
  modalUIStore.showSettings = false;
  modalUIStore.showDiceModal = false;
  modalUIStore.closeQuickStartModal();
  vi.mocked(demoService.startDemo).mockClear();
  mockRouteState.rejectGraphImport = false;
  (vault as any).isInitialized = true;
  (vault as any).isGuest = false;
  (vault as any).status = "idle";
  (vault as any).bootDiagnostics.status = "ready";
  (vault as any).bootDiagnostics.activePhase = "ready";
  (vault as any).bootDiagnostics.errorCode = null;
  (vault as any).bootDiagnostics.formatDiagnosticSummary = () =>
    "Vault startup diagnostics\nStatus: ready\nPhase: ready";
  vi.mocked((vault as any).retryInit).mockClear();
  vi.mocked(feedbackDialog.open).mockClear();
});

describe("root +page.svelte — front page overlay keydown", () => {
  beforeAll(() => {
    // jsdom doesn't implement the Web Animations API used by Svelte transitions
    if (!Element.prototype.animate) {
      Element.prototype.animate = vi.fn().mockReturnValue({
        finished: Promise.resolve(),
        cancel: vi.fn(),
      }) as any;
    }
  });

  it("presents the root landing page as a private local-first RPG vault", () => {
    onboardingStore.skipWelcomeScreen = false;
    onboardingStore.dismissedLandingPage = false;

    render(RoutePage);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /private rpg lore vault/i,
      }),
    ).toBeTruthy();

    // Primary entry CTAs must appear before the Living Lore Graph preview card
    // so they sit above the 900px desktop fold (#5620).
    const quickStartBtn = screen.getByTestId("welcome-quick-start-button");
    const demoBtn = screen.getByTestId("welcome-demo-button");
    const openBtn = screen.getByTestId("welcome-open-button");
    const previewBtn = screen.getByTestId("welcome-preview-button");
    expect(
      quickStartBtn.compareDocumentPosition(previewBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      demoBtn.compareDocumentPosition(previewBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      openBtn.compareDocumentPosition(previewBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // The "Welcome to Codex Cryptica" eyebrow and the
    // "RPG Campaign Manager & Worldbuilding Tool" subheading were removed: the
    // header wordmark already names the product, and those keywords live in
    // <title> and the meta description rather than needing a third statement
    // on screen.
    expect(screen.queryByText("Welcome to Codex Cryptica")).toBeNull();
    expect(
      screen.queryByRole("heading", {
        name: /rpg campaign manager & worldbuilding tool/i,
      }),
    ).toBeNull();
    expect(screen.getByText(/private markdown notes/i)).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 2, name: /living lore graph/i }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /see how characters, factions, secrets, and places connect/i,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /quick start generates a ready-to-explore world in seconds/i,
      ),
    ).toBeTruthy();
    expect(screen.getByText("Local-first vault")).toBeTruthy();
    expect(screen.getByText("Spatial lore graph")).toBeTruthy();
    expect(screen.getByText("Optional AI")).toBeTruthy();

    // Discord/Reddit/GitHub/Features/Changelog links used to be duplicated
    // directly on the welcome screen; they now live on /explore, and the
    // welcome page carries no footer of its own: the layout's `AppFooter`
    // already renders the same Explore/Terms/Privacy links beneath it, so a
    // second copy in the page was a visible duplicate.
    expect(screen.queryByRole("contentinfo")).toBeNull();
    expect(screen.queryByRole("link", { name: /^terms$/i })).toBeNull();
  });

  it("renders .marketing-layer without inline --bg-texture-overlay or url() background-image so the hero headline is the LCP candidate", () => {
    onboardingStore.skipWelcomeScreen = false;
    onboardingStore.dismissedLandingPage = false;

    const { container } = render(RoutePage);

    const marketingLayer = container.querySelector(".marketing-layer");
    expect(marketingLayer).toBeTruthy();
    expect(marketingLayer?.className).toContain("bg-theme-bg");
    const inlineBg =
      (marketingLayer as HTMLElement)?.style.backgroundImage ?? "";
    expect(inlineBg).not.toContain("--bg-texture-overlay");
    expect(inlineBg).not.toContain("url(");
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /private rpg lore vault/i,
      }),
    ).toBeTruthy();

    // Primary entry CTAs must appear before the Living Lore Graph preview card
    // so they sit above the 900px desktop fold (#5620).
    const quickStartBtn = screen.getByTestId("welcome-quick-start-button");
    const demoBtn = screen.getByTestId("welcome-demo-button");
    const openBtn = screen.getByTestId("welcome-open-button");
    const previewBtn = screen.getByTestId("welcome-preview-button");
    expect(
      quickStartBtn.compareDocumentPosition(previewBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      demoBtn.compareDocumentPosition(previewBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      openBtn.compareDocumentPosition(previewBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("omits .marketing-layer and preserves --bg-texture-overlay on front-page-overlay when landing is dismissed", async () => {
    onboardingStore.skipWelcomeScreen = true;
    onboardingStore.dismissedLandingPage = true;

    const { container } = render(RoutePage);

    expect(container.querySelector(".marketing-layer")).toBeNull();
    const overlay = await waitFor(() =>
      screen.getByTestId("front-page-overlay"),
    );
    expect(overlay.style.backgroundImage).toContain(
      "var(--bg-texture-overlay)",
    );
  });

  it("renders complete Open Graph and Twitter Card tags in head", () => {
    onboardingStore.skipWelcomeScreen = false;
    onboardingStore.dismissedLandingPage = false;

    render(RoutePage);

    expect(document.title).toBe(
      "Codex Cryptica — Local-First RPG Campaign Manager & Worldbuilding Tool",
    );

    const description = document.querySelector('meta[name="description"]');
    expect(description?.getAttribute("content")).toContain(
      "free, local-first RPG campaign manager",
    );

    const ogTitle = document.querySelector('meta[property="og:title"]');
    expect(ogTitle?.getAttribute("content")).toBe(
      "Codex Cryptica — Local-First RPG Campaign Manager & Worldbuilding Tool",
    );

    const ogImage = document.querySelector('meta[property="og:image"]');
    expect(ogImage?.getAttribute("content")).toBe(
      "https://assets.codexcryptica.com/screenshots/living-lore-graph.png",
    );

    const twitterCard = document.querySelector('meta[name="twitter:card"]');
    expect(twitterCard?.getAttribute("content")).toBe("summary_large_image");
  });

  it("sizes the app route shell to its parent instead of recomputing viewport height", () => {
    render(RoutePage);

    const routeShell = screen.getByTestId("app-route-shell");
    expect(routeShell.className).toContain("h-full");
    expect(routeShell.className).toContain("min-h-0");
    expect(routeShell.className).not.toContain("app-content-height");
  });

  it("dismisses the overlay when Space is pressed directly on the overlay", async () => {
    render(RoutePage);
    const overlay = await waitFor(() =>
      screen.getByTestId("front-page-overlay"),
    );
    fireEvent.keyDown(overlay, { key: " " });
    expect(onboardingStore.dismissedWorldPage).toBe(true);
  });

  it("does NOT dismiss when Space is typed inside a textarea", () => {
    render(RoutePage);
    const textarea = document.createElement("textarea");
    document.body.appendChild(textarea);
    fireEvent.keyDown(textarea, { key: " " });
    expect(onboardingStore.dismissedWorldPage).toBe(false);
    textarea.remove();
  });

  it("does NOT dismiss when Space is typed inside an input", () => {
    render(RoutePage);
    const input = document.createElement("input");
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: " " });
    expect(onboardingStore.dismissedWorldPage).toBe(false);
    input.remove();
  });

  it("does NOT dismiss when Space is typed inside a contenteditable element", () => {
    render(RoutePage);
    const div = document.createElement("div");
    div.contentEditable = "true";
    document.body.appendChild(div);
    fireEvent.keyDown(div, { key: " " });
    expect(onboardingStore.dismissedWorldPage).toBe(false);
    div.remove();
  });

  it("dismisses on Escape via the window keydown handler", () => {
    render(RoutePage);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onboardingStore.dismissedWorldPage).toBe(true);
  });

  it("opens Quick Start (not the blank vault switcher) from the welcome page's primary create action", async () => {
    onboardingStore.skipWelcomeScreen = false;
    onboardingStore.dismissedLandingPage = false;

    render(RoutePage);

    expect(modalUIStore.showQuickStartModal).toBe(false);
    await fireEvent.click(screen.getByTestId("welcome-quick-start-button"));

    // Quick Start itself is mounted once, globally, via GlobalModalProvider —
    // not by this page — so we assert the shared trigger flag here.
    expect(modalUIStore.showQuickStartModal).toBe(true);
    expect(onboardingStore.dismissedLandingPage).toBe(true);
  });

  it("opens Quick Start from the Living Lore Graph preview card too", async () => {
    onboardingStore.skipWelcomeScreen = false;
    onboardingStore.dismissedLandingPage = false;

    render(RoutePage);

    await fireEvent.click(screen.getByTestId("welcome-preview-button"));

    expect(modalUIStore.showQuickStartModal).toBe(true);
    expect(onboardingStore.dismissedLandingPage).toBe(true);
  });

  it("keeps the themed-vault picker collapsed until opened, so its eight chips don't compete with the primary CTAs", async () => {
    onboardingStore.skipWelcomeScreen = false;
    onboardingStore.dismissedLandingPage = false;

    render(RoutePage);

    const disclosure = screen
      .getByText(/or start from a themed vault/i)
      .closest("details");
    expect(disclosure).toBeTruthy();
    expect(disclosure?.hasAttribute("open")).toBe(false);

    await fireEvent.click(screen.getByText(/or start from a themed vault/i));

    expect(disclosure?.hasAttribute("open")).toBe(true);
    await fireEvent.click(screen.getByRole("button", { name: /^vampire$/i }));
    expect(demoService.startDemo).toHaveBeenCalledWith("vampire");
  });

  it("does not start a themed demo just from opening the disclosure, only from picking a theme", async () => {
    onboardingStore.skipWelcomeScreen = false;
    onboardingStore.dismissedLandingPage = false;

    render(RoutePage);

    await fireEvent.click(screen.getByText(/or start from a themed vault/i));

    expect(demoService.startDemo).not.toHaveBeenCalled();
  });
});

describe("root +page.svelte — startup and chunk failure recovery", () => {
  it.each([
    {
      bootStatus: "timed_out" as const,
      expectedMode: "vault-stalled",
      errorCode: null,
    },
    {
      bootStatus: "failed" as const,
      expectedMode: "vault-failed",
      errorCode: "vault_load_failed",
    },
  ])(
    "renders VaultStartupRecovery for $bootStatus without destructive reset copy and wires Retry + Report",
    async ({ bootStatus, expectedMode, errorCode }) => {
      onboardingStore.skipWelcomeScreen = true;
      onboardingStore.dismissedLandingPage = true;
      (vault as any).isInitialized = false;
      (vault as any).status = bootStatus === "failed" ? "error" : "loading";
      (vault as any).bootDiagnostics.status = bootStatus;
      (vault as any).bootDiagnostics.activePhase = "vault_data_ready";
      (vault as any).bootDiagnostics.errorCode = errorCode;
      (vault as any).bootDiagnostics.formatDiagnosticSummary = () =>
        `Vault startup diagnostics\nStatus: ${bootStatus}\nPhase: vault_data_ready`;

      render(RoutePage);

      const recovery = screen.getByTestId("vault-startup-recovery");
      expect(recovery.getAttribute("data-recovery-mode")).toBe(expectedMode);
      expect(screen.queryByTestId("graph-view-stub")).toBeNull();
      expect(recovery.textContent).not.toMatch(
        /clear site data|indexeddb|opfs|reset.*vault/i,
      );

      await fireEvent.click(screen.getByTestId("vault-recovery-retry"));
      expect((vault as any).retryInit).toHaveBeenCalledOnce();

      await fireEvent.click(screen.getByTestId("vault-recovery-report"));
      expect(feedbackDialog.open).toHaveBeenCalledWith({
        kind: "problem",
        area: "graph",
        description: `Vault startup diagnostics\nStatus: ${bootStatus}\nPhase: vault_data_ready`,
      });
    },
  );

  it("renders chunk-failed recovery when GraphView import fails and mounts GraphView after Retry succeeds", async () => {
    onboardingStore.skipWelcomeScreen = true;
    onboardingStore.dismissedLandingPage = true;
    mockRouteState.rejectGraphImport = true;

    render(RoutePage);

    const recovery = await waitFor(() =>
      screen.getByTestId("vault-startup-recovery"),
    );
    expect(recovery.getAttribute("data-recovery-mode")).toBe("chunk-failed");
    expect(screen.getByTestId("vault-recovery-reload")).toBeTruthy();
    const secondary = screen.getByTestId("vault-recovery-secondary");
    expect(secondary.getAttribute("href")).toBe("/(app)/table");

    mockRouteState.rejectGraphImport = false;
    await fireEvent.click(screen.getByTestId("vault-recovery-retry"));

    await waitFor(() => {
      expect(screen.getByTestId("graph-view-stub")).toBeTruthy();
    });
  });
});
