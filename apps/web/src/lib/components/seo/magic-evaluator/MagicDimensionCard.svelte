<script lang="ts">
  import {
    MAGIC_DIMENSION_STATUSES,
    MAGIC_LIMITS,
    MAGIC_STATUS_LABELS,
    type MagicDimensionDefinition,
    type MagicDimensionStatus,
  } from "generator-engine/magic-evaluator";
  import type { MagicEvaluatorStore } from "#lib/stores/magic-evaluator.svelte.js";

  let {
    store,
    dimension,
    index,
  }: {
    store: MagicEvaluatorStore;
    dimension: MagicDimensionDefinition;
    index: number;
  } = $props();

  const assessment = $derived(store.evaluation.dimensions[dimension.id]);
  const pinned = $derived(
    store.evaluation.pinnedPriorities.includes(dimension.id),
  );
  const intentNote = $derived(
    dimension.intentGuidance[store.evaluation.profile.intent],
  );

  function statusBadgeClasses(status: MagicDimensionStatus): string {
    if (status === "fit") {
      return "border-theme-primary bg-theme-primary/15 text-theme-text";
    }
    if (status === "needs-revision") {
      return "border-theme-warning bg-theme-warning/20 text-theme-text";
    }
    if (status === "na") {
      return "border-theme-border bg-theme-bg text-theme-text";
    }
    return "border-theme-border bg-theme-surface text-theme-text";
  }
</script>

<article
  id="dimension-{dimension.id}"
  class="scroll-mt-24 rounded-2xl border border-theme-border bg-theme-surface p-5 shadow-sm space-y-4"
>
  <div
    class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3"
  >
    <div class="space-y-1 min-w-0">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-mono text-xs font-bold text-theme-text">
          {String(index + 1).padStart(2, "0")}
        </span>
        <h3 class="font-header text-lg font-bold text-theme-text">
          {dimension.title}
        </h3>
        <span
          class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold {statusBadgeClasses(
            assessment.status,
          )}"
        >
          {MAGIC_STATUS_LABELS[assessment.status]}
        </span>
        {#if dimension.softNaNatural && store.evaluation.profile.intent === "soft"}
          <span
            class="inline-flex items-center rounded-full border border-theme-border bg-theme-bg px-2.5 py-0.5 text-xs text-theme-text"
          >
            N/A often fits Soft magic
          </span>
        {/if}
      </div>
      <p class="text-sm leading-relaxed text-theme-text">
        {dimension.shortPrompt}
      </p>
      <p class="text-xs leading-relaxed text-theme-text/90">
        <strong>For {store.evaluation.profile.intent} magic:</strong>
        {intentNote}
      </p>
    </div>

    {#if assessment.status !== "needs-revision"}
      <button
        type="button"
        aria-pressed={pinned}
        onclick={() => store.togglePriorityPin(dimension.id)}
        class="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer {pinned
          ? 'border-theme-primary bg-theme-primary/15 text-theme-text'
          : 'border-theme-border-interactive bg-theme-bg text-theme-text hover:border-theme-primary'}"
      >
        <span
          class="{pinned
            ? 'icon-[lucide--bookmark-check]'
            : 'icon-[lucide--bookmark-plus]'} h-3.5 w-3.5"
          aria-hidden="true"
        ></span>
        {pinned ? "Pinned to priorities" : "Pin to priorities"}
      </button>
    {/if}
  </div>

  <div
    role="group"
    aria-label="Status for {dimension.title}"
    class="flex flex-wrap gap-2"
  >
    {#each MAGIC_DIMENSION_STATUSES as status (status)}
      {@const selected = assessment.status === status}
      <button
        type="button"
        aria-pressed={selected}
        onclick={() => store.setDimensionStatus(dimension.id, status)}
        class="min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer {selected
          ? 'border-theme-primary bg-theme-primary text-theme-on-primary'
          : 'border-theme-border-interactive bg-theme-bg text-theme-text hover:border-theme-primary'}"
      >
        {MAGIC_STATUS_LABELS[status]}
      </button>
    {/each}
  </div>

  <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
    <div class="space-y-1">
      <label
        for="{dimension.id}-evidence"
        class="block text-xs font-semibold text-theme-text"
      >
        Evidence in rules or scenes
      </label>
      <textarea
        id="{dimension.id}-evidence"
        rows="2"
        maxlength={MAGIC_LIMITS.dimensionField}
        value={assessment.evidence}
        oninput={(e) =>
          store.updateDimension(dimension.id, {
            evidence: e.currentTarget.value,
          })}
        placeholder={assessment.status === "na"
          ? "Explain briefly why this dimension is N/A for your system."
          : dimension.evidenceHint}
        class="w-full resize-y rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-sm text-theme-text placeholder:text-theme-text/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      ></textarea>
    </div>

    <div class="space-y-1">
      <label
        for="{dimension.id}-questions"
        class="block text-xs font-semibold text-theme-text"
      >
        Open questions
      </label>
      <textarea
        id="{dimension.id}-questions"
        rows="2"
        maxlength={MAGIC_LIMITS.dimensionField}
        value={assessment.openQuestions}
        oninput={(e) =>
          store.updateDimension(dimension.id, {
            openQuestions: e.currentTarget.value,
          })}
        placeholder={dimension.openQuestionsHint}
        class="w-full resize-y rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-sm text-theme-text placeholder:text-theme-text/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      ></textarea>
    </div>

    <div class="space-y-1">
      <label
        for="{dimension.id}-revision"
        class="block text-xs font-semibold text-theme-text"
      >
        Revision action
      </label>
      <textarea
        id="{dimension.id}-revision"
        rows="2"
        maxlength={MAGIC_LIMITS.dimensionField}
        value={assessment.revisionAction}
        oninput={(e) =>
          store.updateDimension(dimension.id, {
            revisionAction: e.currentTarget.value,
          })}
        placeholder={dimension.revisionActionHint}
        class="w-full resize-y rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-sm text-theme-text placeholder:text-theme-text/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      ></textarea>
    </div>

    <div class="space-y-1">
      <label
        for="{dimension.id}-quirk"
        class="block text-xs font-semibold text-theme-text"
      >
        Accepted quirk or N/A rationale
      </label>
      <textarea
        id="{dimension.id}-quirk"
        rows="2"
        maxlength={MAGIC_LIMITS.dimensionField}
        value={assessment.acceptedQuirk}
        oninput={(e) =>
          store.updateDimension(dimension.id, {
            acceptedQuirk: e.currentTarget.value,
          })}
        placeholder="Optional: note a deliberate trade-off, mystery, or why N/A fits."
        class="w-full resize-y rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-sm text-theme-text placeholder:text-theme-text/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      ></textarea>
    </div>
  </div>
</article>
