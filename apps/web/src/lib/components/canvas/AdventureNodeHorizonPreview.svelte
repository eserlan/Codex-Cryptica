<script lang="ts">
  import type { AdventureHorizonSketch } from "generator-engine/adventure/adventure-scenario-types";

  let { horizon }: { horizon: AdventureHorizonSketch } = $props();
</script>

<div
  class="space-y-1 my-2 text-helper border-t border-dashed border-theme-border-interactive pt-1.5"
>
  <div class="text-theme-text line-clamp-2">
    <strong class="font-semibold">Hook:</strong>
    {horizon.hook}
  </div>
  <div class="text-theme-text line-clamp-2">
    <strong class="text-theme-text font-semibold">Stakes:</strong>
    {horizon.stakes}
  </div>
  {#if horizon.gate}
    <div class="text-theme-text line-clamp-1">
      <strong class="text-theme-text font-semibold">Gate:</strong>
      {horizon.gate}
    </div>
  {/if}
</div>
