<script lang="ts">
  import { onMount, tick } from "svelte";
  import { resolve } from "$app/paths";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { readVaultBootSnapshot } from "#lib/stores/vault/boot-diagnostics.svelte.js";
  import { page } from "$app/state";
  import { fade } from "svelte/transition";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import { demoService } from "#lib/services/demo.js";
  import { building, browser } from "$app/env";
  import { SCHEMA_ORG } from "#lib/config/index.js";
  import { safeJsonLd } from "#lib/utils/json-ld.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import { onboardingFunnel } from "#lib/app/onboarding/onboarding-funnel.js";
  import { handoffAfterPublicImport } from "#lib/app/onboarding/public-import-handoff.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
  import { focusEntity } from "#lib/stores/ui/navigation.js";
  import {
    seoImportService,
    type PendingImportResult,
    type VaultPickerOption,
  } from "#lib/services/seo/import-handler.js";
  import {
    PENDING_IMPORT_KEY,
    subscribeCrossTabPendingImportClear,
  } from "#lib/services/seo/pending-import-claim.js";
  import { readPendingStorageSafe } from "#lib/services/seo/storage-errors.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { postImportContextStore } from "#lib/stores/ui/post-import-context.svelte.js";
  import PendingImportNotice from "#lib/components/PendingImportNotice.svelte";
  import PendingImportVaultPicker from "#lib/components/PendingImportVaultPicker.svelte";
  import VaultStartupRecovery from "#lib/components/vault/VaultStartupRecovery.svelte";
  import WelcomeGraphPreview from "#lib/components/welcome/WelcomeGraphPreview.svelte";
  import { isVersionSkewError } from "../../hooks.client";
  import {
    trackWelcomeFirstClick,
    type WelcomeAction,
  } from "#lib/services/analytics/welcome-first-click.js";

  // "Open Existing Vault" dismisses the landing page and opens the vault
  // switcher with the matching intent.
  const openVaultFromWelcome = (intent: "open") => {
    trackWelcomeFirstClick("open_vault");
    onboardingStore.dismissLandingPage();
    modalUIStore.openVaultSwitcher(intent);
  };

  // Which of the five things on this screen a visitor picks first, once per
  // visitor, and nothing after it. See welcome-first-click.ts for why this one
  // surface is instrumented when the rest of the app is not.
  const startDemoFromWelcome = (theme: string, action: WelcomeAction) => {
    trackWelcomeFirstClick(action);
    demoService.startDemo(theme);
  };

  // Guided Mode (#1909): the primary "create" path leans into Quick Start
  // rather than jumping straight to the vault switcher's blank-vault form. A
  // fully empty vault is still reachable via "Open Existing Vault" → NEW VAULT.
  // Tracked on modalUIStore (not local state) so the first-run orchestrator
  // sees it and doesn't stack the onboarding tour on top of Quick Start.
  const openQuickStartFromWelcome = (action: WelcomeAction = "quick_start") => {
    trackWelcomeFirstClick(action);
    onboardingStore.dismissLandingPage();
    modalUIStore.openQuickStartModal();
  };

  const isSpecialEnv =
    import.meta.env.DEV || import.meta.env.VITE_STAGING === "true";

  const demoThemes = [
    "vampire",
    "sci-fi",
    "cyberpunk",
    "wasteland",
    "modern",
    "space opera",
    "starfleet",
    "post-nuclear",
  ];
  const agenticProofPoints = [
    {
      icon: "icon-[lucide--hard-drive]",
      label: "Local-first vault",
      copy: "Your campaign lives in browser-local storage, not a hosted notes silo.",
    },
    {
      icon: "icon-[lucide--network]",
      label: "Spatial lore graph",
      copy: "Connect people, places, factions, secrets, maps, and timelines visually.",
    },
    {
      icon: "icon-[lucide--sparkles]",
      label: "Optional AI",
      copy: "Use the Lore Oracle when helpful; the vault works without AI or an account.",
    },
  ];
  const schemaOrgString = $derived(safeJsonLd(SCHEMA_ORG));

  function classifyChunkFailure(error: unknown): string {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return "offline";
    }
    if (isVersionSkewError(error)) {
      return "version_skew";
    }
    return "chunk_load_failed";
  }

  const logChunkError = (name: string, error: unknown) => {
    const reason = classifyChunkFailure(error);
    if (isSpecialEnv) {
      console.error(`Failed to load ${name} (${reason})`);
    } else {
      import("#lib/stores/debug.svelte.js")
        .then((m) => {
          if (m?.debugStore) {
            m.debugStore.error(`Failed to lazy-load component: ${name}`, {
              reason,
            });
          }
        })
        .catch(() => {
          console.error(`Failed to lazy-load component: ${name} (${reason})`);
        });
    }
  };

  let graphChunkStatus = $state<"idle" | "loading" | "loaded" | "error">(
    "idle",
  );
  let graphChunkReason = $state<string | undefined>(undefined);
  let graphChunkInFlight: Promise<void> | null = null;

  function loadGraphView() {
    if (GraphView || graphChunkInFlight) return;
    graphChunkStatus = "loading";
    graphChunkReason = undefined;
    graphChunkInFlight = import("../../lib/components/GraphView.svelte")
      .then((m) => {
        GraphView = m?.default ?? null;
        if (GraphView) {
          graphChunkStatus = "loaded";
        } else {
          graphChunkStatus = "error";
          graphChunkReason = "chunk_load_failed";
        }
      })
      .catch((err) => {
        graphChunkStatus = "error";
        graphChunkReason = classifyChunkFailure(err);
        logChunkError("GraphView", err);
      })
      .finally(() => {
        graphChunkInFlight = null;
      });
  }

  // Lazy load components when needed using relative paths for reliable resolution
  function loadHeavyComponents() {
    if (!GraphView && graphChunkStatus === "idle") {
      loadGraphView();
    }
    if (!FrontPage) {
      import("../../lib/components/world/FrontPage.svelte")
        .then((m) => (FrontPage = m?.default))
        .catch((err) => {
          logChunkError("FrontPage", err);
          // Release GoalInvitation if FrontPage fails to load (#5623).
          onboardingStore.dismissedWorldPage = true;
        });
    }
    if (!EntityDetailPanel) {
      import("../../lib/components/EntityDetailPanel.svelte")
        .then((m) => (EntityDetailPanel = m?.default))
        .catch((err) => logChunkError("EntityDetailPanel", err));
    }
    if (!EmbeddedEntityView) {
      import("../../lib/components/entity/EmbeddedEntityView.svelte")
        .then((m) => (EmbeddedEntityView = m?.default))
        .catch((err) => logChunkError("EmbeddedEntityView", err));
    }
    if (!GuestChatPanel) {
      import("../../lib/components/guest/GuestChatPanel.svelte")
        .then((m) => (GuestChatPanel = m?.default))
        .catch((err) => logChunkError("GuestChatPanel", err));
    }
  }

  // Dynamic imports for heavy components
  let GraphView = $state<any>(null);
  let FrontPage = $state<any>(null);
  let EntityDetailPanel = $state<any>(null);
  let EmbeddedEntityView = $state<any>(null);
  let GuestChatPanel = $state<any>(null);

  let selectedEntity = $derived.by(() => {
    const id = vault.selectedEntityId;
    return id ? vault.entities[id] : null;
  });

  const dismissFrontPageOverlay = () => {
    onboardingStore.dismissWorldPage();
  };

  const handleFrontPageOverlayKeydown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      // 0. Any open modal owns Escape. Modals attach their own window-level
      // listeners, and stopPropagation cannot help — every listener sits on
      // window — so this handler has to stand down, or it deselects the entity
      // behind whichever modal the user was actually dismissing. Reading the
      // store's own aggregate rather than naming modals keeps that true for
      // ones added later.
      if (modalUIStore.isAnyModalOpen || pendingVaultSelection) return;

      // 1. If an entity is focused (EmbeddedEntityView), close it
      if (layoutUIStore.mainViewMode === "focus") {
        focusEntity(null);
        return;
      }

      // 2. If an entity is selected in the graph (EntityDetailPanel), deselect it
      if (vault.selectedEntityId) {
        vault.selectedEntityId = null;
        return;
      }

      // 3. If the front page is visible, dismiss it
      if (
        !onboardingStore.isLandingPageVisible &&
        !onboardingStore.dismissedWorldPage &&
        !selectedEntity
      ) {
        dismissFrontPageOverlay();
      }
    }
  };

  // Check if we're in guest/share mode - guard for prerendering
  const shareId = $derived(
    building ? null : page.url.searchParams.get("shareId"),
  );
  const isGuestMode = $derived(!!shareId);

  let importFailed = $state(false);
  let importErrorMessage = $state<string | null>(null);
  let isRetryingImport = $state(false);
  let pendingVaultSelection = $state<{
    vaults: VaultPickerOption[];
    draftSummary: { count: number; rootTitle: string };
  } | null>(null);
  let pendingImportDeferredToPicker = $state(false);
  let pickerErrorMessage = $state<string | null>(null);
  let isPickerSubmitting = $state(false);
  let pendingImportPrimaryButton = $state<HTMLButtonElement | null>(null);

  function clearPendingImportUI() {
    importFailed = false;
    importErrorMessage = null;
    pendingVaultSelection = null;
    pendingImportDeferredToPicker = false;
    pickerErrorMessage = null;
    if (onboardingStore.publicImportHandoff === "pending") {
      onboardingStore.publicImportHandoff = null;
    }
  }

  function handleImportResult(result: PendingImportResult) {
    importFailed = result.status === "failed";
    importErrorMessage = result.status === "failed" ? result.message : null;
    if (result.status === "needs_vault_selection") {
      pendingVaultSelection = {
        vaults: result.vaults,
        draftSummary: result.draftSummary,
      };
      pendingImportDeferredToPicker = false;
      pickerErrorMessage = null;
    } else {
      pendingVaultSelection = null;
      pendingImportDeferredToPicker = false;
      pickerErrorMessage = null;
    }
    onboardingStore.publicImportHandoff = handoffAfterPublicImport(result);
    if (result.status === "imported") {
      onboardingStore.dismissLandingPage();
      onboardingStore.dismissWorldPage();
      postImportContextStore.recordImport({
        entityId: result.rootId,
        vaultId: vault.activeVaultId ?? null,
        sourceGeneratorType: result.sourceGeneratorType,
        importedCount: result.count,
        isFirstRunVault: result.isFirstRunVault,
      });
      notificationStore.notify(
        result.count > 1
          ? `Added ${result.count} entries to ${result.vaultName}`
          : `Added "${result.rootTitle}" to ${result.vaultName}`,
        "success",
      );
    } else if (result.status === "invalid") {
      notificationStore.notify(
        "The generated draft couldn't be read, so nothing was added. Go back to the generator and try again.",
        "error",
      );
    }
  }

  async function selectVaultForPendingImport(vaultId: string) {
    if (isPickerSubmitting) return;
    isPickerSubmitting = true;
    pickerErrorMessage = null;
    onboardingStore.publicImportHandoff = "pending";
    try {
      const result = await seoImportService.checkAndHandlePendingImport({
        targetVaultId: vaultId,
        isRetry: true,
      });
      if (result.status === "failed" && pendingVaultSelection) {
        pickerErrorMessage = result.message;
        return;
      }
      handleImportResult(result);
    } finally {
      isPickerSubmitting = false;
    }
  }

  async function cancelVaultSelection() {
    if (isPickerSubmitting) return;
    pendingVaultSelection = null;
    pickerErrorMessage = null;
    pendingImportDeferredToPicker = true;
    onboardingStore.publicImportHandoff = "pending";
    await tick();
    pendingImportPrimaryButton?.focus();
  }

  async function retryImport() {
    isRetryingImport = true;
    onboardingStore.publicImportHandoff = "pending";
    try {
      handleImportResult(
        await seoImportService.checkAndHandlePendingImport({ isRetry: true }),
      );
    } finally {
      isRetryingImport = false;
    }
  }

  function discardImport() {
    const result = seoImportService.discardPendingImport();
    if (result && result.ok === false) {
      importFailed = true;
      importErrorMessage = result.message;
      notificationStore.notify(result.message, "error");
      return;
    }
    clearPendingImportUI();
  }

  onMount(() => {
    // Funnel: the welcome/marketing layer is the top of the onboarding funnel.
    if (!isGuestMode && onboardingStore.isLandingPageVisible) {
      onboardingFunnel.track("welcome_shown");
    }

    // Suppress guide immediately if arriving from the importer — before the
    // async import completes, so the guide never flashes over the vault.
    if (readPendingStorageSafe(PENDING_IMPORT_KEY)) {
      onboardingStore.publicImportHandoff = "pending";
      onboardingStore.dismissLandingPage();
      onboardingStore.dismissWorldPage();
    }

    // Check for pending import from generator onboarding funnel
    void seoImportService
      .checkAndHandlePendingImport()
      .then(handleImportResult);

    // Dismiss stale picker/notice if another browser tab completes or discards
    // the same pending draft.
    const stopCrossTabSync =
      subscribeCrossTabPendingImportClear(clearPendingImportUI);

    // Eagerly prefetch the heavy components in the background a second after boot
    // to eliminate the 10-15s dev-mode lag when clicking an entity for the first time.
    const prefetchTimer = setTimeout(() => {
      loadHeavyComponents();
    }, 1000);

    return () => {
      clearTimeout(prefetchTimer);
      stopCrossTabSync();
    };
  });

  const boot = $derived(readVaultBootSnapshot(vault.bootDiagnostics));
  const chunkDiagnosticSummary = $derived.by(() => {
    const base = boot.summary ?? "Area: graph";
    return graphChunkReason
      ? `${base}\nGraph chunk error: ${graphChunkReason}`
      : base;
  });
  const isShowingAppSurface = $derived(
    !onboardingStore.isLandingPageVisible ||
      (!building && page.url.searchParams.has("demo")) ||
      isGuestMode,
  );

  // Consolidate reactive pre-loading and fallback loading into a single effect
  // to prevent race conditions during dynamic imports.
  $effect(() => {
    const isSkippingLanding =
      browser && (!onboardingStore.isLandingPageVisible || isGuestMode);
    const isVaultReady = vault.isInitialized || isGuestMode;

    if (
      (isSkippingLanding || isVaultReady) &&
      ((!GraphView && graphChunkStatus === "idle") ||
        !FrontPage ||
        !EntityDetailPanel ||
        !EmbeddedEntityView ||
        !GuestChatPanel)
    ) {
      loadHeavyComponents();
    }
  });
</script>

<svelte:head>
  {#if !isGuestMode && (building || !page.url.searchParams.has("demo"))}
    <title
      >Codex Cryptica — Local-First RPG Campaign Manager & Worldbuilding Tool</title
    >
    <meta
      name="description"
      content="Codex Cryptica is a free, local-first RPG campaign manager and worldbuilding tool for GMs: private Markdown notes, visual lore graphs, timelines, offline prep, and optional AI — all in your browser."
    />
    <link rel="canonical" href="https://codexcryptica.com/" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Codex Cryptica" />
    <meta
      property="og:title"
      content="Codex Cryptica — Local-First RPG Campaign Manager & Worldbuilding Tool"
    />
    <meta
      property="og:description"
      content="Codex Cryptica is a free, local-first RPG campaign manager and worldbuilding tool for GMs: private Markdown notes, visual lore graphs, timelines, offline prep, and optional AI — all in your browser."
    />

    <meta property="og:url" content="https://codexcryptica.com/" />

    <meta
      property="og:image"
      content="https://assets.codexcryptica.com/screenshots/living-lore-graph.png"
    />
    <meta
      property="og:image:alt"
      content="Codex Cryptica campaign vault showing an interactive knowledge graph and note editor"
    />
    <meta property="og:image:width" content="1600" />
    <meta property="og:image:height" content="1000" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta
      name="twitter:title"
      content="Codex Cryptica — Local-First RPG Campaign Manager & Worldbuilding Tool"
    />
    <meta
      name="twitter:description"
      content="Codex Cryptica is a free, local-first RPG campaign manager and worldbuilding tool for GMs: private Markdown notes, visual lore graphs, timelines, offline prep, and optional AI — all in your browser."
    />
    <meta
      name="twitter:image"
      content="https://assets.codexcryptica.com/screenshots/living-lore-graph.png"
    />
    <meta
      name="twitter:image:alt"
      content="Codex Cryptica campaign vault showing an interactive knowledge graph and note editor"
    />
  {/if}
  {#if !isGuestMode && onboardingStore.isLandingPageVisible && (building || !page.url.searchParams.has("demo"))}
    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
    {@html `<scr` +
      `ipt type="application/ld+json">${schemaOrgString}</scr` +
      `ipt>`}
  {/if}
</svelte:head>

<svelte:window onkeydown={handleFrontPageOverlayKeydown} />

{#snippet pendingImportNotice()}
  {#if pendingVaultSelection}
    <PendingImportVaultPicker
      vaults={pendingVaultSelection.vaults}
      draftTitle={pendingVaultSelection.draftSummary.rootTitle}
      draftCount={pendingVaultSelection.draftSummary.count}
      isSubmitting={isPickerSubmitting}
      errorMessage={pickerErrorMessage}
      onSelectVault={selectVaultForPendingImport}
      onCancel={cancelVaultSelection}
    />
  {/if}
  {#if importFailed || pendingImportDeferredToPicker}
    <PendingImportNotice
      isRetrying={isRetryingImport}
      bind:primaryButtonRef={pendingImportPrimaryButton}
      message={pendingImportDeferredToPicker
        ? "Choose a vault to finish adding it, or discard it."
        : importErrorMessage}
      actionLabel={pendingImportDeferredToPicker ? "Choose vault" : "Retry"}
      onRetry={retryImport}
      onDiscard={discardImport}
    />
  {/if}
{/snippet}

{@render pendingImportNotice()}

<div
  class="flex h-full min-h-0 bg-chrome-bg text-chrome-text overflow-hidden relative"
  data-testid="app-route-shell"
>
  <div class="flex-1 relative overflow-hidden">
    {#if !layoutUIStore.isEntityExplorerWorkspace && layoutUIStore.mainViewMode === "focus" && layoutUIStore.focusedEntityId && EmbeddedEntityView}
      <EmbeddedEntityView entityId={layoutUIStore.focusedEntityId} />
    {:else if layoutUIStore.mainViewMode === "guest-chat" && GuestChatPanel}
      <div class="absolute inset-0 p-4 md:p-6 bg-chrome-bg">
        <GuestChatPanel />
      </div>
    {:else if isShowingAppSurface}
      {#if !isGuestMode && !vault.isInitialized && (boot.status === "failed" || boot.status === "timed_out")}
        <div
          class="absolute inset-0 bg-chrome-bg flex items-center justify-center p-4"
        >
          <VaultStartupRecovery
            mode={boot.status === "timed_out"
              ? "vault-stalled"
              : "vault-failed"}
            area="graph"
            phase={boot.phase}
            errorCode={boot.errorCode}
            isRetrying={false}
            diagnosticSummary={boot.summary}
            onRetry={() => vault.retryInit?.()}
          />
        </div>
      {:else if graphChunkStatus === "error"}
        <div
          class="absolute inset-0 bg-chrome-bg flex items-center justify-center p-4"
        >
          <VaultStartupRecovery
            mode="chunk-failed"
            area="graph"
            errorCode={graphChunkReason}
            isRetrying={false}
            diagnosticSummary={chunkDiagnosticSummary}
            onRetry={loadGraphView}
            secondaryHref={resolve("/(app)/table")}
            secondaryLabel="Open Entity Table"
          />
        </div>
      {:else if GraphView && (vault.isInitialized || isGuestMode)}
        {#key vault.activeVaultId}
          <GraphView bind:selectedId={vault.selectedEntityId} />
        {/key}
      {:else}
        <div
          class="absolute inset-0 bg-chrome-bg flex items-center justify-center"
          aria-hidden="true"
        >
          <div
            class="text-theme-text font-mono text-xs animate-pulse uppercase tracking-widest"
          >
            {themeStore.resolveJargon("graph_loading")}
          </div>
        </div>
      {/if}
    {/if}
  </div>

  {#if EntityDetailPanel}
    <EntityDetailPanel
      entity={selectedEntity}
      onClose={() => (vault.selectedEntityId = null)}
    />
  {/if}

  <!-- Vault Front Page Overlay -->
  {#if FrontPage && vault.isInitialized && onboardingStore.skipWelcomeScreen && !onboardingStore.dismissedWorldPage && !selectedEntity}
    <div
      data-testid="front-page-overlay"
      class={`absolute inset-0 z-40 overflow-y-auto p-4 md:p-6 bg-theme-bg/96 backdrop-blur-sm ${selectedEntity ? "pointer-events-none" : ""}`}
      style:background-image="var(--bg-texture-overlay)"
      role="button"
      tabindex="0"
      aria-label="Dismiss front page"
      onclick={(event) => {
        if (event.currentTarget === event.target) {
          dismissFrontPageOverlay();
        }
      }}
      onkeydown={(event) => {
        if (
          (event.key === "Enter" || event.key === " ") &&
          event.target === event.currentTarget
        ) {
          event.preventDefault();
          dismissFrontPageOverlay();
        }
      }}
      transition:fade
    >
      <div class="max-w-7xl mx-auto w-full pb-20 md:pb-0">
        {#key vault.activeVaultId}
          <FrontPage onClose={dismissFrontPageOverlay} />
        {/key}
      </div>
      <!-- Sticky "Enter your world" footer — mobile-only, so the overlay is always dismissible (#1298) -->
      <div
        class="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-theme-bg/90 backdrop-blur-sm border-t border-theme-border/40"
        style="padding: 0.75rem 0.75rem calc(0.75rem + env(safe-area-inset-bottom))"
      >
        <button
          class="w-full flex items-center justify-center gap-2 rounded-xl bg-theme-primary text-theme-bg font-bold uppercase tracking-wider text-sm py-3 transition active:scale-95"
          onclick={dismissFrontPageOverlay}
          data-testid="enter-world-button"
        >
          Enter your world
          <span aria-hidden="true" class="icon-[lucide--arrow-right] h-4 w-4"
          ></span>
        </button>
      </div>
    </div>
  {/if}

  <!-- Marketing Layer -->
  {#if !isGuestMode && onboardingStore.isLandingPageVisible && (building || !page.url.searchParams.has("demo"))}
    <div
      class="marketing-layer absolute inset-0 z-30 bg-theme-bg backdrop-blur-sm overflow-y-auto"
      transition:fade
    >
      <div
        class="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-20 md:py-10 flex flex-col min-h-full justify-start items-center"
        style="padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 5rem)"
      >
        <section class="mb-10 md:mb-14 w-full">
          <div
            class="mx-auto flex w-full max-w-6xl flex-col items-center text-center"
          >
            <div
              class="inline-flex items-center gap-2 px-3.5 py-1.5 mb-3 border border-theme-primary/40 bg-theme-primary/10 rounded-full text-micro sm:text-meta md:text-sm font-mono text-theme-text uppercase tracking-[0.1em]"
            >
              <span
                class="w-1.5 h-1.5 rounded-full bg-theme-primary/60 animate-pulse"
              ></span>
              No account needed • Works offline
            </div>
            <h1
              class="text-3xl sm:text-4xl md:text-5xl lg:text-6xl xl:text-7xl font-bold text-theme-primary/90 font-header tracking-tight mb-3 md:mb-4 leading-tight"
            >
              Private RPG Lore Vault
            </h1>
            <p
              class="text-sm sm:text-base md:text-lg lg:text-xl xl:text-2xl text-theme-muted max-w-3xl mx-auto leading-relaxed mb-5 md:mb-6 font-body font-light"
            >
              Private Markdown notes, visual lore graphs, and timelines for GMs.
              Free, offline-capable, no account.
            </p>
          </div>

          <section
            aria-labelledby="living-lore-graph"
            class="mx-auto flex w-full max-w-6xl flex-col items-center"
          >
            <div
              class="flex w-full max-w-5xl flex-col items-stretch justify-center gap-3 sm:flex-row sm:flex-wrap sm:items-center"
            >
              <button
                type="button"
                onclick={() => openQuickStartFromWelcome("quick_start")}
                class="group w-full sm:w-auto px-12 py-4 md:py-4 bg-theme-primary text-theme-on-primary font-bold uppercase font-header tracking-[0.2em] text-sm rounded-lg hover:shadow-[0_0_30px_var(--color-accent-primary)] transition-all active:scale-95 flex items-center justify-center gap-2"
                data-testid="welcome-quick-start-button"
              >
                <span class="icon-[lucide--sparkles] w-4 h-4" aria-hidden="true"
                ></span>
                Quick Start World
              </button>
              <button
                type="button"
                onclick={() => startDemoFromWelcome("fantasy", "demo")}
                class="w-full sm:w-auto px-8 py-4 border border-theme-border text-theme-text hover:bg-theme-surface/60 hover:border-theme-primary/60 font-bold uppercase font-header tracking-[0.18em] text-xs rounded-lg transition-all active:scale-95"
                data-testid="welcome-demo-button"
              >
                Explore Demo Vault
              </button>
              <button
                type="button"
                onclick={() => openVaultFromWelcome("open")}
                class="w-full sm:w-auto px-8 py-4 border border-theme-border text-theme-text hover:bg-theme-surface/60 hover:border-theme-primary/60 font-bold uppercase font-header tracking-[0.18em] text-xs rounded-lg transition-all active:scale-95"
                data-testid="welcome-open-button"
              >
                Open Existing Vault
              </button>
            </div>
            <p
              class="mt-3 mb-6 max-w-2xl px-4 text-sm text-theme-text font-body leading-relaxed text-balance text-center"
            >
              Quick Start generates a ready-to-explore world in seconds — pick a
              theme, add an optional premise, done. Optional AI is available
              when you want it; your vault works fully without it.
            </p>

            <button
              type="button"
              onclick={() => openQuickStartFromWelcome("graph_preview")}
              class="group mb-4 w-full max-w-6xl rounded-xl border border-theme-primary/50 bg-theme-surface/60 shadow-2xl shadow-theme-primary/10 overflow-hidden text-left transition-all duration-200 hover:border-theme-primary hover:shadow-theme-primary/30 hover:-translate-y-0.5 active:scale-[0.99] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary/60"
              aria-labelledby="living-lore-graph"
              aria-describedby="living-lore-graph-copy living-lore-graph-preview"
              data-testid="welcome-preview-button"
            >
              <div
                class="flex items-center gap-2 px-4 py-3 border-b border-theme-border bg-theme-bg/60"
              >
                <div class="min-w-0">
                  <h2
                    id="living-lore-graph"
                    class="text-micro font-mono font-bold uppercase tracking-[0.2em] text-theme-primary"
                  >
                    Living Lore Graph
                  </h2>
                  <p
                    id="living-lore-graph-copy"
                    class="mt-1 text-meta text-theme-muted"
                  >
                    See how characters, factions, secrets, and places connect.
                    Click the graph and Quick Start builds one like this for you
                    in seconds.
                  </p>
                </div>
                <span
                  class="ml-auto flex shrink-0 items-center gap-1.5 rounded-lg border border-theme-primary/60 bg-theme-primary/10 px-3 py-2 text-xs font-bold font-header text-theme-primary transition-colors group-hover:bg-theme-primary group-hover:text-theme-bg"
                  data-testid="welcome-preview-cue"
                >
                  <span
                    class="icon-[lucide--sparkles] h-3.5 w-3.5"
                    aria-hidden="true"
                  ></span>
                  Build one like this
                  <span
                    class="icon-[lucide--arrow-right] w-3 h-3 transition-transform group-hover:translate-x-1"
                    aria-hidden="true"
                  ></span>
                </span>
              </div>
              <div id="living-lore-graph-preview" class="sr-only">
                Interactive lore graph preview showing Eldrin the Wise connected
                to the Gilded Hand, the Black Iron Tavern, an ancient forest
                dragon, and a prophecy he is studying. Activates Quick Start,
                which builds a world like this one.
              </div>
              <div class="relative">
                <WelcomeGraphPreview />
                <!-- The whole card has always been clickable and nothing said
                     so. Decorative: the button's own accessible name and
                     description already carry this for screen readers. -->
                <div
                  aria-hidden="true"
                  class="pointer-events-none absolute inset-0 flex items-center justify-center bg-theme-bg/50 opacity-0 backdrop-blur-[1px] transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100"
                >
                  <span
                    class="rounded-lg bg-theme-primary px-5 py-3 text-sm font-bold font-header text-theme-bg shadow-lg"
                  >
                    Build a world like this
                  </span>
                </div>
              </div>
            </button>
          </section>
        </section>

        <!-- Below the Hero: product highlights, condensed to a single slim
             strip. These used to be three tall cards, which pushed the
             themed-vault picker and footer well below the fold on a first
             visit; the claims themselves didn't need that much room (#welcomeness). -->
        <div
          class="mx-auto mb-8 flex w-full max-w-4xl flex-wrap items-center justify-center gap-x-8 gap-y-3 text-left"
          aria-label="Codex Cryptica product highlights"
        >
          {#each agenticProofPoints as point (point.label)}
            <div class="flex items-center gap-2 text-sm text-theme-muted">
              <span
                class="{point.icon} h-4 w-4 shrink-0 text-theme-primary"
                aria-hidden="true"
              ></span>
              <span>
                <span class="font-bold text-theme-text">{point.label}</span>
                — {point.copy}
              </span>
            </div>
          {/each}
        </div>

        <!-- Try it as section — collapsed by default so the eight theme
             chips don't compete with the primary CTAs above; still reachable
             in one click for anyone who wants a themed starting point. -->
        <details class="group mb-10 w-full text-center">
          <summary
            class="mb-2 inline-flex list-none items-center gap-1.5 text-micro font-mono text-theme-muted uppercase tracking-[0.3em] transition-colors hover:text-theme-primary cursor-pointer [&::-webkit-details-marker]:hidden"
          >
            <span
              class="icon-[lucide--chevron-right] h-3 w-3 transition-transform group-open:rotate-90"
              aria-hidden="true"
            ></span>
            Or start from a themed vault
          </summary>
          <div class="mt-4 flex flex-wrap justify-center gap-4">
            {#each demoThemes as theme (theme)}
              <button
                onclick={() => startDemoFromWelcome(theme, "themed_demo")}
                class="px-4 py-2 text-micro font-bold border border-theme-border hover:border-theme-primary text-theme-muted hover:text-theme-primary rounded uppercase font-header tracking-widest transition-all"
              >
                {theme}
              </button>
            {/each}
          </div>
        </details>

        <!-- Footer actions & settings -->
        <div class="flex flex-col items-center gap-4 w-full">
          <div
            class="flex items-center gap-3 bg-theme-surface/50 px-4 py-2 rounded-lg border border-theme-border/30"
          >
            <input
              type="checkbox"
              id="skip-welcome"
              checked={onboardingStore.skipWelcomeScreen}
              onchange={(e) =>
                onboardingStore.toggleWelcomeScreen(e.currentTarget.checked)}
              class="w-4 h-4 accent-theme-primary cursor-pointer"
            />
            <label
              for="skip-welcome"
              class="text-micro font-body text-theme-muted uppercase tracking-widest cursor-pointer hover:text-theme-primary transition-colors select-none"
            >
              Hide welcome screen on startup
            </label>
          </div>
        </div>
      </div>
    </div>
  {/if}
</div>
