<script lang="ts">
  import { onMount } from "svelte";
  import type { OneShotMaterialiseOutcome } from "#lib/services/generators/one-shot-materialise-types.js";
  import { formatMaterialisationWarning } from "./one-shot-completion-actions.js";

  let {
    outcome,
    spoilerShielded = false,
    onOpenRoot,
    onFilterByLabel,
    onClose,
  }: {
    outcome: OneShotMaterialiseOutcome;
    spoilerShielded?: boolean;
    onOpenRoot: () => void;
    onFilterByLabel: () => void;
    onClose: () => void;
  } = $props();

  // The Save button that had focus is gone; keep focus inside the dialog.
  let heading: HTMLHeadingElement;
  onMount(() => heading.focus());

  const warningMessages = $derived(
    outcome.warnings.map((warning) =>
      formatMaterialisationWarning(warning, spoilerShielded),
    ),
  );
</script>

<section
  class="flex flex-col gap-4 rounded-lg border border-chrome-border bg-chrome-bg/25 p-4"
  aria-labelledby="one-shot-completion-heading"
  data-testid="one-shot-save-completion"
>
  <div class="flex flex-col gap-2">
    <div class="flex items-center gap-2">
      <span
        aria-hidden="true"
        class="icon-[lucide--check-circle-2] h-4 w-4 text-chrome-accent"
      ></span>
      <h3
        bind:this={heading}
        id="one-shot-completion-heading"
        tabindex="-1"
        class="text-helper font-bold uppercase tracking-wider text-chrome-text rounded outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
      >
        Adventure saved to your vault
      </h3>
    </div>
    <p class="text-sm font-semibold text-chrome-text">
      {outcome.rootTitle}
    </p>
    <div class="flex flex-wrap items-center gap-2">
      <span
        class="inline-flex items-center gap-1.5 rounded border border-chrome-muted bg-chrome-bg px-2.5 py-1 font-mono text-helper text-chrome-text"
        data-testid="one-shot-completion-label"
      >
        <span aria-hidden="true" class="icon-[lucide--tag] h-3.5 w-3.5"></span>
        {outcome.adventureLabel}
      </span>
    </div>
  </div>

  <dl
    class="grid grid-cols-2 gap-2 rounded border border-chrome-border/70 bg-chrome-bg/40 p-3 sm:grid-cols-4"
    data-testid="one-shot-completion-counts"
  >
    <div class="flex flex-col">
      <dt class="text-helper text-chrome-muted">New entries</dt>
      <dd class="text-sm font-bold text-chrome-text">{outcome.createdCount}</dd>
    </div>
    <div class="flex flex-col">
      <dt class="text-helper text-chrome-muted">Reused</dt>
      <dd class="text-sm font-bold text-chrome-text">{outcome.reusedCount}</dd>
    </div>
    <div class="flex flex-col">
      <dt class="text-helper text-chrome-muted">Connections</dt>
      <dd class="text-sm font-bold text-chrome-text">{outcome.edgesCreated}</dd>
    </div>
    <div class="flex flex-col">
      <dt class="text-helper text-chrome-muted">Hidden GM-only</dt>
      <dd class="text-sm font-bold text-chrome-text">{outcome.hiddenCount}</dd>
    </div>
  </dl>

  {#if outcome.edgesSkipped > 0}
    <p class="text-helper text-chrome-muted">
      {outcome.edgesSkipped} duplicate or skipped connection{outcome.edgesSkipped ===
      1
        ? ""
        : "s"} already handled.
    </p>
  {/if}

  {#if warningMessages.length > 0}
    <div
      class="rounded border border-chrome-muted bg-chrome-bg/40 px-3 py-2 text-helper text-chrome-text"
      data-testid="one-shot-completion-warnings"
    >
      <p class="font-semibold">Import notes</p>
      <ul class="mt-1 list-disc pl-4">
        {#each warningMessages as message, idx (`${idx}-${message}`)}
          <li>{message}</li>
        {/each}
      </ul>
    </div>
  {/if}

  <div
    class="flex flex-wrap items-center justify-end gap-2 border-t border-chrome-border pt-3"
  >
    <button
      type="button"
      class="rounded-lg border border-chrome-muted bg-chrome-bg px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-chrome-text transition-colors hover:border-chrome-accent"
      onclick={onClose}
    >
      Close
    </button>
    <button
      type="button"
      class="inline-flex items-center gap-1.5 rounded-lg border border-chrome-muted bg-chrome-bg px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-chrome-text transition-colors hover:border-chrome-accent"
      onclick={onFilterByLabel}
    >
      <span aria-hidden="true" class="icon-[lucide--filter] h-3.5 w-3.5"></span>
      Filter by adventure label
    </button>
    <button
      type="button"
      class="inline-flex items-center gap-1.5 rounded-lg bg-chrome-accent px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-chrome-on-accent transition-opacity hover:opacity-90"
      onclick={onOpenRoot}
    >
      <span aria-hidden="true" class="icon-[lucide--file-text] h-3.5 w-3.5"
      ></span>
      Open adventure root
    </button>
  </div>
</section>
