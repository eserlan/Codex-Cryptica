<script lang="ts">
  import {
    DIMENSION_STATUS_OPTIONS,
    INTENT_MODE_OPTIONS,
    MAGIC_EVALUATION_DIMENSIONS,
    WORKED_EXAMPLE,
    buildWorksheetMarkdown,
  } from "#lib/content/resources/magic-system-evaluation-worksheet.js";
  import { createDynamicCopier } from "./worksheet-copier.svelte.js";

  let {
    includeInPrint = false,
  }: {
    includeInPrint?: boolean;
  } = $props();

  const statusLabelById = new Map(
    DIMENSION_STATUS_OPTIONS.map((opt) => [opt.id, opt.label]),
  );
  const intentLabelById = new Map(
    INTENT_MODE_OPTIONS.map((opt) => [opt.id, opt.label]),
  );

  const exampleCopier = createDynamicCopier(
    () =>
      buildWorksheetMarkdown(WORKED_EXAMPLE.draft, { includePrompts: false }),
    {
      successMessage: "Copied the Salt-Wick Oaths worked example as Markdown.",
      errorMessage:
        "Clipboard copy is unavailable. Copy the worked example Markdown manually below.",
    },
  );

  const copyLabel = $derived(
    exampleCopier.label(
      "Copy example as Markdown",
      "Copied example",
      "Copy failed — select below",
    ),
  );

  const { goals, dimensions, priorities } = WORKED_EXAMPLE.draft;
</script>

<section
  aria-labelledby="worked-example-heading"
  class="rounded-xl border border-theme-border bg-theme-surface p-5 sm:p-6 shadow-sm {includeInPrint
    ? 'print:mt-8 print:border-neutral-400 print:bg-white print:p-4 print:shadow-none'
    : 'print:hidden'}"
  style:background-image="var(--bg-texture-overlay)"
  data-testid="worked-example-section"
>
  <div class="flex flex-wrap items-start justify-between gap-4">
    <div class="max-w-2xl">
      <p
        class="font-mono text-xs uppercase tracking-[0.16em] text-theme-text print:text-black"
      >
        Completed Worked Example
      </p>
      <h2
        id="worked-example-heading"
        class="mt-1 font-header text-2xl font-bold text-theme-text print:text-black"
      >
        {WORKED_EXAMPLE.title}
      </h2>
      <p class="mt-1 text-sm font-medium text-theme-text print:text-black">
        {WORKED_EXAMPLE.subtitle}
      </p>
    </div>

    <button
      type="button"
      onclick={exampleCopier.copy}
      class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-semibold text-theme-text transition-colors hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text print:hidden"
    >
      <span
        class="{exampleCopier.state === 'copied'
          ? 'icon-[lucide--check]'
          : 'icon-[lucide--copy]'} h-4 w-4"
        aria-hidden="true"
      ></span>
      {copyLabel}
    </button>
  </div>

  <span class="sr-only" role="status" aria-live="polite">
    {exampleCopier.announcement}
  </span>

  {#if exampleCopier.manualFallbackText}
    <div
      class="mt-4 rounded-lg border border-theme-border bg-theme-bg p-4 print:hidden"
      data-testid="example-copy-fallback"
    >
      <p class="text-sm text-theme-text">
        Your browser blocked clipboard access. Select and copy the worked
        example Markdown below:
      </p>
      <textarea
        readonly
        rows="6"
        aria-label="Worked example Markdown for manual copying"
        class="mt-2 w-full rounded border border-theme-text/75 bg-theme-surface p-2 font-mono text-xs text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        onfocus={(e) => e.currentTarget.select()}
        >{exampleCopier.manualFallbackText}</textarea
      >
      <button
        type="button"
        onclick={exampleCopier.clearFallback}
        class="mt-2 rounded border border-theme-text/75 bg-theme-surface px-3 py-1 text-sm text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      >
        Close
      </button>
    </div>
  {/if}

  <p class="mt-4 text-base leading-relaxed text-theme-text print:text-black">
    {WORKED_EXAMPLE.premiseSummary}
  </p>

  <dl
    class="mt-5 grid gap-3 rounded-lg border border-theme-border bg-theme-bg p-4 text-sm sm:grid-cols-2 print:border-neutral-400 print:bg-white print:text-black"
  >
    <div>
      <dt class="font-mono text-xs uppercase tracking-[0.12em]">
        Design intent
      </dt>
      <dd class="mt-0.5 font-semibold">
        {goals.intentMode ? intentLabelById.get(goals.intentMode) : "Unset"}
      </dd>
    </div>
    <div>
      <dt class="font-mono text-xs uppercase tracking-[0.12em]">
        Genre &amp; tone
      </dt>
      <dd class="mt-0.5">{goals.genreAndTone}</dd>
    </div>
    <div>
      <dt class="font-mono text-xs uppercase tracking-[0.12em]">
        What it is meant to do
      </dt>
      <dd class="mt-0.5">{goals.tableOrStoryGoal}</dd>
    </div>
    <div>
      <dt class="font-mono text-xs uppercase tracking-[0.12em]">
        Intended experience
      </dt>
      <dd class="mt-0.5">{goals.intendedExperience}</dd>
    </div>
  </dl>

  <ol class="mt-6 list-none space-y-4">
    {#each MAGIC_EVALUATION_DIMENSIONS as dimension (dimension.id)}
      {@const item = dimensions[dimension.id]}
      <li
        class="rounded-lg border border-theme-border bg-theme-bg p-4 print:break-inside-avoid print:border-neutral-400 print:bg-white print:text-black"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3
            class="font-header text-lg font-bold text-theme-text print:text-black"
          >
            {dimension.number}. {dimension.title}
          </h3>
          <span
            class="inline-flex items-center rounded-md border border-theme-border bg-theme-surface px-2.5 py-0.5 font-mono text-xs font-semibold text-theme-text print:border-neutral-500 print:bg-white print:text-black"
          >
            {item.status ? statusLabelById.get(item.status) : "Unassessed"}
          </span>
        </div>
        <dl
          class="mt-3 space-y-2 text-sm leading-relaxed text-theme-text print:text-black"
        >
          <div>
            <dt class="inline font-bold">Evidence:</dt>
            <dd class="inline">{item.evidence}</dd>
          </div>
          <div>
            <dt class="inline font-bold">Open questions:</dt>
            <dd class="inline">{item.openQuestions}</dd>
          </div>
          <div>
            <dt class="inline font-bold">Revision actions:</dt>
            <dd class="inline">{item.revisionActions}</dd>
          </div>
        </dl>
      </li>
    {/each}
  </ol>

  <div
    class="mt-6 rounded-lg border border-theme-border bg-theme-bg p-4 print:break-inside-avoid print:border-neutral-400 print:bg-white print:text-black"
  >
    <h3 class="font-header text-lg font-bold text-theme-text print:text-black">
      Revision priorities for {WORKED_EXAMPLE.title}
    </h3>
    <dl
      class="mt-3 space-y-2 text-sm leading-relaxed text-theme-text print:text-black"
    >
      <div>
        <dt class="font-bold">Highest-leverage fixes:</dt>
        <dd class="mt-0.5 whitespace-pre-line">
          {priorities.highestLeverageFixes}
        </dd>
      </div>
      <div>
        <dt class="font-bold">Accepted quirks &amp; deliberate N/A choices:</dt>
        <dd class="mt-0.5">{priorities.acceptedQuirks}</dd>
      </div>
      <div>
        <dt class="font-bold">Next scene, chapter, or session test:</dt>
        <dd class="mt-0.5">{priorities.nextPlaytestCheck}</dd>
      </div>
    </dl>
    <p
      class="mt-4 border-t border-theme-border pt-3 text-sm italic text-theme-text print:border-neutral-400 print:text-black"
    >
      {WORKED_EXAMPLE.takeaway}
    </p>
  </div>
</section>
