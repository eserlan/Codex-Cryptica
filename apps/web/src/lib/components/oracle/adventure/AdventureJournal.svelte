<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import {
    projectPlayScenarioMap,
    type ProvisionalFact,
  } from "@codex/adventure-engine";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import { batchFilterPromotableFacts } from "#lib/services/adventure/adventure-provisional-fact-creator.js";
  import { extractHeardScenarios } from "#lib/stores/oracle/adventure-scenarios.js";
  import type { SoloStructuredCharacterInput } from "#lib/components/solo/solo-player-journal.js";
  import SoloAdventureCharacterPanel from "#lib/components/solo/SoloAdventureCharacterPanel.svelte";
  import {
    AdventureCharacterSheetBridge,
    scenarioUpdateToken,
    discoveryToken,
    recapToken,
  } from "./adventure-journal-state.svelte.js";
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import { containTab, portalTo } from "./adventure-phone-surface.js";
  import AdventureProvisionalFacts from "./AdventureProvisionalFacts.svelte";
  import AdventureSituationsDialog from "./AdventureSituationsDialog.svelte";
  import AdventureRecapPanel from "./AdventureRecapPanel.svelte";
  import AdventureJournalTabs from "./AdventureJournalTabs.svelte";
  import AdventurePlayMapPanel from "./AdventurePlayMapPanel.svelte";
  import { trackSourcePackage } from "./adventure-source-package.svelte.js";
  import {
    adventureJournalState,
    type AdventureJournalState,
    type JournalTab,
  } from "./adventure-journal-state.svelte.js";

  let {
    manager,
    existingTitles,
    onAddProvisionalFact,
    onAddAllProvisionalFacts,
    overlayHost,
    journalState = adventureJournalState,
    structuredCharacter = null,
    onOpenChange,
  }: {
    manager: AdventureManager;
    existingTitles: string[];
    onAddProvisionalFact: (fact: ProvisionalFact) => Promise<void>;
    onAddAllProvisionalFacts?: (facts: ProvisionalFact[]) => Promise<void>;
    overlayHost?: HTMLElement;
    journalState?: AdventureJournalState;
    structuredCharacter?: SoloStructuredCharacterInput | null;
    onOpenChange?: (open: boolean) => void;
  } = $props();

  let expanded = $state(false);
  let triggerButton = $state<HTMLButtonElement>();
  let dialogPanel = $state<HTMLElement>();
  let activeTab = $state<JournalTab>("discoveries");
  const characterBridge = new AdventureCharacterSheetBridge();
  const source = trackSourcePackage(() => manager);
  const mapProjection = $derived(
    source.current && manager.session
      ? projectPlayScenarioMap(source.current, manager.session, {
          revealAllGmSpoilers: false,
        })
      : null,
  );

  $effect(() => characterBridge.bind(manager));

  const characterSheet = $derived(
    characterBridge.derive(manager, structuredCharacter),
  );

  const sessionId = $derived(manager.session?.id ?? "");
  const discoveryIds = $derived(
    batchFilterPromotableFacts(
      manager.session?.provisionalFacts ?? [],
      existingTitles,
      manager.session?.dismissedProvisionalFactIds ?? [],
    ).map(discoveryToken),
  );
  // One token per heard scenario that changes with each player-visible update.
  const situationIds = $derived(
    extractHeardScenarios(manager.session).map(scenarioUpdateToken),
  );
  const recapIds = $derived(manager.recap ? [recapToken(manager.recap)] : []);
  const unseen = $derived({
    discoveries: sessionId
      ? journalState.unseenCount(sessionId, "discoveries", discoveryIds)
      : 0,
    situation: sessionId
      ? journalState.unseenCount(sessionId, "situation", situationIds)
      : 0,
    recap: sessionId
      ? journalState.unseenCount(sessionId, "recap", recapIds)
      : 0,
    character: 0,
  });
  const discoveryProps = $derived({
    facts: manager.session?.provisionalFacts ?? [],
    dismissedIds: manager.session?.dismissedProvisionalFactIds ?? [],
    onDismiss: (ids: string[]) =>
      manager.dismissDiscoveries(ids).then(() => {}),
    canDismiss:
      !manager.readOnly &&
      manager.phase !== "generating" &&
      !manager.session?.pendingRoll,
    existingTitles,
    onAdd: onAddProvisionalFact,
    onAddAll: onAddAllProvisionalFacts,
  });
  const hasUnseen = $derived(
    unseen.discoveries + unseen.situation + unseen.recap > 0,
  );

  // Tell screen-reader users about new updates without moving focus or
  // revealing counts. The first run only records the starting state.
  let announcement = $state("");
  let previousTotal: number | null = null;
  $effect(() => {
    const total = unseen.discoveries + unseen.situation + unseen.recap;
    if (previousTotal !== null && total > previousTotal && !expanded) {
      announcement = "Journal has new updates";
    } else if (total === 0 || expanded) {
      announcement = "";
    }
    previousTotal = total;
  });

  // Opening or selecting a tab marks what is on it right now as seen. Updates
  // that arrive while the tab is already open stay unread until it is revisited.
  $effect(() => {
    if (!expanded || !sessionId) return;
    const tab = activeTab;
    untrack(() => {
      if (tab === "discoveries") {
        journalState.markSeen(sessionId, "discoveries", discoveryIds);
      } else if (tab === "situation") {
        journalState.markSeen(sessionId, "situation", situationIds);
      } else if (tab === "recap") {
        journalState.markSeen(sessionId, "recap", recapIds);
      }
    });
  });

  $effect(() => {
    onOpenChange?.(expanded);
  });

  // The phone header unmounts the Journal at the breakpoint; if it was open,
  // hand focus to the tools button that survives, not the removed trigger.
  onDestroy(() => {
    onOpenChange?.(false);
    if (!expanded) return;
    void tick().then(() => {
      if (!document.activeElement || document.activeElement === document.body) {
        document
          .querySelector<HTMLElement>('[data-testid="adventure-tools-button"]')
          ?.focus();
      }
    });
  });

  function tabId(tab: JournalTab): string {
    return `adventure-journal-tab-${tab}`;
  }

  function selectTab(tab: JournalTab, focus = false): void {
    activeTab = tab;
    if (sessionId) journalState.setTab(sessionId, tab);
    if (focus) {
      void tick().then(() => document.getElementById(tabId(tab))?.focus());
    }
  }

  function openJournal(): void {
    activeTab = sessionId ? journalState.lastTab(sessionId) : "discoveries";
    expanded = true;
    void tick().then(() => document.getElementById(tabId(activeTab))?.focus());
  }

  function closeJournal(): void {
    expanded = false;
    void tick().then(() => triggerButton?.focus());
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (expanded && event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      closeJournal();
    }
  }}
/>

<span
  class="sr-only"
  role="status"
  aria-live="polite"
  aria-atomic="true"
  data-testid="adventure-journal-live-status">{announcement}</span
>

<button
  bind:this={triggerButton}
  type="button"
  data-testid="adventure-journal-trigger"
  class="relative flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-theme-text/75 px-2 text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary sm:min-h-12 sm:px-3"
  aria-label={hasUnseen
    ? "Adventure journal, new updates"
    : "Adventure journal"}
  title={hasUnseen ? "Adventure journal, new updates" : "Adventure journal"}
  aria-expanded={expanded}
  aria-controls="adventure-journal-dialog"
  onclick={openJournal}
>
  <span class="icon-[lucide--book-open] h-5 w-5" aria-hidden="true"></span>
  {#if hasUnseen}
    <span
      aria-hidden="true"
      data-testid="adventure-journal-unseen-dot"
      class="pointer-events-none absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full border border-theme-surface bg-theme-primary"
    ></span>
  {/if}
</button>

{#if expanded}
  <div
    class="absolute inset-0 z-40"
    data-testid="adventure-journal-overlay"
    use:portalTo={overlayHost}
  >
    <button
      type="button"
      class="absolute inset-0 w-full bg-theme-bg/75"
      aria-label="Close journal"
      onclick={closeJournal}
    ></button>
    <div
      bind:this={dialogPanel}
      use:focusTrap
      id="adventure-journal-dialog"
      tabindex="-1"
      class="absolute inset-0 z-10 flex min-h-0 w-full flex-col overflow-hidden bg-theme-surface shadow-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:max-w-lg sm:border-l sm:border-theme-border"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adventure-journal-title"
      onkeydown={(event) => {
        if (dialogPanel) containTab(event, dialogPanel);
      }}
    >
      <div
        class="flex shrink-0 items-center justify-between gap-3 px-4 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]"
      >
        <h3
          id="adventure-journal-title"
          class="font-header text-base font-bold text-theme-text"
        >
          Journal
        </h3>
        <button
          type="button"
          class="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-theme-text/75 text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          aria-label="Close journal"
          title="Close journal"
          onclick={closeJournal}
        >
          <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
        </button>
      </div>
      <AdventureJournalTabs
        active={activeTab}
        {unseen}
        {tabId}
        onselect={selectTab}
      />
      <div
        id="adventure-journal-panel-discoveries"
        role="tabpanel"
        aria-labelledby={tabId("discoveries")}
        hidden={activeTab !== "discoveries"}
        class={[
          "min-h-0 flex-1 flex-col",
          activeTab === "discoveries" ? "flex" : "hidden",
        ]}
      >
        <AdventureProvisionalFacts variant="panel" {...discoveryProps} />
      </div>
      <div
        id="adventure-journal-panel-situation"
        role="tabpanel"
        aria-labelledby={tabId("situation")}
        hidden={activeTab !== "situation"}
        class={[
          "min-h-0 flex-1 flex-col",
          activeTab === "situation" ? "flex" : "hidden",
        ]}
      >
        {#if mapProjection}
          <div class="shrink-0 max-h-[45dvh] overflow-y-auto px-4 pt-3">
            <AdventurePlayMapPanel
              projection={mapProjection}
              title={manager.session?.title}
              compact
            />
          </div>
        {/if}
        <AdventureSituationsDialog
          variant="panel"
          {manager}
          onAction={closeJournal}
        />
      </div>
      <div
        id="adventure-journal-panel-recap"
        role="tabpanel"
        aria-labelledby={tabId("recap")}
        hidden={activeTab !== "recap"}
        class={[
          "adventure-scrollbar min-h-0 flex-1 overflow-y-auto p-4",
          activeTab === "recap" ? "block" : "hidden",
        ]}
      >
        <AdventureRecapPanel {manager} />
      </div>
      <div
        id="adventure-journal-panel-character"
        role="tabpanel"
        aria-labelledby={tabId("character")}
        hidden={activeTab !== "character"}
        class={[
          "adventure-scrollbar min-h-0 flex-1 overflow-y-auto p-4",
          activeTab === "character" ? "block" : "hidden",
        ]}
      >
        <SoloAdventureCharacterPanel character={characterSheet} />
      </div>
    </div>
  </div>
{/if}
