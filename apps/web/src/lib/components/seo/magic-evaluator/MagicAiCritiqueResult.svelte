<script lang="ts">
  import {
    getMagicDimension,
    type MagicDimensionId,
    type MagicSystemAiCritique,
  } from "generator-engine/magic-evaluator";

  let {
    critique,
    onAdoptQuestion,
  }: {
    critique: MagicSystemAiCritique;
    onAdoptQuestion: (dimensionId: MagicDimensionId, question: string) => void;
  } = $props();
</script>

<div
  class="space-y-4 rounded-xl border border-theme-primary/50 bg-theme-bg p-4 text-sm text-theme-text"
  data-testid="magic-ai-critique-result"
>
  <div>
    <h3 class="font-header text-sm font-bold text-theme-text">Intent check</h3>
    <p class="mt-1 text-xs leading-relaxed text-theme-text">
      {critique.intentCheck}
    </p>
  </div>

  {#if critique.blindSpots.length > 0}
    <div class="space-y-2">
      <h3 class="font-header text-sm font-bold text-theme-text">
        Suggested blind spots
      </h3>
      <ul class="space-y-2">
        {#each critique.blindSpots as spot, index (`${spot.dimensionId}-${index}`)}
          {@const dimTitle = getMagicDimension(spot.dimensionId).title}
          <li
            class="rounded-lg border border-theme-border bg-theme-surface p-3 space-y-1.5"
          >
            <p class="text-xs font-bold text-theme-text">{dimTitle}</p>
            <p class="text-xs leading-relaxed text-theme-text">
              {spot.observation}
            </p>
            <p class="text-xs leading-relaxed text-theme-text">
              <strong>Suggested question:</strong>
              {spot.suggestedQuestion}
            </p>
            <button
              type="button"
              onclick={() =>
                onAdoptQuestion(spot.dimensionId, spot.suggestedQuestion)}
              class="rounded border border-theme-border-interactive bg-theme-bg px-2.5 py-1 text-xs font-semibold text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
            >
              Add question to {dimTitle}
            </button>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if critique.exploitRisks.length > 0}
    <div class="space-y-1">
      <h3 class="font-header text-sm font-bold text-theme-text">
        Exploit scenarios to test
      </h3>
      <ul class="list-disc pl-4 space-y-1 text-xs text-theme-text">
        {#each critique.exploitRisks as risk (risk)}
          <li>{risk}</li>
        {/each}
      </ul>
    </div>
  {/if}

  <div class="space-y-1">
    <h3 class="font-header text-sm font-bold text-theme-text">
      Questions for your next draft
    </h3>
    <ul class="list-disc pl-4 space-y-1 text-xs text-theme-text">
      {#each critique.questionsForAuthor as question (question)}
        <li>{question}</li>
      {/each}
    </ul>
  </div>
</div>
