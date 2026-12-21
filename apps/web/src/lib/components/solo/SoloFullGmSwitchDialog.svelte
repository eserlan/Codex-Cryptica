<script lang="ts">
  import { tick } from "svelte";
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import {
    containTab,
    portalTo,
  } from "#lib/components/oracle/adventure/adventure-phone-surface.js";
  import type { SoloSwitchMode } from "./solo-full-gm-handoff.js";

  let {
    open,
    busy = false,
    switching = false,
    waitingForTurn = false,
    navigating = false,
    errorMessage = null,
    overlayHost,
    heading = "Open in full AI GM?",
    onStay,
    onConfirm,
  }: {
    open: boolean;
    busy?: boolean;
    switching?: boolean;
    waitingForTurn?: boolean;
    navigating?: boolean;
    errorMessage?: string | null;
    overlayHost?: HTMLElement;
    heading?: string;
    onStay: () => void;
    onConfirm: (mode: SoloSwitchMode) => void;
  } = $props();

  let dialogEl = $state<HTMLElement>();
  let stayButton = $state<HTMLButtonElement>();

  $effect(() => {
    if (!open) return;
    void tick().then(() => stayButton?.focus());
  });

  function handleWindowKey(event: KeyboardEvent): void {
    if (!open || navigating || event.key !== "Escape" || event.defaultPrevented)
      return;
    event.preventDefault();
    event.stopPropagation();
    onStay();
  }

  function handleDialogTab(event: KeyboardEvent): void {
    if (dialogEl) containTab(event, dialogEl);
  }

  const primaryClass =
    "inline-flex min-h-11 items-center justify-center rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed";
  const outlinedClass =
    "inline-flex min-h-11 items-center justify-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed";
</script>

<svelte:window onkeydown={handleWindowKey} />

{#snippet dialogCopy()}
  <p class="text-sm leading-relaxed text-theme-text">
    In full AI GM mode, world history, GM notes, and hidden secrets may be
    visible.
  </p>
  <p class="text-sm leading-relaxed text-theme-text">
    This opens the exact same saved adventure at this turn with no import,
    promotion, or copying. You can return to solo play at any time.
  </p>
  {#if busy && !waitingForTurn}
    <p
      class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-sm text-theme-text"
      role="status"
    >
      A response is currently in progress. Choose whether to wait for it to save
      or cancel it before switching.
    </p>
  {/if}
  {#if waitingForTurn}
    <p
      class="flex items-center gap-2 rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-sm text-theme-text"
      role="status"
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--loader-2] h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"
      ></span>
      <span>Waiting for the current turn to finish…</span>
    </p>
  {/if}
  {#if errorMessage}
    <p
      role="alert"
      data-testid="solo-full-gm-error"
      class="rounded-lg border border-theme-danger bg-theme-bg px-3 py-2 text-sm text-theme-text"
    >
      {errorMessage}
    </p>
  {/if}
{/snippet}

{#snippet dialogActions()}
  <div class="flex flex-wrap items-center justify-end gap-2 pt-2">
    <button
      bind:this={stayButton}
      type="button"
      class={outlinedClass}
      data-testid="solo-full-gm-stay"
      disabled={navigating}
      onclick={() => {
        if (!navigating) onStay();
      }}
    >
      Stay in solo play
    </button>
    {#if waitingForTurn}
      <button
        type="button"
        class={primaryClass}
        data-testid="solo-full-gm-cancel-confirm"
        onclick={() => onConfirm("cancel")}
      >
        Cancel turn & open now
      </button>
    {:else if busy}
      <button
        type="button"
        class={outlinedClass}
        data-testid="solo-full-gm-cancel-confirm"
        disabled={switching}
        onclick={() => onConfirm("cancel")}
      >
        Cancel turn & open full AI GM
      </button>
      <button
        type="button"
        class={primaryClass}
        data-testid="solo-full-gm-wait-confirm"
        disabled={switching}
        onclick={() => onConfirm("wait")}
      >
        Wait and open full AI GM
      </button>
    {:else}
      <button
        type="button"
        class={primaryClass}
        data-testid="solo-full-gm-confirm"
        disabled={switching}
        onclick={() => onConfirm("wait")}
      >
        {switching ? "Opening…" : "Open full AI GM"}
      </button>
    {/if}
  </div>
{/snippet}

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center p-4"
    use:portalTo={overlayHost}
  >
    <button
      type="button"
      class="absolute inset-0 bg-black/85 backdrop-blur-md"
      aria-label="Stay in solo play"
      disabled={navigating}
      onclick={() => {
        if (!navigating) onStay();
      }}
    ></button>
    <div
      bind:this={dialogEl}
      use:focusTrap
      role="dialog"
      aria-modal="true"
      aria-labelledby="solo-full-gm-dialog-title"
      data-testid="solo-full-gm-confirm-dialog"
      tabindex="-1"
      class="relative z-10 w-full max-w-md space-y-4 rounded-xl border border-theme-border bg-theme-surface p-5 text-theme-text shadow-2xl"
      onkeydown={handleDialogTab}
    >
      <h2
        id="solo-full-gm-dialog-title"
        class="font-header text-lg font-bold text-theme-text"
      >
        {heading}
      </h2>
      {@render dialogCopy()}
      {@render dialogActions()}
    </div>
  </div>
{/if}
