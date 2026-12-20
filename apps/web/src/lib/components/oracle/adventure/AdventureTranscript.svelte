<script lang="ts">
  import type { PlayerTranscript } from "@codex/adventure-engine";
  import AdventureNarrativeTurn from "./AdventureNarrativeTurn.svelte";
  let { transcript }: { transcript: PlayerTranscript } = $props();
</script>

<section class="space-y-4" aria-labelledby="adventure-transcript-heading">
  <h2
    id="adventure-transcript-heading"
    class="text-lg font-semibold text-theme-primary"
  >
    {transcript.title}
  </h2>
  {#each transcript.turns as turn (turn.sequence)}
    <AdventureNarrativeTurn {turn} />
  {/each}
</section>
