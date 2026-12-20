<script lang="ts">
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import DiceBreakdownDisclosure from "#lib/components/dice/DiceBreakdownDisclosure.svelte";
  import { splitNarrativeSegments } from "./narrative-segments.js";

  let {
    turn,
    roll,
    testId,
    streaming = false,
  }: {
    /** A committed turn, or the in-progress one (same layout, so no jump). */
    turn: Pick<
      NonNullable<AdventureManager["transcript"]>["turns"][number],
      "playerAction" | "narration"
    >;
    testId?: string;
    roll?: AdventureManager["rollHistory"][number]["resolvedRoll"];
    /** Avoids last-resort length splitting during live streaming to prevent flicker. */
    streaming?: boolean;
  } = $props();

  let segments = $derived(
    splitNarrativeSegments(turn.narration, { streaming }),
  );
</script>

<article
  class="space-y-4 border-b border-theme-border/40 pb-5 last:border-0"
  data-testid={testId}
>
  {#if turn.playerAction.trim()}
    <div
      class="ml-auto max-w-[90%] rounded-2xl rounded-br-sm border border-theme-primary/20 bg-theme-primary/10 px-3.5 py-2.5"
      data-testid="turn-player-action"
    >
      <p
        class="mb-1 text-xs font-semibold uppercase tracking-wide text-theme-text"
      >
        You
      </p>
      <p class="whitespace-pre-wrap text-sm leading-relaxed text-theme-text">
        {turn.playerAction}
      </p>
    </div>
  {/if}
  <div
    class="max-w-prose space-y-[0.9em] text-left"
    data-testid="turn-narration"
  >
    <p class="text-xs font-medium uppercase tracking-wider text-theme-text/85">
      Oracle
    </p>
    {#each segments as segment, index (index)}
      {#if segment.kind === "dialogue"}
        <blockquote
          class="border-l-2 border-theme-primary/40 pl-3.5 text-[1.0625rem] leading-[1.6] text-theme-text"
          data-segment="dialogue"
        >
          {#if segment.speaker}
            <p
              class="mb-0.5 text-xs font-semibold uppercase tracking-wide text-theme-text"
            >
              {segment.speaker}
            </p>
          {/if}
          <p class="whitespace-pre-wrap italic">{segment.text}</p>
        </blockquote>
      {:else}
        <p
          class="whitespace-pre-wrap text-[1.0625rem] leading-[1.6] text-theme-text"
          data-segment="prose"
        >
          {segment.text}
        </p>
      {/if}
    {/each}
  </div>
  {#if roll}
    <div
      class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-theme-border/40 pt-2.5 text-xs text-theme-text"
      data-testid="turn-mechanics"
    >
      <p
        class="inline-flex items-center gap-1.5 rounded-full border border-theme-border/60 bg-theme-surface/60 px-2.5 py-1 text-xs text-theme-text"
      >
        <span aria-hidden="true" class="icon-[lucide--dices] h-3.5 w-3.5"
        ></span>
        {#if roll.expression}{roll.expression} —{/if}
        <span class="font-semibold text-theme-text">{roll.outcome.value}</span>
      </p>
      <DiceBreakdownDisclosure
        parts={roll.outcome.parts}
        total={typeof roll.outcome.value === "number" ? roll.outcome.value : 0}
        formula={roll.expression}
      />
    </div>
  {/if}
</article>
