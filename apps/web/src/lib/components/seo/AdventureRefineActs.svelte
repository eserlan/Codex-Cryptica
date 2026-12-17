<script lang="ts">
  import type { AdventureExpandTarget } from "generator-engine/adventure";
  import AdventureHorizonRow, {
    type AdventureHorizonRowItem,
  } from "./AdventureHorizonRow.svelte";

  let {
    acts,
    busyId,
    canUseAI = false,
    buttonClass,
    onExpandItem,
  }: {
    acts: ReadonlyArray<readonly [2 | 3 | 4, AdventureHorizonRowItem[]]>;
    busyId: string | null;
    canUseAI?: boolean;
    buttonClass: string;
    onExpandItem: (target: AdventureExpandTarget, useAI?: boolean) => void;
  } = $props();
</script>

<div class="mt-3 space-y-3">
  {#each acts as [actNumber, items] (actNumber)}
    <div class="space-y-1.5 border-t border-theme-border/40 pt-2.5">
      <div class="flex items-center justify-between gap-2">
        <h3
          class="text-micro font-bold uppercase tracking-wider text-theme-text"
        >
          Act {actNumber} Horizon ({items.length})
        </h3>
      </div>
      <ul class="flex flex-col gap-1.5">
        {#each items as item (item.id)}
          <AdventureHorizonRow
            {item}
            {busyId}
            {canUseAI}
            {buttonClass}
            onExpand={onExpandItem}
          />
        {/each}
      </ul>
    </div>
  {/each}
</div>
