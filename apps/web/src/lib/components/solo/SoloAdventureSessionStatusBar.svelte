<script lang="ts">
  import type { Snippet } from "svelte";
  import AdventureClockReadout from "#lib/components/oracle/adventure/AdventureClockReadout.svelte";
  import AdventureHorizonBadge from "#lib/components/oracle/adventure/AdventureHorizonBadge.svelte";
  import SoloAdventureJournal from "./SoloAdventureJournal.svelte";
  import SoloAdventureSecondaryMenu from "./SoloAdventureSecondaryMenu.svelte";
  import type { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
  import type { deriveSoloPlayerJournal } from "./solo-player-journal.js";

  let {
    controller,
    phone,
    locationText,
    situation,
    turnCount,
    elapsedLabel,
    journal,
    overlayHost,
    statusActions,
    getScrollTop,
    onCloseRestore,
    characterTools,
    onNavigateToFullGm,
    collapsed,
    animating,
    heightPx,
    collapseWrapElement = $bindable(),
    headerElement = $bindable(),
    onHeaderFocusIn,
    onSceneDetailsToggle,
  }: {
    controller: SoloAdventureSessionController;
    phone: boolean;
    locationText: string | null;
    situation: string | null;
    turnCount: number;
    elapsedLabel: string | null;
    journal: ReturnType<typeof deriveSoloPlayerJournal> | null;
    overlayHost?: HTMLElement;
    statusActions?: Snippet;
    getScrollTop: () => number;
    onCloseRestore: (savedScrollTop: number) => void;
    characterTools?: Snippet;
    onNavigateToFullGm?: (url: string) => void | Promise<void>;
    collapsed: boolean;
    animating: boolean;
    heightPx: number | null;
    collapseWrapElement?: HTMLElement;
    headerElement?: HTMLElement;
    onHeaderFocusIn: () => void;
    onSceneDetailsToggle?: (open: boolean) => void;
  } = $props();

  let sceneDetailsEl = $state<HTMLDetailsElement>();
  let sceneSummaryEl = $state<HTMLElement>();

  const hasPhoneSceneDetails = $derived(
    phone &&
      Boolean(
        locationText ||
        situation ||
        elapsedLabel ||
        journal?.clock ||
        journal?.isUnexpandedHorizon,
      ),
  );

  $effect(() => {
    if (!hasPhoneSceneDetails) {
      onSceneDetailsToggle?.(false);
    }
  });

  function handleSceneDetailsKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape" && sceneDetailsEl?.open) {
      event.preventDefault();
      sceneDetailsEl.open = false;
      sceneSummaryEl?.focus();
    }
  }
</script>

{#snippet desktopStatusMeta()}
  <div class="hidden min-w-0 flex-wrap items-center gap-x-4 gap-y-1 sm:flex">
    {#if locationText}
      <span class="inline-flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          class="icon-[lucide--map-pin] h-4 w-4 shrink-0 text-theme-primary"
        ></span>
        <span class="truncate font-medium" data-testid="solo-session-location">
          {locationText}
        </span>
      </span>
    {/if}
    <span data-testid="solo-turn-count">
      {turnCount}
      {turnCount === 1 ? "turn" : "turns"}
    </span>
    {#if journal?.clock}
      <AdventureClockReadout clock={journal.clock} compact />
    {:else if elapsedLabel}
      <span data-testid="solo-elapsed-time">
        {elapsedLabel} elapsed
      </span>
    {/if}
    {#if journal?.isUnexpandedHorizon}
      <AdventureHorizonBadge compact={phone} />
    {/if}
    {#if controller.hasUnsavedProgress}
      <span
        role="status"
        data-testid="solo-unsaved-indicator"
        class="rounded-full border border-theme-danger px-2 py-0.5 text-xs font-semibold text-theme-text"
      >
        Unsaved progress — retry below
      </span>
    {/if}
  </div>
{/snippet}

{#snippet phoneStatusMeta()}
  <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 sm:hidden">
    <span class="truncate text-xs font-medium text-theme-text">
      {turnCount}
      {turnCount === 1 ? "turn" : "turns"}{!journal?.clock && elapsedLabel
        ? ` · ${elapsedLabel}`
        : ""}
    </span>
    {#if journal?.clock}
      <AdventureClockReadout clock={journal.clock} compact />
    {/if}
    {#if journal?.isUnexpandedHorizon}
      <AdventureHorizonBadge compact={phone} />
    {/if}
    {#if controller.hasUnsavedProgress}
      <span
        role="status"
        class="shrink-0 rounded-full border border-theme-danger px-2 py-0.5 text-xs font-semibold text-theme-text"
      >
        Unsaved
      </span>
    {/if}
  </div>
{/snippet}

{#snippet statusActionsRow()}
  {#if journal || controller.switchingToFullGm || statusActions}
    <div class="flex shrink-0 items-center gap-2">
      {#if journal}
        <SoloAdventureJournal
          {journal}
          {overlayHost}
          {getScrollTop}
          {onCloseRestore}
          {characterTools}
        />
      {/if}
      {#if journal || controller.switchingToFullGm}
        <SoloAdventureSecondaryMenu
          {controller}
          {overlayHost}
          {getScrollTop}
          {onCloseRestore}
          {onNavigateToFullGm}
        />
      {/if}
      {#if statusActions}
        {@render statusActions()}
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet phoneSceneDetails()}
  {#if hasPhoneSceneDetails}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <details
      bind:this={sceneDetailsEl}
      class="group border-b border-theme-border bg-theme-surface/60 sm:hidden"
      data-testid="solo-scene-details"
      ontoggle={() => onSceneDetailsToggle?.(Boolean(sceneDetailsEl?.open))}
      onkeydown={handleSceneDetailsKeydown}
    >
      <summary
        bind:this={sceneSummaryEl}
        aria-label={`Scene details: ${locationText ?? "Current situation"}`}
        title={locationText ?? "Current situation"}
        class="flex min-h-10 cursor-pointer list-none items-center gap-1.5 px-3 py-1.5 text-xs text-theme-text transition-colors hover:bg-theme-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-theme-primary [&::-webkit-details-marker]:hidden"
      >
        <span
          class="icon-[lucide--map-pin] h-3.5 w-3.5 shrink-0 text-theme-primary"
          aria-hidden="true"
        ></span>
        <span class="min-w-0 flex-1 truncate font-medium">
          {locationText ?? "Current situation"}
        </span>
        <span
          class="icon-[lucide--chevron-down] h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          aria-hidden="true"
        ></span>
      </summary>
      <div
        class="max-h-[min(32dvh,16rem)] space-y-1.5 overflow-y-auto overscroll-contain border-t border-theme-border bg-theme-surface px-3 py-2.5 text-sm text-theme-text"
      >
        {#if locationText}
          <p class="break-words">
            <span class="font-semibold">Location:</span>
            {locationText}
          </p>
        {/if}
        {#if situation}
          <p class="break-words">{situation}</p>
        {/if}
        {#if journal?.clock}
          <AdventureClockReadout clock={journal.clock} compact />
        {:else if elapsedLabel}
          <p class="text-xs">{elapsedLabel} elapsed</p>
        {/if}
        {#if journal?.isUnexpandedHorizon}
          <div>
            <AdventureHorizonBadge compact={phone} />
          </div>
        {/if}
      </div>
    </details>
  {/if}
{/snippet}

<div class="shrink-0 bg-theme-surface" data-testid="solo-session-chrome">
  <div
    bind:this={collapseWrapElement}
    data-testid="solo-status-row"
    data-collapsed={collapsed ? "true" : "false"}
    inert={collapsed}
    class={[
      "flex flex-col justify-end",
      phone && (collapsed || animating) ? "overflow-hidden" : "",
      collapsed ? "pointer-events-none" : "",
    ]}
    style:height={phone && heightPx !== null ? `${heightPx}px` : undefined}
    onfocusin={() => {
      if (phone) onHeaderFocusIn();
    }}
  >
    <div
      bind:this={headerElement}
      class="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-theme-border bg-theme-surface px-3 py-1.5 text-xs text-theme-text sm:px-4 sm:py-2 sm:text-sm"
      data-testid="solo-session-status"
    >
      {@render desktopStatusMeta()}
      {@render phoneStatusMeta()}
      {@render statusActionsRow()}
    </div>
  </div>
  {@render phoneSceneDetails()}
</div>
