<script lang="ts">
  import type { AdventureNode } from "generator-engine";
  import {
    isAdventureNodeHydratable,
    type AdventureHydrationKind,
  } from "generator-engine/adventure";

  const HYDRATION_KIND_OPTIONS: Readonly<
    Record<string, readonly { value: AdventureHydrationKind; label: string }[]>
  > = {
    npc: [
      { value: "character", label: "Character" },
      { value: "faction", label: "Faction" },
    ],
    threat: [
      { value: "villain", label: "Villain / BBEG" },
      { value: "creature", label: "Creature" },
    ],
    clue: [
      { value: "item", label: "Item / Relic" },
      { value: "note", label: "Note / Handout" },
    ],
  };

  const VISIBILITY_OPTIONS: readonly {
    value: "hidden" | "visible";
    label: string;
  }[] = [
    { value: "hidden", label: "GM-Only (Hidden)" },
    { value: "visible", label: "Player-Visible" },
  ];

  let {
    node,
    hydrationKindOverride = $bindable<AdventureHydrationKind>("character"),
    hydratedVisibility = $bindable<"visible" | "hidden">("visible"),
    isHydrating = false,
    hydrationError = null,
    hydrationNotice = null,
    linkedEntityExists = undefined,
    hasHydrateHandler = false,
    hasOpenHandler = false,
    onAction,
  }: {
    node: AdventureNode;
    hydrationKindOverride: AdventureHydrationKind;
    hydratedVisibility: "visible" | "hidden";
    isHydrating?: boolean;
    hydrationError?: string | null;
    hydrationNotice?: string | null;
    linkedEntityExists?: boolean;
    hasHydrateHandler?: boolean;
    hasOpenHandler?: boolean;
    onAction: () => void;
  } = $props();

  const kindOptions = $derived(HYDRATION_KIND_OPTIONS[node.data.type]);
  const showVisibility = $derived(
    node.data.type === "clue" || node.data.type === "threat",
  );
  const hydratable = $derived(isAdventureNodeHydratable(node));
  const rawEntityId = $derived(node.data.entityId?.trim() ?? null);
  const isLinked = $derived(
    Boolean(rawEntityId) && linkedEntityExists !== false,
  );
  const isStaleLink = $derived(
    Boolean(rawEntityId) && linkedEntityExists === false,
  );
  const isActionDisabled = $derived(
    isLinked
      ? !hasOpenHandler
      : !hydratable.ok || isHydrating || !hasHydrateHandler,
  );
</script>

<section
  class="rounded-lg border border-theme-text/75 bg-theme-surface p-3 space-y-2.5"
  data-testid="drawer-hydration-section"
>
  <div class="flex items-center justify-between gap-2">
    <h4 class="font-semibold text-xs text-theme-text flex items-center gap-1.5">
      <span class="icon-[lucide--layers] h-3.5 w-3.5" aria-hidden="true"></span>
      Vault Hydration
    </h4>
    {#if isLinked}
      <span
        class="inline-flex items-center gap-1 rounded-full border border-theme-text/75 bg-theme-bg px-2 py-0.5 text-nano font-semibold text-theme-text"
        data-testid="drawer-hydrated-badge"
      >
        <span class="icon-[lucide--check] h-2.5 w-2.5" aria-hidden="true"
        ></span>
        Linked
      </span>
    {/if}
  </div>

  {#if kindOptions}
    {@render optionToggleGroup(
      "Vault Entry Type",
      "hydration-kind-option",
      kindOptions,
      hydrationKindOverride,
      (v) => (hydrationKindOverride = v as AdventureHydrationKind),
    )}
  {/if}

  {#if showVisibility}
    {@render optionToggleGroup(
      "Default Visibility",
      "hydration-visibility-option",
      VISIBILITY_OPTIONS,
      hydratedVisibility,
      (v) => (hydratedVisibility = v as "visible" | "hidden"),
    )}
  {/if}

  {#if node.data.detailState === "horizon"}
    <p
      class="rounded-md border border-theme-text/75 bg-theme-bg px-2.5 py-1.5 text-xs text-theme-text"
      data-testid="hydration-horizon-hint"
    >
      Expand this Horizon sketch below before hydrating it to your Vault.
    </p>
  {:else if !hydratable.ok}
    <p
      class="rounded-md border border-theme-text/75 bg-theme-bg px-2.5 py-1.5 text-xs text-theme-text"
      data-testid="hydration-unsupported-hint"
    >
      {hydratable.reason ?? "This node type stays on the adventure canvas."}
    </p>
  {/if}

  {#if isStaleLink}
    <p
      class="rounded-md border border-theme-text/75 bg-theme-bg px-2.5 py-1.5 text-xs text-theme-text"
      data-testid="hydration-stale-warning"
    >
      The previously linked Vault entry is missing. Hydrate again to create a
      fresh entry.
    </p>
  {/if}

  {#if hydrationError}
    <div
      class="rounded-md border border-theme-danger bg-theme-surface px-2.5 py-1.5 text-xs text-theme-text"
      role="alert"
      data-testid="drawer-hydration-error"
    >
      {hydrationError}
    </div>
  {:else if hydrationNotice}
    <div
      class="rounded-md border border-theme-text/75 bg-theme-bg px-2.5 py-1.5 text-xs text-theme-text"
      role="status"
      aria-live="polite"
      data-testid="drawer-hydration-notice"
    >
      {hydrationNotice}
    </div>
  {/if}

  <button
    type="button"
    disabled={isActionDisabled}
    onclick={onAction}
    class="w-full inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-shadow {isActionDisabled
      ? 'border border-theme-text/75 bg-theme-surface text-theme-text cursor-not-allowed'
      : 'bg-theme-primary text-theme-on-primary hover:ring-2 hover:ring-theme-primary/40'}"
    data-testid="drawer-hydrate-btn"
  >
    {#if isHydrating}
      <span
        class="icon-[lucide--loader-2] h-3.5 w-3.5 animate-spin"
        aria-hidden="true"
      ></span>
      Hydrating to Vault...
    {:else if isLinked}
      <span class="icon-[lucide--external-link] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Open Vault Entry
    {:else if isStaleLink}
      <span class="icon-[lucide--refresh-cw] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Re-Hydrate to Vault
    {:else}
      <span class="icon-[lucide--sparkles] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Hydrate to Vault
    {/if}
  </button>
</section>

{#snippet optionToggleGroup(
  label: string,
  testIdPrefix: string,
  options: readonly { value: string; label: string }[],
  selectedValue: string,
  onSelect: (value: string) => void,
)}
  <div class="space-y-1">
    <span class="block text-xs font-medium text-theme-text">{label}</span>
    <div class="grid grid-cols-2 gap-1.5">
      {#each options as opt (opt.value)}
        <button
          type="button"
          aria-pressed={selectedValue === opt.value}
          onclick={() => onSelect(opt.value)}
          class="rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors {selectedValue ===
          opt.value
            ? 'border-theme-primary bg-theme-primary text-theme-on-primary'
            : 'border-theme-text/75 bg-theme-bg text-theme-text hover:bg-theme-surface-hover'}"
          data-testid="{testIdPrefix}-{opt.value}"
        >
          {opt.label}
        </button>
      {/each}
    </div>
  </div>
{/snippet}
