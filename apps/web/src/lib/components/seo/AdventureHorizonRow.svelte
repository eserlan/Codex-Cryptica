<script lang="ts">
  import type { AdventureScenarioNode } from "generator-engine/adventure";

  let {
    node,
    busyId,
    buttonClass,
    onExpand,
  }: {
    node: AdventureScenarioNode;
    busyId: string | null;
    buttonClass: string;
    onExpand: (nodeId: string) => void;
  } = $props();

  const isExpanding = $derived(busyId === node.id);
</script>

<li
  class="flex flex-col gap-1.5 rounded-lg border border-dashed border-theme-border-interactive bg-theme-surface px-3 py-2 text-xs sm:flex-row sm:items-start sm:justify-between"
>
  <div class="min-w-0 flex-1 space-y-0.5">
    <div class="flex flex-wrap items-center gap-1.5">
      <span class="font-semibold text-theme-text">{node.title}</span>
      <span
        class="rounded border border-dashed border-theme-border-interactive bg-theme-bg px-1.5 py-0.5 text-micro font-bold uppercase tracking-wider text-theme-text"
      >
        Act {node.act} · Horizon
      </span>
      <span class="text-micro uppercase tracking-wider text-theme-text">
        {node.kind}
      </span>
    </div>
    {#if node.horizon?.hook}
      <p class="text-helper text-theme-text leading-relaxed">
        {node.horizon.hook}
      </p>
    {/if}
    {#if node.horizon?.stakes || node.horizon?.gate}
      <p class="text-helper text-theme-text leading-relaxed">
        {#if node.horizon.stakes}<span>Stakes: {node.horizon.stakes}</span>{/if}
        {#if node.horizon.stakes && node.horizon.gate}<span> · </span>{/if}
        {#if node.horizon.gate}<span>Gate: {node.horizon.gate}</span>{/if}
      </p>
    {/if}
  </div>
  <button
    type="button"
    class={`${buttonClass} shrink-0 self-start`}
    disabled={busyId !== null}
    aria-label={`Expand ${node.title}`}
    onclick={() => onExpand(node.id)}
  >
    <span
      class={isExpanding
        ? "icon-[lucide--refresh-cw] h-3.5 w-3.5 animate-spin"
        : "icon-[lucide--sparkles] h-3.5 w-3.5"}
      aria-hidden="true"
    ></span>
    Expand
  </button>
</li>
