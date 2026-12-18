<script lang="ts">
  import { onDestroy, untrack } from "svelte";

  /**
   * Shared "What happened so far / Party choices" field (#6028). Pre-fills
   * from the Canvas play-state brief until the GM types; typed text is never
   * replaced by background updates, only by "Refresh from Canvas state".
   * Text already in the field when it mounts counts as the GM's own; text
   * that was only pre-filled is cleared on unmount so a reopen pre-fills anew.
   */
  let {
    value = $bindable(""),
    brief = "",
    id,
    disabled = false,
    rows = 3,
  }: {
    value?: string;
    brief?: string;
    id: string;
    disabled?: boolean;
    rows?: number;
  } = $props();

  let hasManualEdit = $state(
    untrack(() => value.trim() !== "" && value !== brief),
  );

  $effect(() => {
    const nextBrief = brief;
    untrack(() => {
      if (!hasManualEdit && value !== nextBrief) value = nextBrief;
    });
  });

  onDestroy(() => {
    if (!hasManualEdit) value = "";
  });

  function refreshFromCanvas() {
    value = brief;
    hasManualEdit = false;
  }
</script>

<div class="space-y-1">
  <div class="flex items-center justify-between gap-2">
    <label for={id} class="block font-semibold text-helper text-theme-text">
      What happened so far / Party choices
    </label>
    {#if brief}
      <button
        type="button"
        onclick={refreshFromCanvas}
        {disabled}
        title="Replace this text with the current Canvas play state"
        class="inline-flex min-h-11 items-center gap-1 rounded-md px-1.5 text-helper font-semibold text-theme-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed md:min-h-8"
      >
        <span class="icon-[lucide--refresh-cw] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Refresh from Canvas state
      </button>
    {/if}
  </div>
  <textarea
    {id}
    {rows}
    bind:value
    oninput={() => (hasManualEdit = true)}
    maxlength="1200"
    {disabled}
    placeholder="Optional table context (missed clues, new allies, burned sites)..."
    class="w-full px-2.5 py-1.5 rounded-md border border-theme-text/75 bg-theme-bg text-helper text-theme-text focus:outline-none focus:ring-1 focus:ring-theme-primary"
  ></textarea>
</div>
