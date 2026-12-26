<script lang="ts">
  import type { Snippet } from "svelte";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import { formatWorldElapsedMinutes } from "@codex/adventure-engine";
  import type { ProvisionalFact } from "@codex/adventure-engine";
  import { deriveAdventureHeaderStatus } from "./adventure-header-state.js";
  import AdventureClockReadout from "./AdventureClockReadout.svelte";
  import AdventureHorizonBadge from "./AdventureHorizonBadge.svelte";
  import AdventureJournal from "./AdventureJournal.svelte";
  import type { SoloStructuredCharacterInput } from "#lib/components/solo/solo-player-journal.js";
  import { isAdventureManagerBusy } from "#lib/components/solo/solo-full-gm-handoff.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  let {
    manager,
    existingTitles,
    onAddProvisionalFact,
    onAddAllProvisionalFacts,
    focusElement,
    phone,
    adventureTitle,
    toolsOpen,
    toolsButton = $bindable(),
    onToggleTools,
    controls,
    fullscreenControl,
    management,
    collapsed = false,
    animating = false,
    collapseHeightStyle,
    collapseWrapElement = $bindable(),
    headerElement = $bindable(),
    onHeaderFocusIn,
    onJournalOpenChange,
    onReturnToSolo,
    returningToSolo = false,
    structuredCharacter = null,
  }: {
    manager: AdventureManager;
    existingTitles: string[];
    onAddProvisionalFact: (fact: ProvisionalFact) => Promise<void>;
    onAddAllProvisionalFacts?: (facts: ProvisionalFact[]) => Promise<void>;
    focusElement?: HTMLElement;
    phone: boolean;
    adventureTitle: string;
    toolsOpen: boolean;
    toolsButton?: HTMLButtonElement;
    onToggleTools: () => void;
    controls: Snippet<[boolean]>;
    fullscreenControl: Snippet<[boolean]>;
    management: Snippet<[boolean]>;
    collapsed?: boolean;
    animating?: boolean;
    collapseHeightStyle?: string;
    collapseWrapElement?: HTMLElement;
    headerElement?: HTMLElement;
    onHeaderFocusIn?: () => void;
    onJournalOpenChange?: (open: boolean) => void;
    onReturnToSolo?: () => void | Promise<void>;
    returningToSolo?: boolean;
    structuredCharacter?: SoloStructuredCharacterInput | null;
  } = $props();
  let focusAnnouncement = $state("");
  function handleLeave(): void {
    focusAnnouncement = "Leaving adventure. Progress saved.";
    void manager.close().catch(() => {
      const message =
        manager.session === null
          ? "You have left this adventure, but cleanup did not finish."
          : "Unable to leave this adventure right now. Please try again.";
      focusAnnouncement = message;
      notificationStore.notify(message, "error");
    });
  }
  const elapsedLabel = $derived(
    manager.session?.worldTime
      ? formatWorldElapsedMinutes(manager.session.worldTime.elapsedMinutes)
      : null,
  );
  const playerClock = $derived(manager.playerClock ?? null);
  const isUnexpandedHorizon = $derived(Boolean(manager.isUnexpandedHorizon));
  const headerStatus = $derived(
    deriveAdventureHeaderStatus({
      readOnly: manager.readOnly,
      phase: manager.phase,
      pendingRoll: manager.session?.pendingRoll,
      elapsedLabel,
    }),
  );
  // Idle "ready" is noise on a phone; only surface states that need attention.
  const showPhoneStatus = $derived(
    headerStatus.urgent || headerStatus.busy || headerStatus.tone !== "neutral",
  );
  const phoneToolsLabel = $derived(
    manager.readOnly
      ? "Adventure tools (read-only recovery available)"
      : "Adventure tools",
  );
  const isCollapsed = $derived(phone && collapsed);
  const headerRowClass = $derived([
    "flex flex-col justify-end",
    phone && (collapsed || animating) ? "overflow-hidden" : "",
    isCollapsed ? "pointer-events-none" : "",
  ]);
  const headerRowHeight = $derived(phone ? collapseHeightStyle : undefined);
  function handleRowFocusIn(): void {
    if (phone) onHeaderFocusIn?.();
  }
</script>

{#snippet returnToSoloButton()}
  {#if onReturnToSolo}
    <button
      type="button"
      data-testid="adventure-return-to-solo"
      class="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-md border border-theme-text/75 bg-theme-bg px-2.5 text-xs font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed sm:min-h-10 sm:px-3 sm:text-sm"
      disabled={returningToSolo || isAdventureManagerBusy(manager)}
      onclick={() => void onReturnToSolo()}
      title="Return to solo play at this turn"
      aria-label="Return to solo play"
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--book-open-text] h-4 w-4 shrink-0"
      ></span>
      <span class="hidden sm:inline">Return to solo</span>
      <span class="sm:hidden">Solo</span>
    </button>
  {/if}
{/snippet}

{#snippet phoneStatusLabel()}
  <span
    class={[
      "inline-flex min-w-0 items-center gap-1.5 truncate",
      headerStatus.tone === "primary"
        ? "rounded bg-theme-primary/15 px-1.5 py-0.5 font-semibold"
        : "",
    ]}
  >
    {#if headerStatus.icon}
      <span
        aria-hidden="true"
        class={[
          headerStatus.icon,
          "h-3.5 w-3.5 shrink-0",
          headerStatus.busy ? "animate-spin motion-reduce:animate-none" : "",
        ]}
      ></span>
    {/if}
    <span class="min-w-0 truncate">{headerStatus.phoneLabel}</span>
  </span>
{/snippet}

{#snippet desktopStatusLabel()}
  <span class="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
    <span>{headerStatus.desktopLabel}</span>
    {#if playerClock}
      <AdventureClockReadout clock={playerClock} compact />
    {:else if elapsedLabel}
      <span
        class="normal-case tracking-normal"
        title="Elapsed fictional time since the adventure began"
      >
        · {elapsedLabel} elapsed
      </span>
    {/if}
    {#if isUnexpandedHorizon}
      <AdventureHorizonBadge compact={false} />
    {/if}
  </span>
{/snippet}

{#snippet statusLabel()}
  <p
    class="flex items-center gap-1.5 truncate text-xs font-medium text-theme-text sm:block sm:text-sm sm:font-normal"
    data-testid="adventure-header-status"
  >
    {#if phone}
      {@render phoneStatusLabel()}
    {:else}
      {@render desktopStatusLabel()}
    {/if}
  </p>
{/snippet}

{#snippet headerTitleBlock()}
  <div class="min-w-0 flex-1">
    <h2
      id="adventure-heading"
      class="font-header truncate text-base font-bold leading-tight text-theme-text sm:text-lg"
      title={adventureTitle}
      aria-label={adventureTitle}
    >
      {adventureTitle}
    </h2>
    {#if !phone || showPhoneStatus}
      {@render statusLabel()}
    {/if}
    {#if phone && isUnexpandedHorizon}
      <div class="mt-0.5">
        <AdventureHorizonBadge compact />
      </div>
    {/if}
  </div>
{/snippet}

<div
  class="shrink-0 bg-theme-surface pt-[env(safe-area-inset-top)] sm:pt-0"
  data-testid="adventure-header-chrome"
>
  <div
    bind:this={collapseWrapElement}
    data-testid="adventure-header-row"
    data-collapsed={isCollapsed ? "true" : "false"}
    class={headerRowClass}
    style:height={headerRowHeight}
    onfocusin={handleRowFocusIn}
  >
    <header
      bind:this={headerElement}
      class="flex shrink-0 flex-col gap-2 border-b border-theme-border bg-theme-surface px-3 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-4 sm:py-3"
    >
      <div
        class="flex min-w-0 flex-1 flex-nowrap items-center justify-between gap-2 sm:gap-3"
      >
        <div class="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <button
            type="button"
            data-testid="adventure-exit-button"
            class="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md border border-theme-text/75 px-2.5 text-xs font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary sm:min-h-10 sm:px-3 sm:text-sm"
            onclick={handleLeave}
            title="Leave adventure (saves automatically)"
            aria-label="Leave adventure"
          >
            <span
              aria-hidden="true"
              class="icon-[lucide--arrow-left] h-4 w-4 shrink-0"
            ></span>
            <span class="hidden sm:inline">Exit</span>
          </button>
          {@render returnToSoloButton()}
          {@render headerTitleBlock()}
        </div>
        <div class="flex shrink-0 items-center gap-1 sm:gap-2">
          {#if !phone}
            <div class="hidden sm:contents">
              {@render controls(false)}
            </div>
          {/if}
          {#if phone}
            <AdventureJournal
              {manager}
              {existingTitles}
              {onAddProvisionalFact}
              {onAddAllProvisionalFacts}
              overlayHost={focusElement}
              {structuredCharacter}
              onOpenChange={onJournalOpenChange}
            />
          {/if}
          <button
            bind:this={toolsButton}
            data-testid="adventure-tools-button"
            class="relative flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-theme-text/75 px-2 text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary sm:min-h-12 sm:px-3"
            type="button"
            aria-label={phone ? phoneToolsLabel : "Adventure tools"}
            title={phone ? phoneToolsLabel : "Adventure tools"}
            aria-controls="adventure-utilities"
            aria-expanded={toolsOpen}
            onclick={onToggleTools}
          >
            <span class="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                class={[
                  phone
                    ? "icon-[lucide--more-vertical]"
                    : "icon-[lucide--panel-right]",
                  "h-4 w-4",
                ]}
              ></span>
              <span class="hidden sm:inline">Adventure tools</span>
            </span>
            {#if phone && headerStatus.tone === "danger"}
              <span
                aria-hidden="true"
                data-testid="adventure-tools-urgent-dot"
                class="pointer-events-none absolute right-1 top-1 h-2 w-2 rounded-full border border-theme-text bg-theme-danger"
              ></span>
            {/if}
          </button>
          {#if !phone}
            <div class="hidden sm:contents">
              {@render fullscreenControl(false)}
              {@render management(false)}
            </div>
          {/if}
        </div>
      </div>
      <div
        class="sr-only"
        aria-live="polite"
        aria-atomic="true"
        data-testid="adventure-focus-live-status"
      >
        {focusAnnouncement ||
          `Focused adventure: ${adventureTitle}. Use Leave adventure to return.`}
      </div>
      {#if phone}
        <div
          class="sr-only"
          aria-live="polite"
          aria-atomic="true"
          data-testid="adventure-phone-live-status"
        >
          {manager.readOnly
            ? "Read-only in this tab. Recovery options in Adventure tools."
            : ""}
        </div>
      {/if}
    </header>
  </div>
</div>
