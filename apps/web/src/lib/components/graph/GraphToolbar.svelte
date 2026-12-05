<script lang="ts">
  /* eslint-disable svelte/no-useless-mustaches -- Class expressions retain inline ui-check-ignore notes for preserved colours (#5525). */
  import { fade } from "svelte/transition";
  import type { Core } from "cytoscape";
  import { basePath } from "#lib/utils/base-path.js";
  import { graph } from "#lib/stores/graph.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { guestStore } from "#lib/stores/guest.svelte.js";
  import Minimap from "./Minimap.svelte";
  import GraphViewPresets from "./GraphViewPresets.svelte";
  import TimelineControls from "./TimelineControls.svelte";
  import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
  import { connectionModeStore } from "#lib/stores/ui/connection-mode.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { soloPlayGuard } from "#lib/stores/solo-session-instance.js";
  import type { LayoutRequest } from "graph-engine";

  let {
    cy,
    isLayoutRunning,
    isSuspended = false,
    onApplyLayout,
    selectedCount,
  }: {
    cy: Core | undefined;
    isLayoutRunning: boolean;
    isSuspended?: boolean;
    onApplyLayout: (req: LayoutRequest) => Promise<void>;
    selectedCount: number;
  } = $props();

  let showMinimap = $state(false);
  let isMobileMenuOpen = $state(false);
  let currentZoom = $state(1);

  const closeMenuIfMobile = () => {
    if (layoutUIStore.isMobile) isMobileMenuOpen = false;
  };

  $effect(() => {
    if (!layoutUIStore.isMobile) {
      isMobileMenuOpen = false;
    }
  });

  $effect(() => {
    if (cy) {
      const updateZoom = () => {
        currentZoom = cy.zoom();
      };
      cy.on("zoom", updateZoom);
      updateZoom();
      return () => {
        cy.off("zoom", updateZoom);
      };
    }
  });

  const canConnect = $derived(selectedCount === 2);
  const isConnecting = $derived(
    connectionModeStore.showSelectionConnector ||
      connectionModeStore.isConnecting,
  );
  const connectionTooltip = $derived(
    selectedCount === 2
      ? "Connect Selected Nodes"
      : connectionModeStore.isConnecting
        ? "Exit Connect Mode"
        : "Enter Connect Mode (C)",
  );

  const activeGuests = $derived.by(() =>
    guestStore.allGuests.toSorted((a, b) => a.joinedAt - b.joinedAt),
  );

  const guestPanelHeight = $derived(
    activeGuests.length === 0
      ? 0
      : Math.min(64 + activeGuests.length * 48, 280),
  );
</script>

{#snippet toolbarItems()}
  {#if !layoutUIStore.isMobile}
    <button
      type="button"
      class="w-8 h-8 flex-shrink-0 flex items-center justify-center border transition {showMinimap
        ? 'border-theme-primary bg-theme-primary/20 text-theme-primary'
        : 'border-theme-border bg-theme-surface/80 text-theme-muted hover:text-theme-primary'}"
      onclick={() => (showMinimap = !showMinimap)}
      title="Toggle Minimap"
      aria-label="Toggle Minimap"
      aria-pressed={showMinimap}
    >
      <span aria-hidden="true" class="icon-[lucide--map] w-4 h-4"></span>
    </button>
  {/if}

  <GraphViewPresets {cy} />

  <div class="h-6 w-px bg-theme-border/30 mx-1 flex-shrink-0"></div>

  <TimelineControls
    onApply={(req) => {
      void onApplyLayout(req).catch((e: any) => console.error(e));
      closeMenuIfMobile();
    }}
  />
  <div class="h-6 w-px bg-theme-border/30 mx-2 flex-shrink-0"></div>
  <div class="flex gap-1 items-center">
    <button
      type="button"
      class="w-8 h-8 flex-shrink-0 flex items-center justify-center border border-theme-border bg-theme-surface/80 text-theme-primary hover:bg-theme-primary/20 hover:text-theme-text transition"
      onclick={() => cy?.zoom(cy.zoom() * 1.2)}
      title="Zoom In"
      aria-label="Zoom In"
    >
      <span aria-hidden="true" class="icon-[lucide--zoom-in] w-4 h-4"></span>
    </button>

    <button
      type="button"
      class="w-8 h-8 flex-shrink-0 flex items-center justify-center border border-theme-border bg-theme-surface/80 text-theme-primary hover:bg-theme-primary/20 hover:text-theme-text transition"
      onclick={() => cy?.zoom(cy.zoom() / 1.2)}
      title="Zoom Out"
      aria-label="Zoom Out"
    >
      <span aria-hidden="true" class="icon-[lucide--zoom-out] w-4 h-4"></span>
    </button>

    <button
      type="button"
      class="w-8 h-8 flex-shrink-0 flex items-center justify-center border border-theme-border bg-theme-surface/80 text-theme-primary hover:bg-theme-primary/20 hover:text-theme-text transition"
      onclick={() => {
        graph.requestFit();
        closeMenuIfMobile();
      }}
      title="Fit to Screen"
      aria-label="Fit to Screen"
    >
      <span aria-hidden="true" class="icon-[lucide--maximize] w-4 h-4"></span>
    </button>

    <button
      type="button"
      class="w-8 h-8 flex-shrink-0 {layoutUIStore.isMobile
        ? 'flex'
        : 'hidden sm:flex'} items-center justify-center border transition {graph.stableLayout
        ? 'border-theme-primary bg-theme-primary/20 text-theme-primary'
        : 'border-theme-border bg-theme-surface/80 text-theme-muted hover:text-theme-primary'}"
      onclick={() => {
        void graph.toggleStableLayout().catch((e: any) => console.error(e));
        closeMenuIfMobile();
      }}
      title={graph.stableLayout ? "Stable Layout: ON" : "Stable Layout: OFF"}
      aria-label="Toggle Stable Layout"
      aria-pressed={graph.stableLayout}
    >
      <span
        aria-hidden="true"
        class="{graph.stableLayout
          ? 'icon-[lucide--pin]'
          : 'icon-[lucide--pin-off]'} w-4 h-4"
      ></span>
    </button>

    {#if !sessionModeStore.isGuestMode}
      <button
        type="button"
        class="w-8 h-8 flex-shrink-0 flex items-center justify-center border transition {isConnecting
          ? 'border-theme-primary bg-theme-primary/20 text-theme-primary shadow-[0_0_15px_rgba(var(--color-theme-accent-rgb),0.3)]'
          : 'border-theme-border bg-theme-surface/80 text-theme-muted hover:text-theme-primary'}"
        onclick={() => {
          if (canConnect) {
            connectionModeStore.showSelectionConnector =
              !connectionModeStore.showSelectionConnector;
          } else {
            connectionModeStore.toggleConnectMode();
          }
          closeMenuIfMobile();
        }}
        title={connectionTooltip}
        aria-label={connectionTooltip}
        aria-pressed={isConnecting}
      >
        <span aria-hidden="true" class="icon-[lucide--link] w-4 h-4"></span>
      </button>
    {/if}
    <button
      type="button"
      class="w-8 h-8 flex-shrink-0 flex items-center justify-center border border-theme-border bg-theme-surface/80 text-theme-primary hover:bg-theme-primary/20 hover:text-theme-text transition"
      onclick={() => {
        void onApplyLayout({
          reason: "UI Redraw Button",
          isForced: true,
          reseed: true,
        }).catch((e: any) => console.error(e));
        closeMenuIfMobile();
      }}
      title="Redraw Layout"
      aria-label="Redraw Layout"
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--refresh-cw] w-4 h-4 {isLayoutRunning
          ? 'animate-spin'
          : ''}"
      ></span>
    </button>
  </div>
  <div
    class="h-6 w-px bg-theme-border/30 mx-2 {layoutUIStore.isMobile
      ? ''
      : 'hidden md:block'} flex-shrink-0"
  ></div>
  {#if !sessionModeStore.isGuestMode}
    <button
      type="button"
      class="w-8 h-8 flex-shrink-0 items-center justify-center border {layoutUIStore.isMobile
        ? 'flex'
        : 'hidden md:flex'} transition {sessionModeStore.sharedMode
        ? 'bg-amber-500/20 border-amber-500/50 text-amber-500'
        : 'border-theme-border bg-theme-surface/80 text-theme-muted hover:text-theme-primary'}"
      onclick={() => {
        soloPlayGuard.toggleSharedMode();
        closeMenuIfMobile();
      }}
      disabled={!sessionModeStore.sharedMode &&
        !!soloPlayGuard.sharedPlayBlockedReason()}
      title={sessionModeStore.sharedMode
        ? "Exit Shared Mode"
        : (soloPlayGuard.sharedPlayBlockedReason() ?? "Enter Shared Mode")}
      data-testid="shared-mode-toggle"
      aria-pressed={sessionModeStore.sharedMode}
      aria-label="Toggle player view mode"
    >
      <span
        aria-hidden="true"
        class={sessionModeStore.sharedMode
          ? "icon-[lucide--eye] w-4 h-4"
          : "icon-[lucide--eye-off] w-4 h-4"}
      ></span></button
    >
  {/if}
  <button
    type="button"
    class="w-8 h-8 flex-shrink-0 items-center justify-center border {layoutUIStore.isMobile
      ? 'flex'
      : 'hidden md:flex'} transition {graph.showLabels
      ? 'border-theme-primary bg-theme-primary/20 text-theme-primary'
      : 'border-theme-border bg-theme-surface/80 text-theme-muted hover:text-theme-primary'}"
    onclick={() => {
      void graph.toggleLabels().catch((e: any) => console.error(e));
      closeMenuIfMobile();
    }}
    title={graph.showLabels ? "Labels: ON" : "Labels: OFF"}
    aria-label="Toggle Labels"
    aria-pressed={graph.showLabels}
  >
    <span aria-hidden="true" class="icon-[lucide--type] w-4 h-4"></span>
  </button>

  <button
    type="button"
    class="w-8 h-8 flex-shrink-0 items-center justify-center border {layoutUIStore.isMobile
      ? 'flex'
      : 'hidden md:flex'} transition {graph.showImages
      ? 'border-theme-primary bg-theme-primary/20 text-theme-primary'
      : 'border-theme-border bg-theme-surface/80 text-theme-muted hover:text-theme-primary'}"
    onclick={() => {
      void graph.toggleImages().catch((e: any) => console.error(e));
      closeMenuIfMobile();
    }}
    title={graph.showImages ? "Images: ON" : "Images: OFF"}
    aria-label="Toggle Images"
    aria-pressed={graph.showImages}
  >
    <span aria-hidden="true" class="icon-[lucide--image] w-4 h-4"></span>
  </button>

  <button
    type="button"
    class="w-8 h-8 flex-shrink-0 items-center justify-center border {layoutUIStore.isMobile
      ? 'flex'
      : 'hidden md:flex'} transition {graph.communityMode === 'strong'
      ? 'border-theme-primary bg-theme-primary/50 text-theme-primary'
      : graph.communityMode === 'soft'
        ? 'border-theme-primary bg-theme-primary/20 text-theme-primary'
        : 'border-theme-border bg-theme-surface/80 text-theme-muted hover:text-theme-primary'}"
    onclick={() => {
      void graph.toggleCommunities().catch((e: any) => console.error(e));
      closeMenuIfMobile();
    }}
    title={graph.communityMode === "strong"
      ? "Groups: STRONG"
      : graph.communityMode === "soft"
        ? "Groups: ON"
        : "Groups: OFF"}
    aria-label={graph.communityMode === "strong"
      ? "Group backgrounds: strong. Press to hide"
      : graph.communityMode === "soft"
        ? "Group backgrounds: soft. Press to strengthen"
        : "Group backgrounds: hidden. Press to show"}
    aria-pressed={graph.communityMode !== "off"}
  >
    <span aria-hidden="true" class="icon-[lucide--group] w-4 h-4"></span>
  </button>

  <div
    class="{layoutUIStore.isMobile
      ? 'flex'
      : 'hidden sm:flex'} items-center gap-1 bg-theme-surface/80 border border-theme-border rounded px-2 h-8"
  >
    <span class="text-meta font-mono text-theme-primary font-bold"
      >{currentZoom.toFixed(2)}x</span
    >
    <button
      type="button"
      class={// ui-check-ignore: Existing colours preserved; target-size-only change (#5525).
      "inline-flex min-h-6 items-center justify-center text-micro font-black bg-theme-primary/10 text-theme-primary hover:bg-theme-primary hover:text-theme-bg px-1.5 rounded transition-colors uppercase tracking-tighter"}
      onclick={() =>
        cy?.animate({
          zoom: 9,
          duration: 500,
          easing: "ease-in-out-cubic",
        })}
      title="Jump to Maximum Zoom (9x)"
    >
      MAX
    </button>
  </div>

  <!-- The canvas is unreadable to assistive tech and unusable without a
       pointer, so the equivalent list view has to be visible here rather than
       only as an icon in the activity rail. The label is worded exactly as the
       graph's screen-reader description names it (graph-a11y.ts). -->
  <a
    href="{basePath()}/table"
    onclick={closeMenuIfMobile}
    class="{layoutUIStore.isMobile
      ? 'flex'
      : 'hidden sm:flex'} h-8 flex-shrink-0 items-center gap-1.5 rounded border border-theme-border bg-theme-surface/80 px-2 text-micro font-bold uppercase tracking-tighter text-theme-muted transition hover:border-theme-primary hover:text-theme-primary"
    data-testid="graph-browse-as-table"
    title="Browse the same entities as a sortable table"
  >
    <span aria-hidden="true" class="icon-[lucide--table] h-4 w-4"></span>
    Browse as table
  </a>
{/snippet}

<div
  class="absolute bottom-4 left-1/2 -translate-x-1/2 md:translate-x-0 md:bottom-6 md:left-6 z-20 flex flex-col gap-2 items-center md:items-start max-w-[calc(100vw-2rem)] md:max-w-[calc(100vw-3rem)]"
>
  {#if cy}
    <div class="relative hidden md:block">
      <Minimap
        {cy}
        absolute={false}
        width={192}
        height={128}
        isExpanded={showMinimap}
        {isSuspended}
      />
    </div>
  {/if}

  {#if !vault.isGuest && activeGuests.length > 0}
    <div
      class="pointer-events-auto w-[320px] max-w-[calc(100vw-2rem)] rounded-lg border border-theme-primary/25 bg-theme-surface/95 px-3 py-2 text-xs text-theme-text shadow-lg backdrop-blur overflow-hidden"
      style:height={`${guestPanelHeight}px`}
      style:max-height="calc(var(--app-viewport-height) - 6rem)"
      transition:fade
    >
      <div class="flex items-center justify-between gap-3 mb-2">
        <div
          class="flex items-center gap-2 text-theme-primary uppercase tracking-[0.2em] font-mono text-meta"
        >
          <span aria-hidden="true" class="icon-[lucide--users] w-3 h-3"></span>
          Active Guests
        </div>
        <span class="text-theme-muted font-mono">{activeGuests.length}</span>
      </div>
      <div
        class="space-y-1.5 overflow-y-auto pr-1"
        style:max-height="calc(100% - 1.75rem)"
      >
        {#each activeGuests as guest (guest.peerId)}
          <div class="flex items-start gap-2">
            <span
              class="mt-1 w-2 h-2 rounded-full shrink-0 {guest.status ===
              'viewing'
                ? 'bg-theme-primary'
                : 'bg-theme-muted'}"
            ></span>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <span class="font-bold text-theme-text truncate"
                  >{guest.displayName}</span
                >
                <span
                  class="rounded border border-theme-border/60 bg-theme-bg/60 px-1.5 py-0.5 uppercase tracking-[0.2em] text-micro text-theme-muted"
                >
                  {guest.status === "viewing" ? "viewing" : "connected"}
                </span>
              </div>
              <div class="truncate text-theme-text/70">
                {guest.currentEntityTitle
                  ? `Viewing ${guest.currentEntityTitle}`
                  : "Connected"}
              </div>
            </div>
          </div>
        {/each}
      </div>
    </div>
  {/if}

  <div
    class="flex flex-col md:flex-row gap-1 items-center justify-center md:justify-start p-1.5 md:p-0 rounded-full md:rounded-none
             {layoutUIStore.isMobile
      ? 'bg-transparent border-none backdrop-blur-none'
      : 'bg-theme-surface/60 md:bg-transparent border border-theme-border/30 md:border-none backdrop-blur-md md:backdrop-blur-none'}"
  >
    {#if !layoutUIStore.isMobile}
      {@render toolbarItems()}
    {:else}
      {#if isMobileMenuOpen}
        <div
          id="mobile-graph-controls"
          class="flex gap-1 items-center flex-wrap justify-center bg-theme-surface/95 p-2 rounded-xl border border-theme-border shadow-xl backdrop-blur mb-2"
          transition:fade
        >
          {@render toolbarItems()}
        </div>
      {/if}
      <button
        type="button"
        onclick={() => (isMobileMenuOpen = !isMobileMenuOpen)}
        class="touch-target w-10 h-10 rounded-full bg-theme-primary text-theme-bg shadow-lg flex items-center justify-center transition-all active:scale-95 z-30"
        class:rotate-45={isMobileMenuOpen}
        aria-label="Graph Controls"
        aria-expanded={isMobileMenuOpen}
        aria-controls="mobile-graph-controls"
        data-testid="graph-controls-fab"
      >
        <span
          aria-hidden="true"
          class="{isMobileMenuOpen
            ? 'icon-[lucide--x]'
            : 'icon-[lucide--settings-2]'} w-5 h-5"
        ></span>
      </button>
    {/if}
  </div>
</div>
