<script lang="ts">
  import type {
    AdventureExpandTarget,
    AdventureHorizonSketch,
  } from "generator-engine/adventure";

  export interface AdventureHorizonRowItem {
    id: string;
    title: string;
    act: 2 | 3 | 4;
    kindLabel: string;
    target: AdventureExpandTarget;
    horizon?: AdventureHorizonSketch;
  }

  let {
    item,
    busyId,
    canUseAI = false,
    buttonClass,
    onExpand,
  }: {
    item: AdventureHorizonRowItem;
    busyId: string | null;
    canUseAI?: boolean;
    buttonClass: string;
    onExpand: (target: AdventureExpandTarget, useAI?: boolean) => void;
  } = $props();

  const isExpanding = $derived(busyId === item.id);
</script>

<li
  class="flex flex-col gap-1.5 rounded-lg border border-dashed border-theme-text/75 bg-theme-surface px-3 py-2 text-xs sm:flex-row sm:items-start sm:justify-between"
>
  <div class="min-w-0 flex-1 space-y-0.5">
    <div class="flex flex-wrap items-center gap-1.5">
      <span class="font-semibold text-theme-text">{item.title}</span>
      <span
        class="rounded border border-dashed border-theme-text/75 bg-theme-bg px-1.5 py-0.5 text-micro font-bold uppercase tracking-wider text-theme-text"
      >
        Act {item.act} · Horizon
      </span>
      <span class="text-micro uppercase tracking-wider text-theme-text">
        {item.kindLabel}
      </span>
    </div>
    {#if item.horizon?.hook}
      <p class="text-helper text-theme-text leading-relaxed">
        {item.horizon.hook}
      </p>
    {/if}
    {#if item.horizon?.stakes || item.horizon?.gate}
      <p class="text-helper text-theme-text leading-relaxed">
        {#if item.horizon.stakes}<span>Stakes: {item.horizon.stakes}</span>{/if}
        {#if item.horizon.stakes && item.horizon.gate}<span> · </span>{/if}
        {#if item.horizon.gate}<span>Gate: {item.horizon.gate}</span>{/if}
      </p>
    {/if}
  </div>
  <div class="flex flex-wrap items-center gap-1.5 shrink-0 self-start">
    <button
      type="button"
      class={buttonClass}
      disabled={busyId !== null}
      aria-label={`Expand ${item.title}`}
      data-horizon-item-id={item.id}
      data-horizon-mode="primary"
      onclick={() => onExpand(item.target, canUseAI)}
    >
      <span
        class={isExpanding
          ? "icon-[lucide--refresh-cw] h-3.5 w-3.5 animate-spin"
          : "icon-[lucide--sparkles] h-3.5 w-3.5"}
        aria-hidden="true"
      ></span>
      {canUseAI ? "Expand with AI" : "Expand"}
    </button>
    {#if canUseAI}
      <button
        type="button"
        class={buttonClass}
        disabled={busyId !== null}
        aria-label={`Expand ${item.title} locally`}
        data-horizon-item-id={item.id}
        data-horizon-mode="local"
        onclick={() => onExpand(item.target, false)}
      >
        <span class="icon-[lucide--shield-check] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Expand Locally
      </button>
    {/if}
  </div>
</li>
