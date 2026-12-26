<script lang="ts">
  import { tick } from "svelte";
  import type { ProvisionalFact } from "@codex/adventure-engine";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import type { SoloStructuredCharacterInput } from "#lib/components/solo/solo-player-journal.js";
  import SoloAdventureCharacterPanel from "#lib/components/solo/SoloAdventureCharacterPanel.svelte";
  import { AdventureCharacterSheetBridge } from "./adventure-journal-state.svelte.js";
  import { containTab, portalTo } from "./adventure-phone-surface.js";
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
    structuredCharacter = null,
  }: {
    manager: AdventureManager;
    existingTitles: string[];
    onAddProvisionalFact: (fact: ProvisionalFact) => Promise<void>;
    onAddAllProvisionalFacts?: (facts: ProvisionalFact[]) => Promise<void>;
    inToolsSheet?: boolean;
    focusElement?: HTMLElement;
    structuredCharacter?: SoloStructuredCharacterInput | null;
  } = $props();

  let characterOpen = $state(false);
  let characterTrigger = $state<HTMLButtonElement>();
  let characterCloseButton = $state<HTMLButtonElement>();
  let characterPanel = $state<HTMLElement>();
  const characterBridge = new AdventureCharacterSheetBridge();

  $effect(() => characterBridge.bind(manager));

  const characterSheet = $derived(
    characterBridge.derive(manager, structuredCharacter),
  );

  function openCharacterDialog(): void {
    characterOpen = true;
    void tick().then(() => {
      characterCloseButton?.focus();
    });
  }

  function closeCharacterDialog(): void {
    characterOpen = false;
    void tick().then(() => {
      characterTrigger?.focus();
    });
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (characterOpen && event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      closeCharacterDialog();
    }
  }}
/>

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
  <button
    bind:this={characterTrigger}
    type="button"
    data-testid="adventure-character-trigger"
    class="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-md border border-theme-text px-2.5 text-xs font-medium text-theme-text transition hover:border-theme-primary hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary sm:gap-2 sm:px-3 sm:text-sm"
    aria-label="Character sheet"
    aria-expanded={characterOpen}
    aria-controls="adventure-character-dialog"
    onclick={openCharacterDialog}
  >
    <span class="icon-[lucide--user] h-4 w-4 shrink-0" aria-hidden="true"
    ></span>
    <span class="truncate">Character</span>
  </button>

  {#if characterOpen}
    <div
      class="absolute inset-0 z-40"
      data-testid="adventure-character-overlay"
      use:portalTo={focusElement}
    >
      <button
        type="button"
        class="absolute inset-0 w-full bg-theme-bg/75"
        aria-label="Close character sheet"
        onclick={closeCharacterDialog}
      ></button>
      <div
        bind:this={characterPanel}
        use:focusTrap
        id="adventure-character-dialog"
        data-testid="adventure-character-dialog"
        tabindex="-1"
        class="absolute inset-0 z-10 flex min-h-0 w-full flex-col overflow-hidden bg-theme-surface shadow-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:max-w-lg sm:border-l sm:border-theme-border"
        role="dialog"
        aria-modal="true"
        aria-labelledby="adventure-character-title"
        onkeydown={(event) => {
          if (characterPanel) containTab(event, characterPanel);
        }}
      >
        <div
          class="flex shrink-0 items-center justify-between gap-3 border-b border-theme-border px-4 py-3"
        >
          <h3
            id="adventure-character-title"
            class="font-header text-base font-bold text-theme-text"
          >
            Character
          </h3>
          <button
            bind:this={characterCloseButton}
            type="button"
            class="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-theme-text text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary sm:min-h-9 sm:min-w-9"
            aria-label="Close character sheet"
            onclick={closeCharacterDialog}
          >
            <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
          </button>
        </div>
        <div class="adventure-scrollbar min-h-0 flex-1 overflow-y-auto p-4">
          <SoloAdventureCharacterPanel character={characterSheet} />
        </div>
      </div>
    </div>
  {/if}
{/if}
