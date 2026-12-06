<script lang="ts">
  import { tick } from "svelte";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import { containTab, portalTo } from "./adventure-phone-surface.js";
  import AdventureStateSummary from "./AdventureStateSummary.svelte";

  let {
    manager,
    variant = "header",
    overlayHost,
  }: {
    manager: AdventureManager;
    variant?: "header" | "playbar";
    overlayHost?: HTMLElement;
  } = $props();

  let expanded = $state(false);
  let triggerButton = $state<HTMLButtonElement>();
  let closeButton = $state<HTMLButtonElement>();
  let dialogPanel = $state<HTMLElement>();

  function openDialog(): void {
    expanded = true;
    void tick().then(() => {
      closeButton?.focus();
    });
  }

  function closeDialog(): void {
    expanded = false;
    void tick().then(() => {
      triggerButton?.focus();
    });
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (expanded && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeDialog();
    }
  }}
/>

<button
  bind:this={triggerButton}
  type="button"
  data-testid="adventure-recap-trigger"
  class={variant === "playbar"
    ? "inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md border border-theme-text bg-theme-surface px-2 text-xs font-medium text-theme-text transition hover:border-theme-primary hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    : "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-md border border-theme-text px-2.5 text-xs font-medium text-theme-text transition hover:border-theme-primary hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary sm:gap-2 sm:px-3 sm:text-sm"}
  aria-label="Adventure journal and recap"
  aria-expanded={expanded}
  aria-controls="adventure-recap-dialog"
  onclick={openDialog}
>
  <span class="icon-[lucide--book-open] h-4 w-4 shrink-0" aria-hidden="true"
  ></span>
  <span class="truncate">Recap</span>
</button>

{#if expanded}
  <div
    class="absolute inset-0 z-40"
    data-testid="adventure-recap-overlay"
    use:portalTo={overlayHost}
  >
    <button
      type="button"
      class="absolute inset-0 w-full bg-theme-bg/75"
      aria-label="Close journal and recap"
      onclick={closeDialog}
    ></button>
    <div
      bind:this={dialogPanel}
      use:focusTrap={true}
      id="adventure-recap-dialog"
      tabindex="-1"
      class="absolute inset-0 z-10 flex min-h-0 w-full flex-col overflow-hidden bg-theme-surface shadow-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:max-w-lg sm:border-l sm:border-theme-border"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adventure-recap-title"
      onkeydown={(event) => {
        if (dialogPanel) containTab(event, dialogPanel);
      }}
    >
      <div
        class="flex shrink-0 items-center justify-between gap-3 border-b border-theme-border px-4 py-3"
      >
        <h3
          id="adventure-recap-title"
          class="font-header text-base font-bold text-theme-text"
        >
          Journal &amp; recap
        </h3>
        <button
          bind:this={closeButton}
          type="button"
          class="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-theme-text text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary sm:min-h-9 sm:min-w-9"
          aria-label="Close journal and recap"
          onclick={closeDialog}
        >
          <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
        </button>
      </div>
      <div class="adventure-scrollbar min-h-0 flex-1 overflow-y-auto p-4">
        {#if manager.session && manager.recap}
          <AdventureStateSummary {manager} variant="panel" />
        {:else}
          <p
            class="text-sm text-theme-text"
            data-testid="adventure-recap-empty"
          >
            No recap entries yet. Take a turn to build your adventure journal.
          </p>
        {/if}
      </div>
    </div>
  </div>
{/if}
