<script lang="ts">
  import type { AdventureNode } from "generator-engine";

  let {
    node,
    partyChoices = $bindable(""),
    isGuest = false,
    isExpanding = false,
    expansionError = null,
    onExpand,
  }: {
    node: AdventureNode;
    partyChoices?: string;
    isGuest?: boolean;
    isExpanding?: boolean;
    expansionError?: string | null;
    onExpand?: () => void;
  } = $props();

  const horizon = $derived(node.data.horizon);
</script>

{#if node.data.detailState === "horizon" && horizon}
  <div
    class="space-y-2 rounded-lg border border-dashed border-theme-border-interactive bg-theme-surface/40 p-3"
    data-testid="drawer-horizon-section"
  >
    <div class="flex items-center justify-between gap-2">
      <span
        class="font-bold uppercase tracking-wider text-micro text-theme-text"
      >
        Horizon Sketch · Act {node.data.act ?? 2}
      </span>
    </div>
    <p class="text-micro text-theme-text">
      <strong>Hook:</strong>
      {horizon.hook}
    </p>
    <p class="text-micro text-theme-text">
      <strong>Stakes:</strong>
      {horizon.stakes}
    </p>
    {#if horizon.gate}
      <p class="text-micro text-theme-text">
        <strong>Gate:</strong>
        {horizon.gate}
      </p>
    {/if}
    {#if horizon.factionOwner}
      <p class="text-micro text-theme-text">
        <strong>Faction:</strong>
        {horizon.factionOwner}
      </p>
    {/if}

    {#if !isGuest && onExpand}
      {@render expansionForm(onExpand)}
    {/if}
  </div>
{/if}

{#snippet expansionForm(expand: () => void)}
  <div class="pt-1 space-y-2 border-t border-theme-border/40">
    <div>
      <label
        for="adv-horizon-party-choices"
        class="block font-semibold text-theme-text mb-1"
      >
        What happened so far / Party choices
      </label>
      <textarea
        id="adv-horizon-party-choices"
        rows="2"
        bind:value={partyChoices}
        maxlength="1200"
        disabled={isExpanding}
        placeholder="Optional table context (missed clues, new allies, burned sites)..."
        class="w-full px-2.5 py-1.5 rounded-md border border-theme-text/75 bg-theme-bg text-theme-text focus:outline-none focus:ring-1 focus:ring-theme-primary"
      ></textarea>
    </div>
    {#if expansionError}
      <p
        role="alert"
        class="rounded border border-theme-danger bg-theme-surface px-2.5 py-1.5 text-micro text-theme-text"
      >
        {expansionError}
      </p>
    {/if}
    <button
      type="button"
      onclick={expand}
      disabled={isExpanding}
      class="w-full justify-center px-3 py-1.5 rounded-md bg-theme-primary text-theme-on-primary font-semibold text-xs hover:brightness-110 transition-all flex items-center gap-1.5 disabled:cursor-not-allowed"
    >
      <span
        class={isExpanding
          ? "icon-[lucide--refresh-cw] h-3.5 w-3.5 animate-spin"
          : "icon-[lucide--sparkles] h-3.5 w-3.5"}
        aria-hidden="true"
      ></span>
      {isExpanding ? "Expanding Horizon..." : "Expand on Canvas"}
    </button>
  </div>
{/snippet}
