<script lang="ts">
  import {
    INTENT_MODE_OPTIONS,
    type MagicIntentMode,
    type StatusTally,
    type WorksheetGoalHeader,
  } from "#lib/content/resources/magic-system-evaluation-worksheet.js";
  import WorksheetTextField from "./WorksheetTextField.svelte";

  let {
    goals = $bindable<WorksheetGoalHeader>(),
    tally,
    onChange,
  }: {
    goals: WorksheetGoalHeader;
    tally: StatusTally;
    onChange?: () => void;
  } = $props();

  function toggleIntent(mode: MagicIntentMode) {
    goals.intentMode = goals.intentMode === mode ? null : mode;
    onChange?.();
  }

  const tallyItems = $derived([
    { label: "Fit", count: tally.fit },
    { label: "Needs revision", count: tally.needsRevision },
    { label: "Untested", count: tally.untested },
    { label: "N/A", count: tally.na },
    { label: "Unassessed", count: tally.unassessed },
  ]);
</script>

<section
  aria-labelledby="design-goals-heading"
  class="mb-10 rounded-xl border border-theme-border bg-theme-surface p-5 sm:p-6 shadow-sm print:mb-6 print:break-inside-avoid print:border-neutral-400 print:bg-white print:p-4 print:shadow-none"
  style:background-image="var(--bg-texture-overlay)"
>
  <p
    class="font-mono text-xs uppercase tracking-[0.16em] text-theme-text print:text-black"
  >
    Part 1 · Context Before Judgement
  </p>
  <h2
    id="design-goals-heading"
    class="mt-1 font-header text-2xl font-bold text-theme-text print:text-black"
  >
    Intended Design Goals
  </h2>
  <p class="mt-2 text-base leading-relaxed text-theme-text print:text-black">
    State what this magic system is trying to achieve before inspecting the ten
    dimensions. A soft folkloric tradition and a tactical dungeon magic engine
    should not be judged by the same rules.
  </p>

  <div class="mt-6 space-y-5">
    <WorksheetTextField
      id="worksheet-system-name"
      label="System name or working title"
      bind:value={goals.systemName}
      placeholder="e.g. Bell-Foundry Binding, Salt-Wick Oaths, Runic Telemetry"
      {onChange}
    />

    <fieldset>
      <legend
        class="font-header text-base font-bold text-theme-text print:text-black"
      >
        Design intent (hard, soft, or hybrid)
      </legend>
      <div
        class="mt-2 grid gap-3 sm:grid-cols-3 print:hidden"
        role="group"
        aria-label="Design intent"
      >
        {#each INTENT_MODE_OPTIONS as option (option.id)}
          {@const selected = goals.intentMode === option.id}
          <button
            type="button"
            aria-pressed={selected}
            onclick={() => toggleIntent(option.id)}
            class="flex flex-col items-start rounded-lg border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text {selected
              ? 'border-theme-primary bg-theme-primary text-theme-on-primary'
              : 'border-theme-text/75 bg-theme-bg text-theme-text hover:border-theme-primary'}"
          >
            <span class="font-header text-base font-bold">{option.label}</span>
            <span class="mt-1 text-xs leading-relaxed">{option.guidance}</span>
          </button>
        {/each}
      </div>
      <p class="mt-1.5 hidden text-sm text-black print:block">
        {#each INTENT_MODE_OPTIONS as option, index (option.id)}
          {index > 0 ? "   " : ""}[{goals.intentMode === option.id ? "x" : " "}] {option.label}
        {/each}
      </p>
    </fieldset>

    <WorksheetTextField
      id="worksheet-genre-tone"
      label="Genre and tone"
      bind:value={goals.genreAndTone}
      placeholder="e.g. wintry coastal mystery, gritty mercenary heist, mythic wonder"
      {onChange}
    />

    <div class="grid gap-5 sm:grid-cols-2">
      <WorksheetTextField
        id="worksheet-table-goal"
        label="What the magic is meant to do"
        hint="What problems, dilemmas, or play loops should it create?"
        multiline
        rows={3}
        bind:value={goals.tableOrStoryGoal}
        placeholder="e.g. Force desperate bargains under storm pressure without replacing investigation."
        {onChange}
      />

      <WorksheetTextField
        id="worksheet-intended-experience"
        label="Intended reader or table experience"
        hint="How should witnessing or using magic feel in play or on the page?"
        multiline
        rows={3}
        bind:value={goals.intendedExperience}
        placeholder="e.g. Public, uneasy, costly, and never safe to use lightly."
        {onChange}
      />
    </div>
  </div>
</section>

<section
  aria-labelledby="status-summary-heading"
  class="mb-10 rounded-xl border border-theme-border bg-theme-surface p-4 sm:p-5 print:hidden"
  data-testid="worksheet-status-summary"
>
  <div class="flex flex-wrap items-baseline justify-between gap-2">
    <h2
      id="status-summary-heading"
      class="font-header text-lg font-bold text-theme-text"
    >
      Assessment snapshot (no universal pass score)
    </h2>
    <span class="font-mono text-xs text-theme-text">
      10 dimensions · Judge against design goals
    </span>
  </div>
  <p class="mt-1 text-sm text-theme-text">
    This tally helps you spot where evidence is still missing or revision is
    needed. A high Fit count does not excuse a broken core premise, and marking
    <strong>N/A</strong> is a valid design decision.
  </p>
  <dl
    class="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-5"
    aria-label="Dimension status counts"
  >
    {#each tallyItems as item (item.label)}
      <div class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2">
        <dt class="font-mono text-xs text-theme-text">{item.label}</dt>
        <dd class="font-header text-lg font-bold text-theme-text">
          {item.count}
        </dd>
      </div>
    {/each}
  </dl>
</section>
