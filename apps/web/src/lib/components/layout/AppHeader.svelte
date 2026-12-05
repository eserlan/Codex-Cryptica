<script lang="ts">
  import { goto } from "$app/navigation";
  import { basePath } from "#lib/utils/base-path.js";
  import { IS_STAGING } from "#lib/config/index.js";
  import { searchStore } from "#lib/stores/search.svelte.js";
  import VaultControls from "../VaultControls.svelte";
  import DriveStatus from "./DriveStatus.svelte";
  import HeaderBrand from "./HeaderBrand.svelte";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { p2pRuntimeState } from "#lib/stores/ui/p2p-runtime-state.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { guestVault } from "#lib/stores/guest-vault.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import GuidedModeToggle from "#lib/components/guided/GuidedModeToggle.svelte";
  import { guidedModeStore } from "#lib/stores/ui/guided-mode.svelte.js";
  import { isLiveSessionGuest } from "./live-session";
  import LeaveSessionButton from "./LeaveSessionButton.svelte";

  let {
    isMobileMenuOpen = $bindable(false),
    headerEl = $bindable(),
  }: {
    isMobileMenuOpen: boolean;
    headerEl?: HTMLElement;
  } = $props();

  const isStaging = $derived(IS_STAGING || sessionModeStore.isStaging);

  const showDiceButton = $derived(
    isLiveSessionGuest() ||
      ((sessionModeStore.isGuestMode || vault.isGuest) &&
        !guidedModeStore.isGuidedMode),
  );

  // Lazy-load P2P status and voice controls only when hosting or in guest mode
  // so `cloud-bridge/p2p` stays off the initial `/` entry graph.
  let P2PStatusComponent = $state<any>(null);
  let VoiceChatControlsComponent = $state<any>(null);
  const needsP2PControls = $derived(
    p2pRuntimeState.isHosting || sessionModeStore.isGuestMode,
  );

  $effect(() => {
    if (!needsP2PControls) return;
    if (!P2PStatusComponent) {
      void import("./P2PStatus.svelte")
        .then((m) => {
          P2PStatusComponent = m.default;
        })
        .catch(() => {});
    }
    if (!VoiceChatControlsComponent) {
      void import("../vtt/VoiceChatControls.svelte")
        .then((m) => {
          VoiceChatControlsComponent = m.default;
        })
        .catch(() => {});
    }
  });
</script>

<header
  bind:this={headerEl}
  class="px-4 md:px-6 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-3 md:py-4 bg-chrome-surface border-b border-chrome-border sticky top-0 z-[70] flex flex-col gap-3"
>
  {#if isStaging}
    <div
      class="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-xl border border-amber-300/40 bg-gradient-to-r from-amber-500/20 via-orange-500/20 to-rose-500/20 px-3 py-2 text-center text-meta font-medium tracking-[0.18em] text-amber-50 shadow-lg shadow-amber-950/20 md:text-xs"
      data-testid="staging-banner"
      aria-label="Staging preview banner"
    >
      <span
        class="icon-[lucide--flask-conical] h-4 w-4 text-amber-200"
        aria-hidden="true"
      ></span>
      <span>STAGING PREVIEW</span>
      <span class="hidden sm:inline text-amber-100/80 tracking-normal">
        Changes here do not affect production.
      </span>
      <a
        class="underline decoration-amber-200/60 underline-offset-4 transition-colors hover:text-white tracking-normal"
        href="https://codexcryptica.com"
        target="_blank"
        rel="noreferrer"
      >
        Open production
      </a>
    </div>
  {/if}

  <div class="flex items-center justify-between gap-2 md:gap-4">
    <!-- Mobile: Left (Menu + Brand) -->
    <div class="flex items-center gap-2 md:gap-3 shrink-0">
      <button
        type="button"
        class="touch-target flex items-center justify-center lg:hidden text-chrome-muted hover:text-chrome-text transition-colors"
        onclick={() => (isMobileMenuOpen = !isMobileMenuOpen)}
        aria-label="Toggle menu"
      >
        <span class="icon-[lucide--menu] w-6 h-6" aria-hidden="true"></span>
      </button>

      <!-- Die Roller Toggle: guests only, so rolling never takes them off the
           shared view. GMs roll from Play (#5456, #5458). A live player keeps
           it in Guided Mode too, having no Play slot on a phone. -->
      {#if showDiceButton}
        <button
          type="button"
          class="touch-target w-8 h-8 md:w-9 md:h-9 flex items-center justify-center rounded-lg bg-chrome-surface border border-chrome-border text-chrome-text shadow hover:bg-chrome-bg/50 transition-all duration-300 group relative"
          onclick={() => (modalUIStore.showDiceModal = true)}
          aria-label="Open Die Roller"
          title="Open Die Roller"
          data-testid="dice-roller-button"
        >
          <span
            class="icon-[lucide--dices] w-4 h-4 md:w-5 md:h-5 transition-transform group-hover:scale-110"
            aria-hidden="true"
          ></span>
        </button>
      {/if}

      <HeaderBrand />
    </div>

    <!-- Search — full input at lg+, compact icon button below (frees space on
         tablet-range viewports where the right cluster is crowded, #1785). -->
    <div class="flex-1 max-w-xl 2xl:px-4 flex justify-end lg:justify-center">
      <div class="hidden lg:block w-full relative group">
        <span
          class="absolute left-3 top-1/2 -translate-y-1/2 icon-[heroicons--magnifying-glass] w-4 h-4 text-chrome-muted group-focus-within:text-chrome-accent transition-colors"
          aria-hidden="true"
        ></span>
        <input
          type="text"
          placeholder="Search..."
          title="Open search with Ctrl+K or Cmd+K"
          aria-label="Search notes"
          class="w-full bg-chrome-bg border border-chrome-border hover:border-chrome-text/30 focus:border-chrome-accent focus:ring-1 focus:ring-chrome-accent/30 rounded py-1.5 pl-10 pr-2 2xl:pr-4 text-sm font-sans text-chrome-text transition-all placeholder:text-chrome-muted/50"
          onfocus={() => searchStore.open()}
          value={searchStore.query}
          oninput={(e) => searchStore.setQuery(e.currentTarget.value)}
          data-testid="search-input"
          data-help-target="open-search"
        />
      </div>
      <button
        type="button"
        class="touch-target flex items-center justify-center lg:hidden p-2 text-chrome-muted hover:text-chrome-text transition-colors"
        onclick={() => searchStore.open()}
        aria-label="Search"
        data-testid="mobile-search-button"
        data-help-target="open-search"
      >
        <span
          class="icon-[heroicons--magnifying-glass] w-6 h-6"
          aria-hidden="true"
        ></span>
      </button>
    </div>

    <!-- Create sits outside the desktop cluster so it is one tap on every
         standard view at every width (#5454). -->
    {#if !sessionModeStore.isGuestMode && !vault.isGuest}
      <button
        type="button"
        class="touch-target flex shrink-0 items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-theme-primary text-theme-on-primary text-xs font-bold uppercase tracking-wider transition-all"
        onclick={() => modalUIStore.openIntentCreateMenu()}
        data-testid="header-create-button"
        data-help-target="create-entry"
        aria-label="Create new entity"
        title="Create"
      >
        <span class="icon-[lucide--plus] w-4 h-4" aria-hidden="true"></span>
        Create
      </button>
    {/if}

    <!-- Desktop: Right Controls — wide cluster waits until lg so tablet
         viewports (768–1023px) never overflow (#5469); vault controls remain
         reachable via the labelled Toggle menu drawer, while Settings stays
         directly accessible in the header from md upward. -->
    <div class="hidden lg:flex items-center gap-2 2xl:gap-4 shrink-0">
      {#if sessionModeStore.isGuestMode}
        {@render guestDesktopControls()}
      {:else}
        {@render hostDesktopControls()}
      {/if}
    </div>

    <div class="hidden md:flex items-center shrink-0">
      {#if sessionModeStore.isGuestMode}
        <button
          type="button"
          class="touch-target flex h-8 w-8 items-center justify-center border border-chrome-border text-chrome-muted transition-all hover:border-chrome-accent hover:text-chrome-accent"
          onclick={() => modalUIStore.openSettings("help")}
          title="Help and legal information"
          aria-label="Open Help and legal information"
          data-testid="guest-settings-button"
        >
          <span class="icon-[lucide--circle-help] h-5 w-5" aria-hidden="true"
          ></span>
        </button>
      {:else}
        <button
          type="button"
          class="touch-target w-8 h-8 flex items-center justify-center border transition-all {modalUIStore.showSettings
            ? 'border-chrome-accent bg-chrome-accent/10 text-chrome-accent'
            : 'border-chrome-border hover:border-chrome-accent text-chrome-muted hover:text-chrome-accent'} relative"
          onclick={() => modalUIStore.toggleSettings("vault")}
          title="Application Settings"
          aria-label="Open Application Settings"
          data-testid="settings-button"
        >
          <span class="w-5 h-5 icon-[lucide--settings]" aria-hidden="true"
          ></span>
        </button>
      {/if}
    </div>

    <!-- A live player's way out, one tap at every width (#5461). -->
    {#if isLiveSessionGuest()}
      <LeaveSessionButton
        class="h-9 w-9 rounded-lg border border-chrome-muted text-chrome-muted transition-all hover:border-chrome-text hover:text-chrome-text"
      />
    {/if}
  </div>
</header>

{#snippet guestDesktopControls()}
  <span
    class="text-xs font-mono px-2.5 py-1 rounded bg-chrome-accent/15 border border-chrome-accent/30 text-chrome-accent flex items-center gap-1.5"
  >
    <span class="icon-[lucide--eye] h-3.5 w-3.5" aria-hidden="true"></span>
    READ-ONLY GUEST
  </span>
  {#if VoiceChatControlsComponent}
    <VoiceChatControlsComponent />
  {/if}
  {#if !isLiveSessionGuest()}
    <a
      href="{basePath()}/worlds"
      class="px-3 py-1.5 rounded-lg border border-chrome-border hover:border-chrome-accent hover:text-chrome-accent text-xs font-medium transition-all flex items-center gap-1.5"
    >
      <span class="icon-[lucide--compass] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Explore Worlds
    </a>
    <button
      type="button"
      class="touch-target px-3 py-1.5 rounded-lg border border-chrome-border hover:border-chrome-accent hover:text-chrome-accent text-xs font-medium transition-all"
      onclick={() => {
        sessionModeStore.isGuestMode = false;
        guestVault.clear();
        void goto(`${basePath()}/`);
      }}
    >
      Exit Guest Mode
    </button>
  {/if}
{/snippet}

{#snippet hostDesktopControls()}
  <GuidedModeToggle />
  {#if !guidedModeStore.isGuidedMode}
    <DriveStatus />
    {#if P2PStatusComponent}
      <P2PStatusComponent />
    {/if}
    {#if VoiceChatControlsComponent}
      <VoiceChatControlsComponent />
    {/if}
  {/if}
  <VaultControls />
  {#if !guidedModeStore.isGuidedMode}
    <a
      href="{basePath()}/worlds"
      class="w-8 h-8 flex items-center justify-center border border-chrome-border hover:border-chrome-accent text-chrome-muted hover:text-chrome-accent transition-all"
      title="Explore public worlds"
      aria-label="Explore public worlds"
    >
      <span class="w-5 h-5 icon-[lucide--compass]" aria-hidden="true"></span>
    </a>
  {/if}
{/snippet}
