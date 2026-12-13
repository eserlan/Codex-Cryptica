<script lang="ts">
  import {
    MAGIC_EVALUATION_DIMENSIONS,
    summarizeAssessmentStatuses,
    type MagicWorksheetDraft,
  } from "#lib/content/resources/magic-system-evaluation-worksheet.js";
  import WorksheetGoalsSection from "./WorksheetGoalsSection.svelte";
  import WorksheetDimensionCard from "./WorksheetDimensionCard.svelte";
  import WorksheetPrioritiesSection from "./WorksheetPrioritiesSection.svelte";

  let {
    draft = $bindable<MagicWorksheetDraft>(),
    onChange,
  }: {
    draft: MagicWorksheetDraft;
    onChange?: () => void;
  } = $props();

  const tally = $derived(summarizeAssessmentStatuses(draft));
</script>

<WorksheetGoalsSection bind:goals={draft.goals} {tally} {onChange} />

<section
  aria-labelledby="evaluation-dimensions-heading"
  class="mb-10 print:mb-6"
>
  <p
    class="font-mono text-xs uppercase tracking-[0.16em] text-theme-text print:text-black"
  >
    Part 2 · Ten Evaluation Dimensions
  </p>
  <h2
    id="evaluation-dimensions-heading"
    class="mt-1 font-header text-2xl font-bold text-theme-text print:text-black"
  >
    Audit each dimension against your goals
  </h2>
  <p
    class="mt-2 max-w-2xl text-base leading-relaxed text-theme-text print:text-black"
  >
    Cite concrete scenes, table rulings, or world notes as evidence. Use
    <strong>N/A</strong> wherever a dimension intentionally falls outside your magic
    system's goals.
  </p>

  <ol class="mt-6 list-none space-y-6 print:space-y-4">
    {#each MAGIC_EVALUATION_DIMENSIONS as dimension (dimension.id)}
      <WorksheetDimensionCard
        {dimension}
        bind:assessment={draft.dimensions[dimension.id]}
        {onChange}
      />
    {/each}
  </ol>
</section>

<WorksheetPrioritiesSection bind:priorities={draft.priorities} {onChange} />
