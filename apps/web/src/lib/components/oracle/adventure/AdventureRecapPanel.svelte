<script lang="ts">
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import AdventureStateSummary from "./AdventureStateSummary.svelte";

  let { manager }: { manager: AdventureManager } = $props();
</script>

{#if manager.session && manager.recap}
  <AdventureStateSummary {manager} variant="panel" />
{:else}
  <p class="text-sm text-theme-text" data-testid="adventure-recap-empty">
    No recap entries yet. Take a turn to build your adventure journal.
  </p>
{/if}
