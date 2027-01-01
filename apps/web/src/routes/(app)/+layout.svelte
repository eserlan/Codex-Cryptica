<script lang="ts">
  import "../../app.css";
  import "virtual:codex-app-icons.css";
  import { initializeLayoutBrowser } from "./layout-browser.svelte.js";
  import { initializeLayoutMap } from "./layout-map.svelte.js";
  import LayoutHeader from "./LayoutHeader.svelte";
  import LayoutWorkspace from "./LayoutWorkspace.svelte";
  import { initializeLayoutBootstrap } from "./layout-bootstrap.svelte.js";
  import { initializeLayoutOnboarding } from "./layout-onboarding.svelte.js";
  import { initializeLayoutVaultState } from "./layout-vault-state.svelte.js";
  import { browser, building } from "$app/env";
  import { basePath } from "#lib/utils/base-path.js";
  import { page } from "$app/state";
  import { searchStore } from "#lib/stores/search.svelte.js";
  import { quickNoteStore } from "#lib/stores/quicknote.svelte.js";
  import NotificationToast from "#lib/components/layout/NotificationToast.svelte";
  import FatalErrorOverlay from "#lib/components/layout/FatalErrorOverlay.svelte";
  import PhoneTopBar from "#lib/components/layout/PhoneTopBar.svelte";
  import ShellNav from "#lib/components/layout/ShellNav.svelte";
  import {
    isColdWelcomeVisible,
    isMapFullscreen,
    shellNav,
  } from "#lib/components/layout/shell-nav.js";
  import GlobalModalProvider from "#lib/components/modals/GlobalModalProvider.svelte";
  import QuickNoteScratchpad from "#lib/components/quicknote/QuickNoteScratchpad.svelte";
  import NavigationShortcuts from "#lib/components/layout/NavigationShortcuts.svelte";
  import DeferredLayoutHosts from "#lib/components/layout/DeferredLayoutHosts.svelte";
  import { mapControlsUIStore } from "#lib/stores/ui/map-controls-ui.svelte.js";
  import { useGlobalShortcuts } from "#lib/hooks/useGlobalShortcuts.svelte.js";
  import { soloPlayGuard } from "#lib/stores/ui/solo-play-state.svelte.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { guidedModeStore } from "#lib/stores/ui/guided-mode.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { providePhoneChrome } from "#lib/stores/ui/phone-chrome.svelte.js";
  import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
  import { oracleShell } from "#lib/stores/oracle/shell-facade.svelte.js";

  let { children } = $props();

  // State
  let isMobileMenuOpen = $state(false);
  let headerEl = $state<HTMLElement>();
  let routeContentEl = $state<HTMLElement>();
  const phoneChrome = providePhoneChrome();
  const mapFeatures = initializeLayoutMap();
  let isDocumentVisible = $state(true);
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
      vttEnabled: !!mapFeatures.session?.vttEnabled,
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

  initializeLayoutBootstrap(
    () => isPopup,
    (visible) => {
      isDocumentVisible = visible;
    },
  );
  initializeLayoutOnboarding(
    () => isPopup,
    () => isDocumentVisible,
  );
  initializeLayoutVaultState();

  // On mobile, show a dedicated bottom sheet instead of opening the drawer.
  $effect(() => {
    if (modalUIStore.pendingCreateEntity && layoutUIStore.isMobile) {
      modalUIStore.pendingCreateEntity = false;
      modalUIStore.showMobileCreateSheet = true;
    }
  });

  const browserState = initializeLayoutBrowser(
    () => routeContentEl,
    () => headerEl,
    () => mapFullscreen,
    () => anyModalOpen,
    () => phoneChrome.hidden,
  );

  // A new page starts with its bars in place.
  $effect(() => {
    void page.url.pathname;
    phoneChrome.show();
  });

  // Path B ChatGPT image handoff deep link (?imageTransfer=<transferId>).
  $effect(() => {
    if (!browser || isPopup || sessionModeStore.isGuestMode) return;
    const transferId = page.url.searchParams.get("imageTransfer")?.trim();
    if (!transferId) return;
    const cleaned = new URL(page.url.href);
    cleaned.searchParams.delete("imageTransfer");
    window.history.replaceState(window.history.state, "", cleaned.toString());
    void import("#lib/stores/chat-bridge.svelte.js")
      .then(({ chatBridgeStore }) =>
        chatBridgeStore.handleHandoffParam(transferId),
      )
      .catch(() => undefined);
  });

  // The link on the relay's sign-in page (#connect=<ticket>).
  $effect(() => {
    if (!browser || isPopup) return;
    const ticket = page.url.hash.match(/^#connect=([0-9a-f.-]+)$/)?.[1];
    if (!ticket) return;
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, "", pathname + search);
    void import("#lib/stores/chat-bridge-connect.svelte.js")
      .then(({ chatBridgeConnect }) => chatBridgeConnect.open(ticket))
      .catch(() => undefined);
  });

  // Keyboard Shortcuts
  const handleKeydown = useGlobalShortcuts({
    canUseQuickNote: !sessionModeStore.isGuestMode,
    searchStore,
    modalUIStore,
    quickNoteStore,
    oracle: oracleShell,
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
    content="AI-assisted, local-first RPG campaign manager. Organize your lore, visualize your world's knowledge graph, and generate content with AI."
  />
</svelte:head>
<NavigationShortcuts />

<div
  class="h-[var(--app-viewport-height)] bg-chrome-bg text-chrome-text flex flex-col font-body app-layout"
>
  <!-- Outside the inert wrapper: a message about an open dialog must still be announced and dismissable -->
  <NotificationToast />

  <!-- Background content — inert when any modal is open so keyboard/AT cannot reach it -->
  <div
    class="contents"
    inert={browserState.isBackgroundInert || undefined}
    aria-hidden={browserState.isBackgroundInert || undefined}
  >
    {#if !isPopup && !isZenPopout}
      <DeferredLayoutHosts includeOnboarding={!isPopup} />
    {/if}

    <PhoneTopBar screenTop class="bg-chrome-surface">
      <LayoutHeader
        visible={!isPopup && !mapFullscreen && !isZenPopout}
        {coldWelcome}
        bind:isMobileMenuOpen
        bind:headerEl
      />
    </PhoneTopBar>

    <div
      class="flex-1 flex flex-col-reverse md:flex-row min-h-0 relative overflow-hidden"
    >
      <ShellNav {nav} />

      <LayoutWorkspace
        phone={nav.phone}
        {isEntityExplorerWorkspace}
        bind:routeContentEl
        {children}
      />
    </div>
  </div>

  <!-- Modals rendered outside the inert wrapper -->
  {#if !isPopup}
    <GlobalModalProvider bind:isMobileMenuOpen />
  {/if}

  {#if !isPopup && !sessionModeStore.isGuestMode}
    <QuickNoteScratchpad />
  {/if}

  {#if sessionModeStore.isGuestMode && mapFeatures.session && mapFeatures.Lightbox}
    <mapFeatures.Lightbox
      imageState={mapFeatures.session.sharedTokenImage}
      onClose={() => mapFeatures.session.clearSharedTokenImage()}
    />
  {/if}
</div>

<FatalErrorOverlay />

<style>
  .app-layout {
    font-family: var(--font-body, ui-sans-serif);
  }
</style>
