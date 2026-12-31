<script lang="ts">
  import type { OneShotAdventure } from "generator-engine/one-shot-types";

  let {
    adventure,
    saving = false,
    onUpdateAdventure,
  }: {
    adventure: OneShotAdventure;
    saving?: boolean;
    onUpdateAdventure: (next: OneShotAdventure) => void;
  } = $props();

  const labelClass =
    "text-micro font-bold uppercase tracking-wider text-chrome-muted";
  const inputClass =
    "w-full rounded border border-chrome-border bg-chrome-bg/50 px-3 py-2 text-sm text-chrome-text outline-none transition focus:border-chrome-accent focus:ring-1 focus:ring-chrome-accent disabled:opacity-50";
  const textareaClass = `${inputClass} resize-y leading-relaxed`;

  function patchBriefing(patch: Partial<OneShotAdventure["briefing"]>): void {
    onUpdateAdventure({
      ...adventure,
      briefing: { ...adventure.briefing, ...patch },
    });
  }

  function patchSolution(
    patch: Partial<NonNullable<OneShotAdventure["solution"]>>,
  ): void {
    if (!adventure.solution) return;
    onUpdateAdventure({
      ...adventure,
      solution: { ...adventure.solution, ...patch },
    });
  }
</script>

<div class="flex flex-col gap-1">
  <label for="one-shot-title" class={labelClass}>Title</label>
  <input
    id="one-shot-title"
    type="text"
    value={adventure.title}
    disabled={saving}
    oninput={(e) =>
      onUpdateAdventure({ ...adventure, title: e.currentTarget.value })}
    class={inputClass}
  />
</div>

<div class="grid gap-3 md:grid-cols-2">
  <div class="flex flex-col gap-1">
    <label for="one-shot-premise" class={labelClass}>Premise</label>
    <textarea
      id="one-shot-premise"
      rows={3}
      value={adventure.briefing.premise}
      disabled={saving}
      oninput={(e) => patchBriefing({ premise: e.currentTarget.value })}
      class={textareaClass}></textarea>
  </div>
  <div class="flex flex-col gap-1">
    <label for="one-shot-hook" class={labelClass}>Hook</label>
    <textarea
      id="one-shot-hook"
      rows={3}
      value={adventure.briefing.hook}
      disabled={saving}
      oninput={(e) => patchBriefing({ hook: e.currentTarget.value })}
      class={textareaClass}></textarea>
  </div>
  <div class="flex flex-col gap-1">
    <label for="one-shot-objective" class={labelClass}>Player objective</label>
    <textarea
      id="one-shot-objective"
      rows={2}
      value={adventure.briefing.objective}
      disabled={saving}
      oninput={(e) => patchBriefing({ objective: e.currentTarget.value })}
      class={textareaClass}></textarea>
  </div>
  <div class="flex flex-col gap-1">
    <label for="one-shot-stakes" class={labelClass}>Stakes</label>
    <textarea
      id="one-shot-stakes"
      rows={2}
      value={adventure.briefing.stakes}
      disabled={saving}
      oninput={(e) => patchBriefing({ stakes: e.currentTarget.value })}
      class={textareaClass}></textarea>
  </div>
</div>

<section
  class="flex flex-col gap-3 rounded-lg border border-chrome-accent/50 bg-chrome-bg/40 p-3"
  data-testid="one-shot-gm-truth"
  aria-labelledby="one-shot-gm-truth-heading"
>
  <div class="flex items-center justify-between gap-2">
    <h3 id="one-shot-gm-truth-heading" class={labelClass}>
      GM-only central truth
    </h3>
    <span
      class="rounded border border-chrome-accent/40 px-1.5 py-0.5 text-nano font-bold uppercase tracking-wider text-chrome-accent"
    >
      GM-only
    </span>
  </div>
  <div class="flex flex-col gap-1">
    <label for="one-shot-secret" class={labelClass}>Central truth</label>
    <textarea
      id="one-shot-secret"
      rows={2}
      value={adventure.briefing.secret}
      disabled={saving}
      oninput={(e) => patchBriefing({ secret: e.currentTarget.value })}
      class={textareaClass}></textarea>
  </div>
  {#if adventure.solution}
    <div class="flex flex-col gap-1">
      <label for="one-shot-solution-summary" class={labelClass}>
        Finale resolution
      </label>
      <textarea
        id="one-shot-solution-summary"
        rows={2}
        value={adventure.solution.summary}
        disabled={saving}
        oninput={(e) => patchSolution({ summary: e.currentTarget.value })}
        class={textareaClass}></textarea>
    </div>
    <div class="flex flex-col gap-1">
      <label for="one-shot-alternatives" class={labelClass}>
        Alternative approaches (one per line)
      </label>
      <textarea
        id="one-shot-alternatives"
        rows={2}
        value={adventure.solution.alternatives.join("\n")}
        disabled={saving}
        oninput={(e) =>
          patchSolution({
            alternatives: e.currentTarget.value
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean),
          })}
        class={textareaClass}></textarea>
    </div>
  {/if}
</section>
