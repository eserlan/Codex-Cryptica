<script lang="ts">
  import {
    MAGIC_DIMENSIONS,
    MAGIC_DIMENSION_STATUSES,
    MAGIC_STATUS_LABELS,
    type MagicDimensionStatus,
  } from "generator-engine/magic-evaluator";
  import type { MagicEvaluatorStore } from "#lib/stores/magic-evaluator.svelte.js";
  import MagicDimensionCard from "./MagicDimensionCard.svelte";

  let { store }: { store: MagicEvaluatorStore } = $props();

  type FilterOption = "all" | MagicDimensionStatus;
  let activeFilter = $state<FilterOption>("all");

  const filteredDimensions = $derived(
    activeFilter === "all"
      ? MAGIC_DIMENSIONS
      : MAGIC_DIMENSIONS.filter(
          (dim) => store.evaluation.dimensions[dim.id].status === activeFilter,
        ),
  );

  const countFor = (filter: FilterOption): number => {
    if (filter === "all") return MAGIC_DIMENSIONS.length;
    const c = store.diagnostics.statusCounts;
    if (filter === "fit") return c.fit;
    if (filter === "needs-revision") return c.needsRevision;
    if (filter === "untested") return c.untested;
    return c.na;
  };
</script>

<section aria-labelledby="magic-dimensions-heading" class="space-y-4">
  <div
    class="rounded-2xl border border-theme-border bg-theme-surface p-5 sm:p-6 shadow-md space-y-4"
  >
    <div
      class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3"
    >
      <div>
        <p
          class="font-mono text-xs font-bold uppercase tracking-[0.2em] text-theme-text"
        >
          Step 2
        </p>
        <h2
          id="magic-dimensions-heading"
          class="font-header text-xl sm:text-2xl font-bold text-theme-text"
        >
          Ten-dimension self-assessment
        </h2>
        <p class="mt-1 text-sm leading-relaxed text-theme-text">
          Mark each dimension against your chosen design intent. Use
          <strong>N/A</strong> wherever a mechanical rule would work against your
          goals.
        </p>
      </div>
    </div>

    <div
      role="group"
      aria-label="Filter dimensions by status"
      class="flex flex-wrap gap-2"
    >
      {#each ["all", ...MAGIC_DIMENSION_STATUSES] as option (option)}
        {@const filterOption = option as FilterOption}
        {@const selected = activeFilter === filterOption}
        {@const label =
          filterOption === "all" ? "All" : MAGIC_STATUS_LABELS[filterOption]}
        <button
          type="button"
          aria-pressed={selected}
          onclick={() => (activeFilter = filterOption)}
          class="inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer {selected
            ? 'border-theme-primary bg-theme-primary text-theme-on-primary'
            : 'border-theme-border-interactive bg-theme-bg text-theme-text hover:border-theme-primary'}"
        >
          <span>{label}</span>
          <span>({countFor(filterOption)})</span>
        </button>
      {/each}
    </div>
  </div>

  {#if filteredDimensions.length === 0}
    <div
      class="rounded-2xl border border-theme-border bg-theme-surface p-6 text-center space-y-2"
    >
      <p class="text-sm text-theme-text">
        No dimensions currently match the "{activeFilter === "all"
          ? "All"
          : MAGIC_STATUS_LABELS[activeFilter]}" filter.
      </p>
      <button
        type="button"
        onclick={() => (activeFilter = "all")}
        class="rounded-lg border border-theme-border-interactive bg-theme-bg px-3.5 py-1.5 text-sm font-semibold text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
      >
        Show all ten dimensions
      </button>
    </div>
  {:else}
    <div class="space-y-4">
      {#each filteredDimensions as dimension, index (dimension.id)}
        <MagicDimensionCard {store} {dimension} {index} />
      {/each}
    </div>
  {/if}
</section>
