<script lang="ts">
  import { onMount } from "svelte";

  let {
    active,
    oocGenerating = false,
    rollMutationPending = false,
    draft = "",
    oocDraft = "",
    cancelTestId,
    messageTestId,
    rowTestId,
    cancelButton = $bindable(),
    onCancel,
  }: {
    active: boolean;
    oocGenerating?: boolean;
    rollMutationPending?: boolean;
    draft?: string;
    oocDraft?: string;
    cancelTestId?: string;
    messageTestId?: string;
    rowTestId?: string;
    cancelButton?: HTMLButtonElement;
    onCancel: () => void;
  } = $props();

  const GENERATION_MESSAGES = [
    "The Oracle traces the threads of consequence…",
    "Fate gathers around your choice…",
    "The world shifts in answer to your action…",
    "The next turn of the tale is taking shape…",
  ] as const;

  let messageIndex = $state(0);

  onMount(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const interval = window.setInterval(() => {
      messageIndex = (messageIndex + 1) % GENERATION_MESSAGES.length;
    }, 2_800);
    return () => window.clearInterval(interval);
  });

  const visibleMessage = $derived(
    rollMutationPending
      ? "Recording roll outcome…"
      : oocGenerating
        ? "GM is answering (out of character)…"
        : GENERATION_MESSAGES[messageIndex],
  );
  const srStatus = $derived(
    rollMutationPending
      ? "Recording roll outcome…"
      : oocGenerating
        ? "GM is answering (out of character)…"
        : "Oracle is responding…",
  );
  const previewLabel = $derived(
    oocGenerating && oocDraft.trim()
      ? `Asking GM: ${oocDraft}`
      : !oocGenerating && draft.trim()
        ? `Playing: ${draft}`
        : null,
  );
  const previewTitle = $derived(oocGenerating ? oocDraft : draft);
</script>

<div
  class={active ? "flex items-center justify-between gap-3 py-1" : "hidden"}
  data-testid={rowTestId}
>
  <div class="min-w-0">
    <p
      class="flex items-center gap-2 text-sm text-theme-text"
      aria-hidden="true"
      data-testid={messageTestId}
    >
      <span
        class="icon-[lucide--sparkles] h-4 w-4 shrink-0 motion-safe:animate-pulse"
        aria-hidden="true"
      ></span>
      <span>{visibleMessage}</span>
    </p>
    {#if active}
      <span class="sr-only" role="status">{srStatus}</span>
    {/if}
    {#if previewLabel}
      <p class="truncate text-xs text-theme-text" title={previewTitle}>
        {previewLabel}
      </p>
    {/if}
  </div>
  {#if !rollMutationPending}
    <button
      bind:this={cancelButton}
      type="button"
      data-testid={cancelTestId}
      class="inline-flex min-h-11 shrink-0 items-center rounded-md border border-theme-text/75 bg-theme-bg px-3 text-sm font-medium text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      onclick={onCancel}
    >
      Cancel
    </button>
  {/if}
</div>
