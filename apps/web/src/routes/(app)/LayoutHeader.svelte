<script lang="ts">
  import { onDestroy } from "svelte";
  import { resolve } from "$app/paths";
  import AppHeader from "#lib/components/layout/AppHeader.svelte";
  import MobileDemoBanner from "#lib/components/layout/MobileDemoBanner.svelte";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { soloPlayState } from "#lib/stores/ui/solo-play-state.svelte.js";

  type SoloSessionBarComponentType =
    (typeof import("#lib/components/solo/SoloSessionBar.svelte"))["default"];

  let {
    visible,
    coldWelcome,
    isMobileMenuOpen = $bindable(false),
    headerEl = $bindable<HTMLElement>(),
    loadSoloBar = () => import("#lib/components/solo/SoloSessionBar.svelte"),
  }: {
    visible: boolean;
    coldWelcome: boolean;
    isMobileMenuOpen?: boolean;
    headerEl?: HTMLElement;
    loadSoloBar?: () => Promise<{ default: SoloSessionBarComponentType }>;
  } = $props();

  let SoloSessionBarComponent = $state<SoloSessionBarComponentType | null>(
    null,
  );
  let soloBarLoadError = $state(false);
  let soloBarLoadPromise: Promise<void> | null = null;
  let isDestroyed = false;

  const soloBarEligible = $derived(
    visible &&
      !coldWelcome &&
      soloPlayState.hasActiveSession &&
      !sessionModeStore.isGuestMode,
  );

  onDestroy(() => {
    isDestroyed = true;
  });

  function ensureSoloSessionBarLoaded() {
    if (SoloSessionBarComponent || soloBarLoadPromise) return;
    soloBarLoadError = false;
    const promise = loadSoloBar()
      .then((mod) => {
        if (isDestroyed) return;
        const Component = mod?.default;
        if (!Component) {
          throw new Error("SoloSessionBar module missing default export");
        }
        SoloSessionBarComponent = Component;
      })
      .catch((err) => {
        if (isDestroyed || !soloBarEligible) return;
        console.warn("[LayoutHeader] Failed to load SoloSessionBar", err);
        soloBarLoadError = true;
      })
      .finally(() => {
        if (soloBarLoadPromise === promise) {
          soloBarLoadPromise = null;
        }
      });
    soloBarLoadPromise = promise;
  }

  function retrySoloSessionBar() {
    soloBarLoadError = false;
    ensureSoloSessionBarLoaded();
  }

  $effect(() => {
    if (!soloBarEligible) {
      soloBarLoadError = false;
      return;
    }
    if (!SoloSessionBarComponent && !soloBarLoadError) {
      ensureSoloSessionBarLoaded();
    }
  });
</script>

{#if visible && coldWelcome}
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
{:else if visible}
  <AppHeader bind:isMobileMenuOpen bind:headerEl />
  {#if sessionModeStore.isDemoMode}
    <MobileDemoBanner />
  {/if}
  {#if soloBarEligible && SoloSessionBarComponent}
    <SoloSessionBarComponent />
  {:else if soloBarEligible && soloBarLoadError}
    <div
      role="alert"
      data-testid="solo-bar-load-error"
      class="flex min-h-10 shrink-0 items-center justify-between gap-3 border-b border-theme-border bg-theme-surface px-3 py-1.5 text-xs text-theme-text"
    >
      <div class="flex items-center gap-2 min-w-0">
        <span
          class="icon-[lucide--alert-circle] h-4 w-4 shrink-0 text-theme-primary"
          aria-hidden="true"
        ></span>
        <span class="truncate">Could not load the solo session bar.</span>
      </div>
      <button
        type="button"
        data-testid="solo-bar-retry"
        class="shrink-0 rounded-md border border-theme-text/75 bg-theme-surface px-2.5 py-1 text-xs font-medium text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        onclick={retrySoloSessionBar}
      >
        Retry
      </button>
    </div>
  {:else if soloBarEligible}
    <div
      role="status"
      aria-label="Loading solo session bar"
      data-testid="solo-bar-loading"
      class="flex min-h-10 shrink-0 items-center border-b border-theme-border bg-theme-surface px-3 py-1.5"
    ></div>
  {/if}
{/if}
