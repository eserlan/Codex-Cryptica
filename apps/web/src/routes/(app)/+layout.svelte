<script lang="ts">
  import "../../app.css";
  import { browser, building } from "$app/env";
  import { match, resolve } from "$app/paths";
  import { basePath } from "#lib/utils/base-path.js";
  import { page } from "$app/state";
  import { onMount, onDestroy } from "svelte";
  import { ensureRandomSourcesLoaded } from "#lib/features/random/index.js";
  import { preloadCode } from "$app/navigation";

  // Stores
  import { helpStore } from "#lib/stores/help.svelte.js";
  import { searchStore } from "#lib/stores/search.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import { categories } from "#lib/stores/categories.svelte.js";
  import { quickNoteStore } from "#lib/stores/quicknote.svelte.js";
  import { appEventBus, CrossTabBroadcaster } from "@codex/events";
  import { demoService } from "#lib/services/demo.js";
  import { configureGDriveSyncLoader } from "#lib/services/gdrive-sync-loader.js";
  import { createLazyAIClientManager } from "#lib/services/lazy-ai-client-manager.js";
  import { getDB, DB_NAME, DB_VERSION } from "#lib/utils/idb.js";
  import { getHelpArticleIdFromHash } from "#lib/components/help/help-direct-link.js";
  import { HELP_ARTICLE_IDS } from "#lib/config/help-article-metadata.js";
  import { VERSION } from "#lib/config/index.js";
  import releases from "#lib/content/changelog/releases.json";
  import { THEMES, isEntityVisible } from "schema";

  // Components & Providers
  import AppHeader from "#lib/components/layout/AppHeader.svelte";
  import NotificationToast from "#lib/components/layout/NotificationToast.svelte";
  import FatalErrorOverlay from "#lib/components/layout/FatalErrorOverlay.svelte";
  import ShellNav from "#lib/components/layout/ShellNav.svelte";
  import {
    isColdWelcomeVisible,
    isMapFullscreen,
    shellNav,
  } from "#lib/components/layout/shell-nav.js";
  import WorldSwitcher from "#lib/components/layout/WorldSwitcher.svelte";
  import SoloSessionBar from "#lib/components/solo/SoloSessionBar.svelte";
  import MobileDemoBanner from "#lib/components/layout/MobileDemoBanner.svelte";
  import GlobalModalProvider from "#lib/components/modals/GlobalModalProvider.svelte";
  import QuickNoteScratchpad from "#lib/components/quicknote/QuickNoteScratchpad.svelte";
  import EntityExplorerWorkspace from "#lib/components/layout/EntityExplorerWorkspace.svelte";
  import NavigationShortcuts from "#lib/components/layout/NavigationShortcuts.svelte";
  import DeferredLayoutHosts from "#lib/components/layout/DeferredLayoutHosts.svelte";

  // Logic & Hooks
  import {
    bootSystem,
    initializeGlobalListeners,
    setupWindowGlobals,
    registerServiceWorker,
    type VaultServiceWorkerSession,
  } from "#lib/app/init/app-init.js";
  import { isVaultAppPath } from "#lib/service-worker/lifecycle.js";
  import { mapControlsUIStore } from "#lib/stores/ui/map-controls-ui.svelte.js";
  import { initFullscreenOnFirstInteraction } from "#lib/app/init/fullscreen-on-interaction.js";
  import { useGlobalShortcuts } from "#lib/hooks/useGlobalShortcuts.svelte.js";
  import { soloPlayGuard } from "#lib/stores/solo-session-instance.js";
  import { shouldConsiderVaultThemePrompt as themePromptGate } from "#lib/app/onboarding/vault-theme-prompt-gate.js";
  import { initOnboardingFunnel } from "#lib/app/onboarding/onboarding-funnel-init.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { guidedModeStore } from "#lib/stores/ui/guided-mode.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { toEntityDetailTab } from "#lib/components/entity-detail/detail-tabs.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { connectionModeStore } from "#lib/stores/ui/connection-mode.svelte.js";
  import { explorerUIStore } from "#lib/stores/ui/explorer-ui.svelte.js";
  import { vaultThemePromptStore } from "#lib/stores/ui/vault-theme-prompt.svelte.js";
  import { worldStore } from "#lib/stores/world.svelte.js";
  import { initAudioEngine } from "@codex/audio-engine";
  import { debugStore } from "#lib/stores/debug.svelte.js";
  import { oracle } from "#lib/stores/oracle.svelte.js";
  import "#lib/stores/proposer.svelte.js";
  import { oracleBridge } from "#lib/cloud-bridge/oracle-bridge.js";
  import { writeOpfsFile, deleteOpfsEntry } from "#lib/utils/opfs.js";

  let { children } = $props();

  // State
  let isMobileMenuOpen = $state(false);
  let hasBooted = $state(false);
  let lastDemoQueryParam: string | null = null;
  let headerEl = $state<HTMLElement>();
  let globalListenersCleanup: (() => void) | null = null;
  let crossTabBroadcaster: InstanceType<typeof CrossTabBroadcaster> | null =
    null;
  let mapSession = $state<any>(null);
  let VTTSharedImageLightbox = $state<any>(null);
  let isDocumentVisible = $state(true);
  // $state so the vault-session $effect below re-runs once registration
  // resolves; a plain let would leave the effect with no tracked
  // dependencies (it short-circuits while this is still undefined), so the
  // active-vault seed message would never be sent on a first visit.
  let serviceWorkerSession = $state<VaultServiceWorkerSession | undefined>(
    undefined,
  );

  const isVaultCacheSessionActive = () => {
    const base = basePath();
    const pathname =
      base && page.url.pathname.startsWith(base)
        ? page.url.pathname.slice(base.length) || "/"
        : page.url.pathname;

    return (
      !!vault.activeVaultId &&
      !sessionModeStore.isGuestMode &&
      !sessionModeStore.isDemoMode &&
      isVaultAppPath(pathname)
    );
  };

  // Derived
  const isPopup = $derived(
    page.url.pathname === "/oracle" ||
      page.url.pathname === "/help" ||
      page.url.pathname.startsWith("/help/") ||
      page.url.pathname === "/import" ||
      page.url.pathname === "/join" ||
      page.url.pathname === "/dice",
  );

  const anyModalOpen = $derived(
    modalUIStore.isAnyModalOpen ||
      searchStore.isOpen ||
      notificationStore.confirmationDialog.open ||
      onboardingStore.showChangelog ||
      isMobileMenuOpen,
  );
  const isZenPopout = $derived(
    /\/vault\/[^/]+\/entity\/[^/]+$/.test(page.url.pathname),
  );

  // The map goes full-bleed (no header, navigation or footer) when maximized,
  // and for guests while VTT is on.
  const mapFullscreen = $derived(
    isMapFullscreen({
      pathname: page.url.pathname,
      vttEnabled: !!mapSession?.vttEnabled,
      maximized: mapControlsUIStore.maximized,
      isGuest: sessionModeStore.isGuestMode,
    }),
  );

  const coldWelcome = $derived(
    isColdWelcomeVisible({
      pathname: page.url.pathname,
      basePath: basePath(),
      isLandingPageVisible: onboardingStore.isLandingPageVisible,
      isGuestMode: sessionModeStore.isGuestMode,
      isBuilding: building,
      hasDemoParam: !building && page.url.searchParams.has("demo"),
    }),
  );

  // The navigation around a view.
  const nav = $derived(
    shellNav({
      isPopup,
      isMapFullscreen: mapFullscreen,
      isZenPopout,
      isColdWelcome: coldWelcome,
      isGuidedMode: guidedModeStore.isGuidedMode,
      isMobile: layoutUIStore.isMobile,
    }),
  );

  const isEntityExplorerWorkspace = $derived(
    !isPopup &&
      !mapFullscreen &&
      !isZenPopout &&
      layoutUIStore.isEntityExplorerWorkspace,
  );

  if (browser) {
    const requestedTheme = page.url.searchParams.get("theme");
    if (requestedTheme && requestedTheme in THEMES) {
      themeStore.currentThemeId = requestedTheme;
    }

    // Strip funnel tracking params — defer so the CF beacon fires first
    const trackingParams = ["ref", "utm_source", "utm_medium", "utm_campaign"];
    if (trackingParams.some((p) => page.url.searchParams.has(p))) {
      const clean = new URL(page.url.href);
      trackingParams.forEach((p) => clean.searchParams.delete(p));
      requestIdleCallback(
        () => history.replaceState(history.state, "", clean.toString()),
        { timeout: 3000 },
      );
    }
  }

  onDestroy(() => {
    serviceWorkerSession?.destroy();
    serviceWorkerSession = undefined;
    crossTabBroadcaster?.destroy();
    crossTabBroadcaster = null;
    vaultThemePromptStore.stopTracking();
  });

  // Set up global listeners BEFORE bootSystem to avoid missing vault-switched events
  $effect(() => {
    if (browser && !globalListenersCleanup) {
      globalListenersCleanup = initializeGlobalListeners();
    }
  });

  let routeContentEl = $state<HTMLElement>();

  $effect(() => {
    // When navigating to a new route, if focus is on document.body, focus the
    // route content container so PageDown, Space, and arrow keys scroll it immediately.
    const _path = page.url.pathname;
    if (browser && routeContentEl) {
      requestAnimationFrame(() => {
        if (
          routeContentEl &&
          (!document.activeElement || document.activeElement === document.body)
        ) {
          routeContentEl.focus({ preventScroll: true });
        }
      });
    }
  });

  $effect(() => {
    serviceWorkerSession?.setVaultSessionActive(isVaultCacheSessionActive());
  });

  onMount(() => {
    if (!browser) return;
    if (!layoutUIStore.autoFullscreen) return;
    return initFullscreenOnFirstInteraction();
  });

  // The Shelf is shared by every vault in this browser, so it starts listening
  // once here rather than per-vault. Any import that never finished — a crashed
  // tab, a browser closed mid-write — is rolled back before the Shelf becomes
  // usable, so a half-written import cannot be mistaken for real content
  // (156-entity-shelf, FR-020).
  onMount(() => {
    if (!browser) return;
    let disposed = false;
    let stopShelf: (() => void) | null = null;
    void import("#lib/features/shelf/index.js")
      .then(({ shelf }) => {
        if (disposed) return;
        shelf.start();
        stopShelf = () => shelf.stop();
        void shelf.recoverCrashedImports().then(() => shelf.refresh());
      })
      .catch((error) => {
        console.warn("[Shelf] Failed to load shelf store", error);
      });
    return () => {
      disposed = true;
      stopShelf?.();
    };
  });

  // `100dvh` (app.css's --app-viewport-height fallback) is supposed to track
  // the real visible viewport as mobile browser chrome (address bar, toolbar)
  // shows/hides, but its live-recalculation is inconsistently timed across
  // Android browsers — it can report a taller height than what's actually
  // visible right after the chrome expands, leaving a blank gap below the
  // app between it and the browser UI. VisualViewport is older, more
  // consistently supported, and reports the actual visible height directly,
  // so once mounted we override the CSS unit with a measured pixel value.
  onMount(() => {
    if (!browser || !window.visualViewport) return;

    const root = document.documentElement;
    const vv = window.visualViewport;

    let lastHeight: number | null = null;
    const setViewportHeight = () => {
      if (lastHeight === vv.height) return;
      lastHeight = vv.height;
      root.style.setProperty("--app-viewport-height", `${vv.height}px`);
    };

    setViewportHeight();
    vv.addEventListener("resize", setViewportHeight);
    vv.addEventListener("scroll", setViewportHeight);

    return () => {
      vv.removeEventListener("resize", setViewportHeight);
      vv.removeEventListener("scroll", setViewportHeight);
    };
  });

  $effect(() => {
    if (!browser) return;

    if (
      page.url.pathname.startsWith(resolve(`map`)) ||
      sessionModeStore.isGuestMode
    ) {
      import("#lib/stores/map-session.svelte.js")
        .then((m) => {
          mapSession = m.mapSession;
        })
        .catch((err) => {
          console.error("Failed to lazy-load map-session store", err);
        });
      import("#lib/components/vtt/VTTSharedImageLightbox.svelte")
        .then((m) => {
          VTTSharedImageLightbox = m.default;
        })
        .catch((err) => {
          console.error("Failed to lazy-load VTTSharedImageLightbox", err);
        });
    }
  });

  // Tables and decks are needed wherever /table and /deck can be typed, which
  // is anywhere the Oracle is — not only on their own routes (#2247, FR-039).
  $effect(() => {
    void vault.activeVaultId;
    void ensureRandomSourcesLoaded();
  });

  // Map and canvas only matter once a real Vault session is active. Keeping
  // these route chunks out of the landing shell avoids loading their editor
  // runtimes during a cold visit to `/`.
  const resolveWorkspacePath = resolve as unknown as (path: string) => string;
  $effect(() => {
    if (!vault.activeVaultId) return;
    void Promise.all([
      match(resolveWorkspacePath("/canvas")),
      match(resolveWorkspacePath("/map")),
    ])
      .then(([canvasRoute, mapRoute]) =>
        Promise.all([
          canvasRoute ? preloadCode(canvasRoute.id) : Promise.resolve(),
          mapRoute ? preloadCode(mapRoute.id) : Promise.resolve(),
        ]),
      )
      .catch(() => {});
  });

  // Initialization Logic
  $effect(() => {
    // This layout only serves workspace routes — always boot except on landing page
    const isLandingPage = page.url.pathname === "/" || page.url.pathname === "";
    const shouldShowLanding = onboardingStore.isLandingPageVisible;

    if (!hasBooted) {
      if (!isLandingPage || !shouldShowLanding || isPopup) {
        hasBooted = bootSystem({
          categories,
          vault,
          sessionModeStore,
        });
      }
    }
  });

  onMount(() => {
    if (browser) {
      void import("#lib/services/ai/session-bootstrap.js").then((m) =>
        m.initAiSession(),
      );
      void import("#lib/services/mobile/capacitor-bridge.js").then((m) =>
        m.capacitorBridge.init(),
      );
    }

    initAudioEngine({
      vault,
      oracle,
      debugStore,
      oracleBridge,
      aiClientManager: createLazyAIClientManager(),
      writeOpfsFile,
      deleteOpfsEntry,
    });

    (async () => {
      isDocumentVisible = !document.hidden;
      initOnboardingFunnel();
      helpStore.init();
      await themeStore.init();
      configureGDriveSyncLoader(() => ({
        getDB,
        dbName: DB_NAME,
        dbVersion: DB_VERSION,
        appEventBus,
        vault: {
          get activeVaultId() {
            return vault.activeVaultId;
          },
          get activeVaultRecord() {
            return vault.activeVaultRecord ?? null;
          },
          createVault: (name) => vault.createVault(name),
          switchVault: (id) => vault.switchVault(id),
          getActiveVaultHandle: async () =>
            (await vault.getActiveVaultHandle()) ?? null,
          getSpecificVaultHandle: async (id) =>
            (await vault.getSpecificVaultHandle(id)) ?? null,
        },
        listVaults: () => vaultRegistry.listVaults(),
      }));

      serviceWorkerSession = registerServiceWorker();
      serviceWorkerSession.setVaultSessionActive(isVaultCacheSessionActive());

      if (browser) {
        crossTabBroadcaster = new CrossTabBroadcaster(appEventBus);
      }

      console.log("[Layout] Calling setupWindowGlobals");
      const featureGlobals = await loadFeatureWindowGlobals();

      setupWindowGlobals({
        searchStore,
        vault,
        vaultRegistry,
        helpStore,
        categories,
        onboardingStore,
        sessionModeStore,
        notificationStore,
        layoutUIStore,
        modalUIStore,
        discoveryPolicyStore,
        connectionModeStore,
        explorerUIStore,
        isEntityVisible,
        eventBus: appEventBus,
        ...featureGlobals,
      });

      if (import.meta.env.DEV || import.meta.env.VITE_STAGING === "true") {
        (window as any).worldStore = worldStore;
        void featureGlobals.oracle?.init();
      }
    })();
  });

  // A user who answered the goal invitation never takes the tour, so the
  // prompt asks whether they are onboarded at all (spec 175, FR-003a).
  const shouldConsiderVaultThemePrompt = (activeVaultId: string) =>
    themePromptGate({
      isBrowser: browser,
      isInitialized: vault.isInitialized,
      isDocumentVisible,
      activeVaultId,
      isDemoMode: sessionModeStore.isDemoMode,
      isGuestMode: sessionModeStore.isGuestMode,
      isLandingVisible: onboardingStore.isLandingPageVisible,
      dismissedWorldPage: onboardingStore.dismissedWorldPage,
      showChangelog: onboardingStore.showChangelog,
      hasSeenTour: helpStore.hasSeen("initial-onboarding"),
      goalInvitationResolved: onboardingStore.goalInvitation !== null,
      firstRunGuidanceActive: onboardingStore.firstRunGuidanceActive,
      activeTour: !!helpStore.activeTour,
      anyModalOpen: modalUIStore.isAnyModalOpen,
    });

  $effect(() => {
    const activeVaultId = vault.activeVaultId;

    if (
      !browser ||
      !vault.isInitialized ||
      !activeVaultId ||
      sessionModeStore.isDemoMode ||
      sessionModeStore.isGuestMode
    ) {
      vaultThemePromptStore.stopTracking();
      return;
    }

    if (!isDocumentVisible) {
      vaultThemePromptStore.pauseTracking();
      return;
    }

    vaultThemePromptStore.startTracking(activeVaultId);
  });

  async function loadFeatureWindowGlobals() {
    const isSpecialEnv =
      import.meta.env.DEV || import.meta.env.VITE_STAGING === "true";

    if (!isSpecialEnv) return {};

    const [{ canvasRegistry }, { graph }, { oracle }, { calendarStore }] =
      await Promise.all([
        import("#lib/stores/canvas-registry.svelte.js"),
        import("#lib/stores/graph.svelte.js"),
        import("#lib/stores/oracle.svelte.js"),
        import("#lib/stores/calendar.svelte.js"),
      ]);

    return { canvasRegistry, graph, oracle, calendarStore };
  }

  // Help Hash Navigation
  let helpHashTimer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    if (!helpStore.isInitialized || isPopup) return;
    const articleId = getHelpArticleIdFromHash(page.url.hash);
    if (!articleId || !HELP_ARTICLE_IDS.has(articleId)) return;
    let active = true;
    helpHashTimer = setTimeout(() => {
      helpHashTimer = undefined;
      if (active) helpStore.openHelpToArticle(articleId);
    }, 100);
    return () => {
      active = false;
      if (helpHashTimer) {
        clearTimeout(helpHashTimer);
        helpHashTimer = undefined;
      }
    };
  });

  // Demo Logic
  $effect(() => {
    const demoTheme = page.url.searchParams.get("demo");
    if (!demoTheme || demoTheme === lastDemoQueryParam) return;
    lastDemoQueryParam = demoTheme;
    if (!sessionModeStore.wasConverted) {
      demoService.startDemo(demoTheme);
    }
  });

  // Header Height CSS Var
  $effect(() => {
    if (!browser) return;

    if (mapFullscreen || !headerEl) {
      document.documentElement.style.setProperty("--header-height", "0px");
      return;
    }

    if (headerEl) {
      const updateHeight = () => {
        if (!headerEl) return;
        const height = headerEl.getBoundingClientRect().height;
        document.documentElement.style.setProperty(
          "--header-height",
          `${height}px`,
        );
      };
      updateHeight();
      const observer = new ResizeObserver(updateHeight);
      observer.observe(headerEl);
      return () => observer.disconnect();
    }
  });

  // First-time user: silently record the latest release as seen so brand-new
  // users never get a changelog popup on their very first launch.
  $effect(() => {
    if (
      browser &&
      vault.isInitialized &&
      !sessionModeStore.isDemoMode &&
      !onboardingStore.isLandingPageVisible &&
      !onboardingStore.lastSeenVersion
    ) {
      onboardingStore.markVersionAsSeen(releases[0]?.version ?? VERSION);
    }
  });

  // Theme discovery should happen after the user has some real time in the
  // vault, not immediately after creation or a single first edit.
  $effect(() => {
    const activeVaultId = vault.activeVaultId;
    const entityCount = vault.allEntities.length;

    if (
      !activeVaultId ||
      !shouldConsiderVaultThemePrompt(activeVaultId) ||
      !vaultThemePromptStore.shouldAutoPrompt(activeVaultId, entityCount)
    ) {
      return;
    }

    void themeStore.hasSavedThemeForVault(activeVaultId).then((hasTheme) => {
      if (
        !hasTheme &&
        vault.activeVaultId === activeVaultId &&
        shouldConsiderVaultThemePrompt(activeVaultId) &&
        vaultThemePromptStore.shouldAutoPrompt(
          activeVaultId,
          vault.allEntities.length,
        )
      ) {
        modalUIStore.openVaultThemePrompt(activeVaultId);
      }
    });
  });

  let lastRestoredVaultId = $state<string | null>(null);

  // Restore state once when vault is initialized and matches the active vault
  $effect(() => {
    const activeVaultId = vault.activeVaultId;
    if (
      browser &&
      vault.isInitialized &&
      activeVaultId &&
      activeVaultId !== lastRestoredVaultId
    ) {
      lastRestoredVaultId = activeVaultId;
      const key = `codex_vault_state_${activeVaultId}`;
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const state = JSON.parse(raw);

          // Restore selectedEntityId (if it still exists in the loaded vault's entities)
          if (
            state.selectedEntityId &&
            vault.entities[state.selectedEntityId]
          ) {
            vault.selectedEntityId = state.selectedEntityId;
          } else {
            vault.selectedEntityId = null;
          }

          // Restore Zen Mode state
          if (state.zenModeEntityId && vault.entities[state.zenModeEntityId]) {
            modalUIStore.zenModeEntityId = state.zenModeEntityId;
            modalUIStore.showZenMode = !!state.showZenMode;
            modalUIStore.zenModeActiveTab = toEntityDetailTab(
              state.zenModeActiveTab,
            );
          } else {
            modalUIStore.closeZenMode();
          }
        } else {
          vault.selectedEntityId = null;
          modalUIStore.closeZenMode();
        }
      } catch (e) {
        console.warn(
          `[StateSync] Failed to restore state for vault ${activeVaultId}:`,
          e,
        );
      }
    }
  });

  // Track changes to selectedEntityId or Zen Mode and PERSIST them
  $effect(() => {
    const activeVaultId = vault.activeVaultId;
    if (
      browser &&
      vault.isInitialized &&
      activeVaultId &&
      activeVaultId === lastRestoredVaultId
    ) {
      const selectedEntityId = vault.selectedEntityId;
      const showZenMode = modalUIStore.showZenMode;
      const zenModeEntityId = modalUIStore.zenModeEntityId;
      const zenModeActiveTab = modalUIStore.zenModeActiveTab;

      const key = `codex_vault_state_${activeVaultId}`;
      try {
        const state = {
          selectedEntityId,
          showZenMode,
          zenModeEntityId,
          zenModeActiveTab,
        };
        localStorage.setItem(key, JSON.stringify(state));
      } catch (e) {
        console.warn(
          `[StateSync] Failed to persist state for vault ${activeVaultId}:`,
          e,
        );
      }
    }
  });

  // On mobile, show a dedicated bottom sheet instead of opening the drawer.
  $effect(() => {
    if (modalUIStore.pendingCreateEntity && layoutUIStore.isMobile) {
      modalUIStore.pendingCreateEntity = false;
      modalUIStore.showMobileCreateSheet = true;
    }
  });

  // Deferred inert / aria-hidden state to prevent focus-hiding warnings
  let isBackgroundInert = $state(false);
  $effect(() => {
    if (anyModalOpen) {
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        activeEl instanceof HTMLElement &&
        activeEl !== document.body
      ) {
        activeEl.blur();
      }
      isBackgroundInert = true;
    } else {
      isBackgroundInert = false;
    }
  });

  // Keyboard Shortcuts
  const handleKeydown = useGlobalShortcuts({
    canUseQuickNote: !sessionModeStore.isGuestMode,
    searchStore,
    modalUIStore,
    quickNoteStore,
    oracle,
    sharedMode: { toggle: () => soloPlayGuard.toggleSharedMode() },
  });
</script>

<svelte:window onkeydown={handleKeydown} />
<svelte:document
  onvisibilitychange={() => (isDocumentVisible = !document.hidden)}
></svelte:document>
<svelte:head>
  <title>Codex Cryptica | AI RPG Campaign Manager</title>
  <meta
    name="description"
    content="AI-assisted, local-first RPG campaign manager. Organize your lore, visualize your world's knowledge graph, and generate content with OpenAI/Luna."
  />
</svelte:head>
<NavigationShortcuts />

<div
  class="h-[var(--app-viewport-height)] bg-chrome-bg text-chrome-text flex flex-col font-body app-layout"
>
  <!-- Background content — inert when any modal is open so keyboard/AT cannot reach it -->
  <div
    class="contents"
    inert={isBackgroundInert || undefined}
    aria-hidden={isBackgroundInert || undefined}
  >
    <NotificationToast />

    {#if !isPopup && !isZenPopout}
      <DeferredLayoutHosts includeOnboarding={!isPopup} />
    {/if}

    {#if !isPopup && !mapFullscreen && !isZenPopout}
      {#if coldWelcome}
        <header
          class="chrome-shield w-full border-b border-chrome-border bg-chrome-surface/80 backdrop-blur-md py-3 sticky top-0 z-50 shrink-0"
          data-testid="cold-welcome-header"
        >
          <div
            class="max-w-7xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-4"
          >
            <a
              href={resolve("")}
              class="flex items-center gap-2 group min-w-0"
              data-testid="cold-welcome-wordmark"
            >
              <span
                aria-hidden="true"
                class="icon-[lucide--castle] text-chrome-accent w-5 h-5 shrink-0 transition-transform group-hover:rotate-12"
              ></span>
              <span
                class="font-header font-bold text-sm uppercase tracking-[0.2em] text-chrome-text group-hover:text-chrome-accent transition-colors whitespace-nowrap truncate"
              >
                Codex Cryptica
              </span>
            </a>
            <nav
              aria-label="Explore"
              class="flex items-center gap-5 text-sm font-header text-chrome-text"
            >
              <a
                href={resolve("/(marketing)/explore")}
                class="hover:underline underline-offset-4 transition-colors"
              >
                Explore
              </a>
              <a
                href={resolve("/(marketing)/generators")}
                class="hover:underline underline-offset-4 transition-colors"
              >
                Generators
              </a>
            </nav>
          </div>
        </header>
      {:else}
        <AppHeader bind:isMobileMenuOpen bind:headerEl />
        {#if sessionModeStore.isDemoMode}
          <MobileDemoBanner />
        {/if}
        <SoloSessionBar />
      {/if}
    {/if}

    <div
      class="flex-1 flex flex-col-reverse md:flex-row min-h-0 relative overflow-hidden"
    >
      <ShellNav {nav} />

      <main
        class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        {#if nav.phone}
          <WorldSwitcher />
        {/if}
        <!-- Tailwind provides this utility; Fallow cannot resolve generated v4 classes here. -->
        <!-- fallow-ignore-next-line css-broken-reference -->
        <div
          bind:this={routeContentEl}
          class="min-h-0 min-w-0 flex-1 flex flex-col h-full overflow-auto outline-none"
          tabindex="-1"
          inert={(isEntityExplorerWorkspace &&
            !!layoutUIStore.focusedEntityId) ||
            undefined}
          aria-hidden={(isEntityExplorerWorkspace &&
            !!layoutUIStore.focusedEntityId) ||
            undefined}
          data-testid="layout-route-content"
        >
          {@render children()}
        </div>

        {#if isEntityExplorerWorkspace && layoutUIStore.focusedEntityId}
          <div
            class="absolute inset-0 z-[60] min-h-0 min-w-0 overflow-hidden bg-theme-bg"
            data-testid="entity-explorer-workspace-overlay"
          >
            <EntityExplorerWorkspace entityId={layoutUIStore.focusedEntityId} />
          </div>
        {/if}
      </main>
    </div>
  </div>

  <!-- Modals rendered outside the inert wrapper -->
  {#if !isPopup}
    <GlobalModalProvider bind:isMobileMenuOpen />
  {/if}

  {#if !isPopup && !sessionModeStore.isGuestMode}
    <QuickNoteScratchpad />
  {/if}

  {#if sessionModeStore.isGuestMode && mapSession && VTTSharedImageLightbox}
    <VTTSharedImageLightbox
      imageState={mapSession.sharedTokenImage}
      onClose={() => mapSession.clearSharedTokenImage()}
    />
  {/if}
</div>

<FatalErrorOverlay />

<style>
  .app-layout {
    font-family: var(--font-body, ui-sans-serif);
  }
</style>
