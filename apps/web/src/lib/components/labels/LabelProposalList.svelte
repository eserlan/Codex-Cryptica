<script lang="ts">
  import type { LabelSuggestion } from "@codex/vault-engine";
  let {
    suggestions,
    saving,
    onAccept,
    onDismiss,
  }: {
    suggestions: LabelSuggestion[];
    saving: boolean;
    onAccept: (labels: string[]) => void;
    onDismiss: (labels: string[]) => void;
  } = $props();
  const uid = $props.id();
  const buttonClass =
    "touch-target min-h-7 min-w-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11 rounded px-2 py-1 text-xs text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-theme-primary disabled:opacity-50";
</script>

{#if suggestions.length}
  <p class="font-semibold">Suggested labels</p>
  <div class="flex flex-wrap gap-1.5">
    {#each suggestions as proposal, index (proposal.label)}
      <div class="flex max-w-full items-center rounded bg-theme-bg">
        <button
          type="button"
          class={buttonClass}
          disabled={saving}
          aria-label="Add {proposal.label}{proposal.existing
            ? ' (existing label)'
            : ' (new label)'}"
          title={proposal.evidence}
          aria-describedby={`${uid}-evidence-${index}`}
          onclick={() => onAccept([proposal.label])}
        >
          <span aria-hidden="true">+</span>
          <span class="wrap-anywhere">{proposal.label}</span>
          {#if !proposal.existing}<span class="font-semibold"> · New</span>{/if}
        </button>
        <span id={`${uid}-evidence-${index}`} class="sr-only"
          >{proposal.evidence}</span
        >
        <button
          type="button"
          class={buttonClass}
          disabled={saving}
          aria-label="Dismiss {proposal.label}"
          onclick={() => onDismiss([proposal.label])}
        >
          <span aria-hidden="true" class="icon-[lucide--x] h-3.5 w-3.5"></span>
        </button>
      </div>
    {/each}
  </div>
  <div class="flex flex-wrap gap-1">
    <button
      type="button"
      class={buttonClass}
      disabled={saving}
      onclick={() => onAccept(suggestions.map((proposal) => proposal.label))}
      >Accept all</button
    >
    <button
      type="button"
      class={buttonClass}
      disabled={saving}
      onclick={() => onDismiss(suggestions.map((proposal) => proposal.label))}
      >Dismiss all</button
    >
  </div>
{/if}
