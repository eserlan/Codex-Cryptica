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
    focusElement,
  }: {
    manager: AdventureManager;
    existingTitles: string[];
    onAddProvisionalFact: (fact: ProvisionalFact) => Promise<void>;
    onAddAllProvisionalFacts?: (facts: ProvisionalFact[]) => Promise<void>;
    inToolsSheet?: boolean;
    focusElement?: HTMLElement;
  } = $props();
</script>

{#if !inToolsSheet}
  <AdventureProvisionalFacts
    variant="header"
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
    variant="header"
    overlayHost={focusElement}
    {manager}
  />
  <AdventureRecapDialog variant="header" overlayHost={focusElement} {manager} />
{/if}
