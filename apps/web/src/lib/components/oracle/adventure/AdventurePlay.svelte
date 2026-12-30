<script lang="ts">
  import type { Snippet } from "svelte";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import AdventureComposer from "./AdventureComposer.svelte";
  import AdventureLiveTranscript from "./AdventureLiveTranscript.svelte";
  let {
    manager,
    showComposer = true,
    getScrollContainer,
    latestTurnActions,
  }: {
    manager: AdventureManager;
    showComposer?: boolean;
    getScrollContainer?: () => HTMLElement | undefined;
    latestTurnActions?: Snippet<
      [turn: NonNullable<AdventureManager["transcript"]>["turns"][number]]
    >;
  } = $props();
</script>

<section class="space-y-4" aria-label="Adventure play">
  <AdventureLiveTranscript {manager} {getScrollContainer} {latestTurnActions} />
  {#if showComposer}
    <AdventureComposer {manager} />
  {/if}
</section>
