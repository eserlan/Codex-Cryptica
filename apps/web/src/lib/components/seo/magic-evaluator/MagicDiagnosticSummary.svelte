<script lang="ts">
  import {
    MAGIC_INTENT_METADATA,
    MAGIC_STATUS_LABELS,
  } from "generator-engine/magic-evaluator";
  import type { MagicEvaluatorStore } from "#lib/stores/magic-evaluator.svelte.js";
  import MagicExportActions from "./MagicExportActions.svelte";
  import MagicIntentHints from "./MagicIntentHints.svelte";
  import MagicPriorityList from "./MagicPriorityList.svelte";

  let { store }: { store: MagicEvaluatorStore } = $props();

  const diagnostics = $derived(store.diagnostics);
  const counts = $derived(diagnostics.statusCounts);
  const intentMeta = $derived(MAGIC_INTENT_METADATA[diagnostics.intent]);
  const summaryStats = $derived([
    { label: "Fit", value: counts.fit },
    { label: "Needs revision", value: counts.needsRevision },
    { label: "Untested", value: counts.untested },
    { label: "N/A", value: counts.na },
  ]);
</script>

<aside
  aria-labelledby="magic-diagnostic-heading"
  class="rounded-2xl border border-theme-border bg-theme-surface p-5 sm:p-6 shadow-md space-y-6"
>
  <div class="space-y-1.5 border-b border-theme-border/70 pb-4">
    <p
      class="font-mono text-xs font-bold uppercase tracking-[0.2em] text-theme-text"
    >
      Step 3 · Live synthesis
    </p>
    <h2
      id="magic-diagnostic-heading"
      class="font-header text-xl sm:text-2xl font-bold text-theme-text"
    >
      Diagnostic summary &amp; priorities
    </h2>
    <p class="text-xs leading-relaxed text-theme-text">
      Judged against <strong>{intentMeta.label}</strong> — never reduced to a universal
      score or percentage grade.
    </p>
  </div>

  <div
    aria-label="Dimension status breakdown"
    class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2.5"
  >
    {#each summaryStats as stat (stat.label)}
      <div class="rounded-xl border border-theme-border bg-theme-bg p-3">
        <span class="block text-xs text-theme-text">{stat.label}</span>
        <span class="font-header text-xl font-bold text-theme-text">
          {stat.value}
        </span>
      </div>
    {/each}
  </div>

  <MagicIntentHints hints={diagnostics.intentHints} />

  <MagicPriorityList {store} items={diagnostics.revisionPriorities} />

  {#if diagnostics.acceptedQuirksAndNa.length > 0}
    <div class="space-y-2">
      <h3 class="font-header text-base font-bold text-theme-text">
        Accepted quirks &amp; deliberate N/A
      </h3>
      <ul class="space-y-2">
        {#each diagnostics.acceptedQuirksAndNa as item (item.dimensionId)}
          <li
            class="rounded-xl border border-theme-border bg-theme-bg p-3 text-xs leading-relaxed text-theme-text"
          >
            <strong class="text-sm">{item.title}</strong>
            <span> ({MAGIC_STATUS_LABELS[item.status]}): </span>
            <span>{item.note}</span>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  <MagicExportActions {store} />
</aside>
