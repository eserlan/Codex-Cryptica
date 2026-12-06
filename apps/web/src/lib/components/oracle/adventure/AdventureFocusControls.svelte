<script lang="ts">
  import type { ProvisionalFact } from "@codex/adventure-engine";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import AdventureProvisionalFacts from "./AdventureProvisionalFacts.svelte";
  import AdventureRecapDialog from "./AdventureRecapDialog.svelte";
  import AdventureSituationsDialog from "./AdventureSituationsDialog.svelte";
  let {
    manager,
    existingTitles,
    onAddProvisionalFact,
    onAddAllProvisionalFacts,
    inToolsSheet = false,
    playbar = false,
    focusElement,
    onAction,
    onOpenPromoteToVault,
  }: {
    manager: AdventureManager;
    existingTitles: string[];
    onAddProvisionalFact: (fact: ProvisionalFact) => Promise<void>;
    onAddAllProvisionalFacts?: (facts: ProvisionalFact[]) => Promise<void>;
    inToolsSheet?: boolean;
    playbar?: boolean;
    focusElement?: HTMLElement;
    onAction?: () => void;
    onOpenPromoteToVault?: () => void;
  } = $props();
  const controlVariant = $derived(playbar ? "playbar" : "header");
</script>

{#if !inToolsSheet}
  <AdventureProvisionalFacts
    variant={controlVariant}
    overlayHost={focusElement}
    facts={manager.session?.provisionalFacts ?? []}
    dismissedIds={manager.session?.dismissedProvisionalFactIds ?? []}
    onDismiss={(ids) => manager.dismissDiscoveries(ids).then(() => {})}
    canDismiss={!manager.readOnly &&
      manager.phase !== "generating" &&
      !manager.session?.pendingRoll}
    {existingTitles}
    onAdd={onAddProvisionalFact}
    onAddAll={onAddAllProvisionalFacts}
  />
  <AdventureSituationsDialog
    variant={controlVariant}
    overlayHost={focusElement}
    {manager}
  />
  <AdventureRecapDialog
    variant={controlVariant}
    overlayHost={focusElement}
    {manager}
  />
{/if}
{#if !playbar && onOpenPromoteToVault && manager.session}
  <button
    type="button"
    data-testid="adventure-promote-trigger"
    class={inToolsSheet
      ? "inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-md border border-theme-text bg-theme-surface px-3 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      : "inline-flex min-h-8 items-center gap-1.5 rounded-md border border-theme-text bg-theme-surface px-2.5 py-1 text-xs font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"}
    onclick={() => {
      if (inToolsSheet) onAction?.();
      onOpenPromoteToVault();
    }}
  >
    <span aria-hidden="true" class="icon-[lucide--book-up] h-3.5 w-3.5"></span>
    <span>Promote to Vault</span>
  </button>
{/if}
