<script lang="ts">
  import {
    DIMENSION_STATUS_OPTIONS,
    type DimensionAssessment,
    type DimensionStatus,
    type EvaluationDimensionDefinition,
  } from "#lib/content/resources/magic-system-evaluation-worksheet.js";
  import WorksheetTextField from "./WorksheetTextField.svelte";

  let {
    dimension,
    assessment = $bindable<DimensionAssessment>(),
    onChange,
  }: {
    dimension: EvaluationDimensionDefinition;
    assessment: DimensionAssessment;
    onChange?: () => void;
  } = $props();

  function toggleStatus(status: DimensionStatus) {
    assessment.status = assessment.status === status ? null : status;
    onChange?.();
  }
</script>

<li
  id="dimension-{dimension.id}"
  class="rounded-xl border border-theme-border bg-theme-surface p-5 sm:p-6 shadow-sm print:break-inside-avoid print:border-neutral-400 print:bg-white print:p-4 print:shadow-none"
  style:background-image="var(--bg-texture-overlay)"
>
  <div class="flex flex-wrap items-baseline justify-between gap-2">
    <h3 class="font-header text-xl font-bold text-theme-text print:text-black">
      {dimension.number}. {dimension.title}
    </h3>
    <span
      class="font-mono text-xs uppercase tracking-[0.14em] text-theme-text print:text-black"
    >
      Dimension {dimension.number} of 10
    </span>
  </div>

  <p class="mt-2 text-base font-medium text-theme-text print:text-black">
    {dimension.coreQuestion}
  </p>

  <div class="mt-4">
    <p class="font-header text-sm font-bold text-theme-text print:text-black">
      Status against intended design goals
    </p>
    <div
      class="mt-2 flex flex-wrap gap-2 print:hidden"
      role="group"
      aria-label="{dimension.title} fit status"
    >
      {#each DIMENSION_STATUS_OPTIONS as option (option.id)}
        {@const selected = assessment.status === option.id}
        <button
          type="button"
          aria-pressed={selected}
          title={option.summary}
          onclick={() => toggleStatus(option.id)}
          class="min-h-10 rounded-lg border px-3.5 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text {selected
            ? 'border-theme-primary bg-theme-primary text-theme-on-primary'
            : 'border-theme-text/75 bg-theme-bg text-theme-text hover:border-theme-primary'}"
        >
          {option.label}
        </button>
      {/each}
    </div>
    <p class="mt-1.5 hidden text-sm text-black print:block">
      Status:
      {#each DIMENSION_STATUS_OPTIONS as option, index (option.id)}
        {index > 0 ? "  " : ""}[{assessment.status === option.id ? "x" : " "}] {option.label}
      {/each}
    </p>
    <p class="mt-2 text-sm text-theme-text print:text-black">
      <strong>When N/A fits:</strong>
      {dimension.naGuidance}
    </p>
  </div>

  <div class="mt-5 grid gap-4">
    <WorksheetTextField
      id="dim-{dimension.id}-evidence"
      label="Evidence"
      hint={dimension.evidencePrompt}
      multiline
      bind:value={assessment.evidence}
      placeholder="Write down specific scenes, rulings, or setting notes..."
      labelClass="block font-header text-sm font-bold text-theme-text print:text-black"
      {onChange}
    />

    <WorksheetTextField
      id="dim-{dimension.id}-questions"
      label="Open questions"
      hint={dimension.openQuestionsPrompt}
      multiline
      bind:value={assessment.openQuestions}
      placeholder="List unresolved assumptions, contradictions, or edge cases..."
      labelClass="block font-header text-sm font-bold text-theme-text print:text-black"
      {onChange}
    />

    <WorksheetTextField
      id="dim-{dimension.id}-actions"
      label="Revision actions"
      hint={dimension.revisionPrompt}
      multiline
      bind:value={assessment.revisionActions}
      placeholder="Record concrete edits, cuts, or playtests..."
      labelClass="block font-header text-sm font-bold text-theme-text print:text-black"
      {onChange}
    />
  </div>
</li>
