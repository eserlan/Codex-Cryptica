<script lang="ts">
  import type { RevisionPriorities } from "#lib/content/resources/magic-system-evaluation-worksheet.js";
  import WorksheetTextField from "./WorksheetTextField.svelte";

  let {
    priorities = $bindable<RevisionPriorities>(),
    onChange,
  }: {
    priorities: RevisionPriorities;
    onChange?: () => void;
  } = $props();
</script>

<section
  aria-labelledby="revision-priorities-heading"
  class="mb-12 rounded-xl border border-theme-border bg-theme-surface p-5 sm:p-6 shadow-sm print:mb-0 print:break-inside-avoid print:border-neutral-400 print:bg-white print:p-4 print:shadow-none"
  style:background-image="var(--bg-texture-overlay)"
>
  <p
    class="font-mono text-xs uppercase tracking-[0.16em] text-theme-text print:text-black"
  >
    Part 3 · Actionable Next Pass
  </p>
  <h2
    id="revision-priorities-heading"
    class="mt-1 font-header text-2xl font-bold text-theme-text print:text-black"
  >
    Revision Priorities
  </h2>
  <p class="mt-2 text-base leading-relaxed text-theme-text print:text-black">
    Do not try to revise all ten dimensions at once. Pick the few changes that
    unlock the next chapter or session, and protect intentional mystery or
    deliberate N/A choices from over-explanation.
  </p>

  <div class="mt-5 space-y-5">
    <WorksheetTextField
      id="priorities-fixes"
      label="Highest-leverage fixes (next 1 to 3 edits)"
      multiline
      rows={3}
      bind:value={priorities.highestLeverageFixes}
      placeholder="1) Resolve the worst contradiction...&#10;2) Close the easiest exploit...&#10;3) Add one visible institutional consequence..."
      {onChange}
    />

    <WorksheetTextField
      id="priorities-quirks"
      label="Accepted quirks and deliberate N/A choices"
      multiline
      bind:value={priorities.acceptedQuirks}
      placeholder="Note what stays unwritten, unquantified, or N/A on purpose..."
      {onChange}
    />

    <WorksheetTextField
      id="priorities-test"
      label="Next scene, chapter, or session test"
      multiline
      bind:value={priorities.nextPlaytestCheck}
      placeholder="Describe one real scene or encounter to test whether the fixes hold up..."
      {onChange}
    />
  </div>
</section>
