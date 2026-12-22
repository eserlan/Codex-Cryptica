<script lang="ts">
  import { tick } from "svelte";
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import { portalTo } from "#lib/components/oracle/adventure/adventure-phone-surface.js";

  let {
    suggestions,
    disabled,
    visible,
    phone,
    overlayHost,
    onSelect,
  }: {
    suggestions: readonly string[];
    disabled: boolean;
    visible: boolean;
    phone: boolean;
    overlayHost?: HTMLElement;
    onSelect: (suggestion: string) => void | Promise<void>;
  } = $props();

  const uid = $props.id();
  const sheetId = `solo-suggestions-sheet-${uid}`;
  const sheetTitleId = `solo-suggestions-title-${uid}`;

  let chipsCollapsed = $state(false);
  let sheetOpen = $state(false);
  let submitting = $state(false);
  let triggerButton = $state<HTMLButtonElement>();
  let closeButton = $state<HTMLButtonElement>();

  const count = $derived(suggestions.length);
  const toggleLabel = $derived(
    chipsCollapsed ? `Suggested actions (${count})` : "Hide suggestions",
  );
  const chevronClass = $derived(
    `icon-[lucide--chevron-up] h-3.5 w-3.5 shrink-0 transition-transform ${chipsCollapsed ? "rotate-180" : ""}`,
  );
  const triggerText = $derived(
    `${count} suggested ${count === 1 ? "action" : "actions"}`,
  );

  $effect(() => {
    if (sheetOpen && (!visible || !phone || count === 0)) {
      sheetOpen = false;
    }
  });

  function openSheet(): void {
    sheetOpen = true;
    void tick().then(() => closeButton?.focus());
  }

  function closeSheet(): void {
    sheetOpen = false;
    void tick().then(() => {
      if (visible && triggerButton?.isConnected) triggerButton.focus();
    });
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (!sheetOpen || event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    closeSheet();
  }

  async function pick(suggestion: string, closeAfter: boolean): Promise<void> {
    if (disabled || submitting) return;
    submitting = true;
    if (closeAfter) sheetOpen = false;
    try {
      await onSelect(suggestion);
    } finally {
      submitting = false;
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#snippet phoneSheet()}
  <div
    class="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3"
    use:portalTo={overlayHost}
  >
    <div
      id={sheetId}
      role="dialog"
      aria-modal="true"
      aria-labelledby={sheetTitleId}
      data-testid="solo-suggestions-sheet"
      use:focusTrap
      class="w-full max-w-md space-y-3 rounded-xl border border-theme-border bg-theme-surface p-4 text-theme-text shadow-xl"
    >
      <div class="flex items-center justify-between gap-2">
        <h2 id={sheetTitleId} class="font-header text-base font-bold">
          Suggested actions
        </h2>
        <button
          bind:this={closeButton}
          type="button"
          data-testid="solo-suggestions-sheet-close"
          class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-theme-text/75 bg-theme-bg text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          aria-label="Close suggested actions"
          onclick={closeSheet}
        >
          <span aria-hidden="true" class="icon-[lucide--x] h-4 w-4"></span>
        </button>
      </div>
      <ul class="space-y-2">
        {#each suggestions as suggestion, index (index)}
          <li>
            <button
              type="button"
              data-testid="solo-suggestion-chip"
              class="flex min-h-11 w-full items-center rounded-lg border border-theme-text/75 bg-theme-bg px-3 py-2 text-left text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
              {disabled}
              onclick={() => void pick(suggestion, true)}
            >
              {suggestion}
            </button>
          </li>
        {/each}
      </ul>
    </div>
  </div>
{/snippet}

{#snippet phoneSuggestions()}
  <div class="flex items-center">
    <button
      bind:this={triggerButton}
      type="button"
      data-testid="solo-suggestions-sheet-trigger"
      aria-haspopup="dialog"
      aria-expanded={sheetOpen}
      aria-controls={sheetId}
      class="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-theme-text/75 bg-theme-bg px-3 py-1.5 text-xs font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
      {disabled}
      onclick={openSheet}
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--list-checks] h-3.5 w-3.5 shrink-0"
      ></span>
      <span>{triggerText}</span>
      <span
        aria-hidden="true"
        class="icon-[lucide--chevron-up] h-3.5 w-3.5 shrink-0"
      ></span>
    </button>
  </div>
  {#if sheetOpen}
    {@render phoneSheet()}
  {/if}
{/snippet}

{#snippet desktopChips()}
  <div class="flex flex-col gap-1.5 pb-1">
    <div class="flex items-center">
      <button
        type="button"
        data-testid="solo-suggestions-toggle"
        aria-expanded={!chipsCollapsed}
        class="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        onclick={() => (chipsCollapsed = !chipsCollapsed)}
      >
        <span aria-hidden="true" class={chevronClass}></span>
        <span>{toggleLabel}</span>
      </button>
    </div>
    {#if !chipsCollapsed}
      <div
        class="flex flex-wrap gap-2"
        role="group"
        aria-label="Suggested actions"
      >
        {#each suggestions as suggestion, index (index)}
          <button
            type="button"
            data-testid="solo-suggestion-chip"
            class="inline-flex min-h-11 max-w-full items-center rounded-full border border-theme-text/75 bg-theme-bg px-3.5 py-2 text-left text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
            {disabled}
            onclick={() => void pick(suggestion, false)}
          >
            <span class="break-words">{suggestion}</span>
          </button>
        {/each}
      </div>
    {/if}
  </div>
{/snippet}

{#if visible && count > 0}
  {#if phone}
    {@render phoneSuggestions()}
  {:else}
    {@render desktopChips()}
  {/if}
{/if}
