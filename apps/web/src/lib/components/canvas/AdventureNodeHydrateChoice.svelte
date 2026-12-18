<script lang="ts">
  import { onlineStatus } from "#lib/stores/online.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";

  let {
    disabled,
    isHydrating,
    isStaleLink,
    onAction,
  }: {
    disabled: boolean;
    isHydrating: boolean;
    isStaleLink: boolean;
    onAction: (useAI: boolean) => void;
  } = $props();

  // AI hydration sends GM canon to the model, so it is an explicit choice
  // next to an always-available on-device option.
  const canUseAI = $derived(
    onlineStatus.current &&
      (typeof navigator === "undefined" || navigator.onLine) &&
      !discoveryPolicyStore.aiDisabled,
  );
</script>

<p
  class="rounded-md border border-theme-text/75 bg-theme-bg px-2.5 py-1.5 text-xs text-theme-text leading-relaxed"
  data-testid="hydration-ai-disclosure"
>
  <strong>What leaves your device:</strong> Hydrate with AI sends this node's
  title, type, role, description and public relationships, the adventure genre,
  the scenario title, and the names, types, roles and relationships of its
  player-visible connected nodes to the configured AI model. Secrets, leverage
  and the scenario's locked truth stay on your device. Choose
  <strong>Hydrate Locally</strong> to build the entry on-device without contacting
  the AI model or the online artwork catalogue.
</p>
{#if !canUseAI}
  <p class="text-xs text-theme-text" data-testid="hydration-ai-unavailable">
    AI is unavailable while offline or when AI is turned off; use
    <strong>Hydrate Locally</strong>.
  </p>
{/if}
<div class="flex flex-col gap-1.5 sm:flex-row">
  <button
    type="button"
    disabled={disabled || !canUseAI}
    onclick={() => {
      if (canUseAI) onAction(true);
    }}
    class="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-theme-primary px-3 py-1.5 text-xs font-semibold text-theme-on-primary transition-shadow hover:ring-2 hover:ring-theme-primary/40 disabled:cursor-not-allowed"
    data-testid="drawer-hydrate-btn"
  >
    <span
      class={isHydrating
        ? "icon-[lucide--loader-2] h-3.5 w-3.5 animate-spin"
        : "icon-[lucide--sparkles] h-3.5 w-3.5"}
      aria-hidden="true"
    ></span>
    {#if isHydrating}
      Hydrating to Vault...
    {:else if isStaleLink}
      Re-Hydrate with AI
    {:else}
      Hydrate with AI
    {/if}
  </button>
  <button
    type="button"
    {disabled}
    onclick={() => onAction(false)}
    class="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md border border-theme-text/75 bg-theme-surface px-3 py-1.5 text-xs font-semibold text-theme-text transition-colors hover:bg-theme-surface-hover disabled:cursor-not-allowed"
    data-testid="drawer-hydrate-local-btn"
  >
    <span class="icon-[lucide--book-open] h-3.5 w-3.5" aria-hidden="true"
    ></span>
    Hydrate Locally
  </button>
</div>
