<script lang="ts">
  import type { AdventureScenarioNode } from "generator-engine/adventure";
  import AdventureHorizonRow from "./AdventureHorizonRow.svelte";

  let {
    acts,
    busyId,
    canUseAI = false,
    buttonClass,
    onExpandNode,
  }: {
    acts: ReadonlyArray<readonly [2 | 3 | 4, AdventureScenarioNode[]]>;
    busyId: string | null;
    canUseAI?: boolean;
    buttonClass: string;
    onExpandNode: (nodeId: string, useAI?: boolean) => void;
  } = $props();
</script>

<div class="mt-3 space-y-3">
  {#each acts as [actNumber, nodes] (actNumber)}
    <div class="space-y-1.5 border-t border-theme-border/40 pt-2.5">
      <div class="flex items-center justify-between gap-2">
        <h3
          class="text-micro font-bold uppercase tracking-wider text-theme-text"
        >
          Act {actNumber} Horizon ({nodes.length})
        </h3>
      </div>
      <ul class="flex flex-col gap-1.5">
        {#each nodes as node (node.id)}
          <AdventureHorizonRow
            {node}
            {busyId}
            {canUseAI}
            {buttonClass}
            onExpand={onExpandNode}
          />
        {/each}
      </ul>
    </div>
  {/each}
</div>
