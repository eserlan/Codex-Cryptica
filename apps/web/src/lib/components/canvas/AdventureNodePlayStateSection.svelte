<script lang="ts">
  import {
    MAX_OUTCOME_NOTE_CHARS,
    type AdventureNodePlayState,
  } from "generator-engine/adventure";
  import { PLAY_STATE_OPTIONS } from "./adventure-play-state-ui";

  let {
    playState = $bindable("undiscovered"),
    outcomeNote = $bindable(""),
  }: {
    playState?: AdventureNodePlayState;
    outcomeNote?: string;
  } = $props();
</script>

<section
  class="space-y-2 border-t border-theme-border/50 pt-3"
  aria-labelledby="adv-node-play-state-heading"
  data-testid="adventure-node-play-state-section"
>
  <h4
    id="adv-node-play-state-heading"
    class="font-semibold text-theme-text text-xs"
  >
    Play state
  </h4>
  <div
    class="grid grid-cols-2 sm:grid-cols-4 gap-1.5"
    role="group"
    aria-label="Play state"
  >
    {#each PLAY_STATE_OPTIONS as option (option.state)}
      {@const selected = playState === option.state}
      <button
        type="button"
        aria-pressed={selected}
        onclick={() => (playState = option.state)}
        class="inline-flex min-h-8 items-center justify-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold transition-colors {selected
          ? option.pillClass
          : 'border-theme-border-interactive bg-theme-bg/60 text-theme-text hover:bg-theme-surface'}"
        data-testid={`adventure-node-play-state-${option.state}`}
      >
        <span class="{option.icon} h-3.5 w-3.5" aria-hidden="true"></span>
        {option.label}
      </button>
    {/each}
  </div>
  <div>
    <label
      for="adv-node-outcome-note"
      class="block font-semibold text-theme-text mb-1 text-xs"
      >Outcome note</label
    >
    <input
      id="adv-node-outcome-note"
      type="text"
      bind:value={outcomeNote}
      maxlength={MAX_OUTCOME_NOTE_CHARS}
      placeholder="One line on what happened here at the table..."
      class="w-full px-2.5 py-1.5 rounded-md border border-theme-text/75 bg-theme-bg/60 text-theme-text text-xs focus:outline-none focus:ring-1 focus:ring-theme-primary"
    />
  </div>
</section>
