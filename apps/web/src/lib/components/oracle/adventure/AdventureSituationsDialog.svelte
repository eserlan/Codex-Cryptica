<!-- fallow-ignore-file complexity -- Situations dialog with trigger, empty state, and drawer. -->
<script lang="ts">
  import { tick } from "svelte";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import {
    describeScenarioMutationError,
    extractActiveHeardScenarios,
    extractHeardScenarios,
  } from "#lib/stores/oracle/adventure-scenarios.js";
  import { containTab, portalTo } from "./adventure-phone-surface.js";
  import AdventureScenarioControls from "./AdventureScenarioControls.svelte";

  let {
    manager,
    variant = "header",
    overlayHost,
    onAction,
  }: {
    manager: AdventureManager;
    variant?: "header" | "playbar" | "sheet" | "panel";
    overlayHost?: HTMLElement;
    onAction?: () => void;
  } = $props();

  let expanded = $state(false);
  let busy = $state(false);
  let error = $state<string | null>(null);

  let triggerButton = $state<HTMLButtonElement>();
  let closeButton = $state<HTMLButtonElement>();
  let dialogPanel = $state<HTMLElement>();

  const scenarios = $derived(extractHeardScenarios(manager.session));
  const activeScenarios = $derived(
    extractActiveHeardScenarios(manager.session),
  );

  const focusedId = $derived(
    manager.session?.scenarioCollection?.focusedScenarioId ?? "",
  );

  const focusedScenario = $derived(
    scenarios.find((item) => item.id === focusedId) ?? null,
  );

  const locked = $derived(
    manager.readOnly ||
      manager.phase === "generating" ||
      !!manager.session?.pendingRoll ||
      busy,
  );

  function openDialog(): void {
    expanded = true;
    void tick().then(() => {
      closeButton?.focus();
    });
  }

  function closeDialog(): void {
    expanded = false;
    triggerButton?.focus();
  }

  async function lookForRumours(): Promise<void> {
    if (locked) return;
    busy = true;
    error = null;
    try {
      const submission = manager.submitAction(
        "Ask around for local rumours and news.",
      );
      if (manager.phase === "generating") {
        closeDialog();
        onAction?.();
      }
      await submission;
    } catch (cause) {
      error = describeScenarioMutationError(cause);
    } finally {
      busy = false;
    }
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

{#if variant === "panel"}
  <!-- Embedded in the Journal: no trigger of its own. -->
{:else if variant === "sheet"}
  <button
    bind:this={triggerButton}
    type="button"
    class="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-theme-text px-3 py-2 text-sm font-medium text-theme-text transition hover:border-theme-primary hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    aria-label={`Adventure situations (${activeScenarios.length} active)`}
    aria-expanded={expanded}
    aria-controls="adventure-situations-dialog"
    onclick={openDialog}
  >
    <span class="flex items-center gap-2.5">
      <span class="icon-[lucide--compass] h-4 w-4 shrink-0" aria-hidden="true"
      ></span>
      <span>Situations</span>
    </span>
    <span
      class={[
        "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
        activeScenarios.length > 0
          ? "bg-theme-primary text-theme-on-primary"
          : "bg-theme-border/40 text-theme-text",
      ]}
    >
      {activeScenarios.length}
    </span>
  </button>
{:else}
  <button
    bind:this={triggerButton}
    type="button"
    data-testid="adventure-situations-trigger"
    class={variant === "playbar"
      ? "inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md border border-theme-text bg-theme-surface px-2 text-xs font-medium text-theme-text transition hover:border-theme-primary hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      : "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-md border border-theme-text px-2.5 text-xs font-medium text-theme-text transition hover:border-theme-primary hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary sm:gap-2 sm:px-3 sm:text-sm"}
    aria-label={activeScenarios.length > 0
      ? `Adventure situations (${activeScenarios.length} active)`
      : "Adventure situations"}
    aria-expanded={expanded}
    aria-controls="adventure-situations-dialog"
    onclick={openDialog}
  >
    <span class="icon-[lucide--compass] h-4 w-4 shrink-0" aria-hidden="true"
    ></span>
    <span class="truncate">Situations</span>
    {#if activeScenarios.length > 0}
      <span
        class="rounded-full bg-theme-primary px-1.5 py-0.5 text-xs font-semibold leading-none tabular-nums text-theme-on-primary"
      >
        {activeScenarios.length}
      </span>
    {/if}
  </button>
{/if}

{#snippet situationsContent()}
  <div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
    {#if error}
      <p
        role="alert"
        /* ui-check-ignore: Existing styling preserved while moving this panel into the Journal. */
        class="rounded-md border border-theme-danger/30 bg-theme-danger/10 p-2 text-xs text-theme-danger"
      >
        {error}
      </p>
    {/if}

    {#if scenarios.length > 0}
      <div
        class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-theme-border bg-theme-bg/50 p-3"
      >
        <div class="min-w-0 flex-1">
          <p class="text-xs font-semibold text-theme-text">Gather Rumours</p>
          <p class="text-helper text-theme-text">
            Ask locals, bartenders, or travellers about recent happenings.
          </p>
        </div>
        <button
          type="button"
          /* ui-check-ignore: Existing styling preserved while moving this panel into the Journal. */
          class="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-theme-border px-3 text-xs font-medium text-theme-text hover:bg-theme-primary/10 disabled:opacity-50"
          disabled={locked}
          onclick={() => void lookForRumours()}
        >
          <span class="icon-[lucide--ear] h-3.5 w-3.5" aria-hidden="true"
          ></span>
          {busy ? "Asking…" : "Look for local rumours"}
        </button>
      </div>

      <AdventureScenarioControls {manager} />
    {:else}
      <div
        class="space-y-3 rounded-lg border border-theme-border/60 bg-theme-bg/40 p-6 text-center"
      >
        <span
          class="icon-[lucide--compass] mx-auto block h-8 w-8 text-theme-text"
          aria-hidden="true"
        ></span>
        <p class="text-sm font-medium text-theme-text">
          No situations heard yet
        </p>
        <p class="mx-auto max-w-xs text-xs text-theme-text">
          Ask around for rumours, explore unfamiliar landmarks, or question
          locals to uncover ongoing events in this region.
        </p>
        <button
          type="button"
          /* ui-check-ignore: Existing styling preserved while moving this panel into the Journal. */
          class="inline-flex items-center gap-1.5 rounded-md bg-theme-primary px-3 py-2 text-xs font-semibold text-theme-on-primary hover:bg-theme-primary/90 disabled:opacity-50"
          disabled={locked}
          onclick={() => void lookForRumours()}
        >
          <span class="icon-[lucide--ear] h-3.5 w-3.5" aria-hidden="true"
          ></span>
          Look for local rumours
        </button>
      </div>
    {/if}
  </div>
{/snippet}

{#if variant === "panel"}
  <div class="flex min-h-0 flex-1 flex-col" id="adventure-situations-dialog">
    {@render situationsContent()}
  </div>
{:else if expanded}
  <div
    class="absolute inset-0 z-40"
    data-testid="adventure-situations-overlay"
    use:portalTo={overlayHost}
  >
    <button
      type="button"
      class="absolute inset-0 w-full bg-theme-bg/75"
      aria-label="Dismiss situations backdrop"
      onclick={closeDialog}
    ></button>
    <div
      bind:this={dialogPanel}
      id="adventure-situations-dialog"
      tabindex="-1"
      class="absolute inset-0 z-10 flex min-h-0 w-full flex-col overflow-hidden bg-theme-surface shadow-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:max-w-lg sm:border-l sm:border-theme-border"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adventure-situations-title"
      onkeydown={(event) => {
        if (dialogPanel) containTab(event, dialogPanel);
      }}
    >
      <header
        class="flex shrink-0 items-center justify-between gap-3 border-b border-theme-border p-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:p-4"
      >
        <div class="min-w-0">
          <h3
            id="adventure-situations-title"
            class="font-header text-lg font-bold text-theme-text"
          >
            Situations & Rumours
          </h3>
          <p class="truncate text-xs text-theme-text">
            {#if scenarios.length > 0}
              {scenarios.length}
              {scenarios.length === 1 ? "situation" : "situations"} known
              {#if focusedScenario}
                · Following: {focusedScenario.playerVisible.lead}
              {/if}
            {:else}
              No situations heard yet
            {/if}
          </p>
        </div>
        <button
          bind:this={closeButton}
          type="button"
          class="flex min-h-10 min-w-10 items-center justify-center rounded-md border border-theme-border text-theme-text hover:bg-theme-primary/10"
          aria-label="Close situations"
          onclick={closeDialog}
        >
          <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
        </button>
      </header>

      {@render situationsContent()}
    </div>
  </div>
{/if}
