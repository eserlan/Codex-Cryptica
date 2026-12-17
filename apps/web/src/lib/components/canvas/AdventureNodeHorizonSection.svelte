<script lang="ts">
  import type { AdventureNode } from "generator-engine";
  import { onlineStatus } from "#lib/stores/online.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";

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
    onExpand?: (useAI?: boolean) => void;
  } = $props();

  const horizon = $derived(node.data.horizon);
  const canUseAI = $derived(
    onlineStatus.current &&
      (typeof navigator === "undefined" || navigator.onLine) &&
      !discoveryPolicyStore.aiDisabled,
  );
</script>

{#if !isGuest && node.data.detailState === "horizon" && horizon}
  <div
    class="space-y-2 rounded-lg border border-dashed border-theme-text/75 bg-theme-surface/40 p-3"
    data-testid="drawer-horizon-section"
  >
    <div class="flex items-center justify-between gap-2">
      <span
        class="font-bold uppercase tracking-wider text-micro text-theme-text"
      >
        Horizon Sketch · Act {node.data.act ?? 2}
      </span>
    </div>
    <p class="text-helper text-theme-text leading-relaxed">
      <strong>Hook:</strong>
      {horizon.hook}
    </p>
    <p class="text-helper text-theme-text leading-relaxed">
      <strong>Stakes:</strong>
      {horizon.stakes}
    </p>
    {#if horizon.gate}
      <p class="text-helper text-theme-text leading-relaxed">
        <strong>Gate:</strong>
        {horizon.gate}
      </p>
    {/if}
    {#if horizon.factionOwner}
      <p class="text-helper text-theme-text leading-relaxed">
        <strong>Faction:</strong>
        {horizon.factionOwner}
      </p>
    {/if}

    {#if !isGuest && onExpand}
      {@render expansionForm(onExpand)}
    {/if}
  </div>
{/if}

{#snippet expansionForm(expand: (useAI?: boolean) => void)}
  <div class="pt-2 space-y-2.5 border-t border-theme-border/40">
    <div>
      <label
        for="adv-horizon-party-choices"
        class="block font-semibold text-helper text-theme-text mb-1"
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
        class="w-full px-2.5 py-1.5 rounded-md border border-theme-text/75 bg-theme-bg text-helper text-theme-text focus:outline-none focus:ring-1 focus:ring-theme-primary"
      ></textarea>
    </div>
    <p
      class="rounded border border-theme-border/60 bg-theme-bg/70 px-2.5 py-2 text-helper text-theme-text leading-relaxed"
      data-testid="horizon-ai-disclosure"
    >
      <strong>What leaves your device:</strong> AI expansion sends this
      scenario's canon (including locked truth and GM secrets) and your party
      choices above to the configured AI model. Choose
      <strong>Expand Locally</strong> to keep everything on-device.
    </p>
    {#if !canUseAI}
      <p class="text-helper text-theme-text leading-relaxed">
        AI expansion is unavailable while offline or when AI is disabled; use
        <strong>Expand Locally</strong> below.
      </p>
    {/if}
    {#if expansionError}
      <p
        role="alert"
        class="rounded border border-theme-danger bg-theme-surface px-2.5 py-1.5 text-helper text-theme-text"
      >
        {expansionError}
      </p>
    {/if}
    <div class="flex flex-col gap-2 sm:flex-row">
      <button
        type="button"
        onclick={() => expand(true)}
        disabled={isExpanding || !canUseAI}
        class="flex-1 justify-center px-3 py-1.5 rounded-md bg-theme-primary text-theme-on-primary font-semibold text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text transition-all flex items-center gap-1.5 disabled:cursor-not-allowed"
      >
        <span
          class={isExpanding
            ? "icon-[lucide--refresh-cw] h-3.5 w-3.5 animate-spin"
            : "icon-[lucide--sparkles] h-3.5 w-3.5"}
          aria-hidden="true"
        ></span>
        {isExpanding ? "Expanding Horizon..." : "Expand on Canvas with AI"}
      </button>
      <button
        type="button"
        onclick={() => expand(false)}
        disabled={isExpanding}
        class="flex-1 justify-center px-3 py-1.5 rounded-md border border-theme-text/75 bg-theme-surface text-theme-text font-semibold text-xs hover:bg-theme-primary hover:text-theme-on-primary transition-all flex items-center gap-1.5 disabled:cursor-not-allowed"
      >
        <span class="icon-[lucide--book-open] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Expand Locally
      </button>
    </div>
  </div>
{/snippet}
