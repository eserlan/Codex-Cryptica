<script lang="ts">
  import { cycleAdventurePlayState } from "generator-engine/adventure";
  import type { AdventureNodePlayState } from "generator-engine";
  import {
    describePlayStateCycle,
    getPlayStateUi,
  } from "./adventure-play-state-ui";

  let {
    playState,
    onChange = undefined,
  }: {
    playState: unknown;
    /** GM-only cycle handler; omit for a read-only badge. */
    onChange?: (next: AdventureNodePlayState) => void;
  } = $props();

  const ui = $derived(getPlayStateUi(playState));
</script>

{#if onChange}
  <button
    type="button"
    onclick={(e) => {
      e.stopPropagation();
      onChange(cycleAdventurePlayState(playState));
    }}
    class="nodrag inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-nano font-mono uppercase tracking-wider border font-bold transition-colors hover:ring-1 hover:ring-theme-primary/40 {ui.pillClass}"
    aria-label={describePlayStateCycle(playState)}
    title={describePlayStateCycle(playState)}
    data-testid="adventure-node-play-state-pill"
    data-play-state={ui.state}
  >
    <span class="{ui.icon} h-3 w-3" aria-hidden="true"></span>
    {ui.label}
  </button>
{:else if ui.state !== "undiscovered"}
  <span
    class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-nano font-mono uppercase tracking-wider border font-bold {ui.pillClass}"
    title={`Play state: ${ui.label}`}
    data-testid="adventure-node-play-state-badge"
    data-play-state={ui.state}
  >
    <span class="{ui.icon} h-3 w-3" aria-hidden="true"></span>
    {ui.label}
  </span>
{/if}
