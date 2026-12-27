<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import {
    containTab,
    portalTo,
  } from "#lib/components/oracle/adventure/adventure-phone-surface.js";
  import AdventureClockReadout from "#lib/components/oracle/adventure/AdventureClockReadout.svelte";
  import AdventureHorizonBadge from "#lib/components/oracle/adventure/AdventureHorizonBadge.svelte";
  import SoloAdventureCharacterPanel from "./SoloAdventureCharacterPanel.svelte";
  import AdventurePlayMapPanel from "#lib/components/oracle/adventure/AdventurePlayMapPanel.svelte";
  import {
    SOLO_JOURNAL_TABS,
    type SoloJournalPersonDetail,
    type SoloJournalTab,
    type SoloPlayerJournalData,
  } from "./solo-player-journal.js";

  let {
    journal,
    overlayHost,
    getScrollTop,
    onCloseRestore,
    characterTools,
  }: {
    journal: SoloPlayerJournalData;
    overlayHost?: HTMLElement;
    getScrollTop?: () => number;
    onCloseRestore?: (savedScrollTop: number) => void;
    /** Editable counters; replaces the read-only copies on the sheet. */
    characterTools?: Snippet;
  } = $props();

  const RECAP_PAGE_SIZE = 40;

  let expanded = $state(false);
  let activeTab = $state<SoloJournalTab>("discoveries");
  let expandedPersonIds = $state<string[]>([]);
  let visibleRecapLimit = $state(RECAP_PAGE_SIZE);
  let triggerButton = $state<HTMLButtonElement>();
  let dialogPanel = $state<HTMLElement>();
  let savedScrollTop = 0;

  const character = $derived(
    characterTools
      ? {
          ...journal.character,
          resources: journal.character.resources.filter(
            (item) => !item.id.startsWith("counter:"),
          ),
        }
      : journal.character,
  );
  const recapStartIndex = $derived(
    Math.max(0, journal.recapTurns.length - visibleRecapLimit),
  );
  const visibleRecapTurns = $derived(journal.recapTurns.slice(recapStartIndex));
  const hiddenRecapCount = $derived(recapStartIndex);

  function tabId(tab: SoloJournalTab): string {
    return `solo-journal-tab-${tab}`;
  }

  function isPersonExpanded(id: string): boolean {
    return expandedPersonIds.includes(id);
  }

  function togglePerson(id: string): void {
    expandedPersonIds = isPersonExpanded(id)
      ? expandedPersonIds.filter((item) => item !== id)
      : [...expandedPersonIds, id];
  }

  function selectTab(tab: SoloJournalTab, focus = false): void {
    activeTab = tab;
    if (focus) {
      void tick().then(() => document.getElementById(tabId(tab))?.focus());
    }
  }

  function nextTabIndex(
    key: string,
    index: number,
    count: number,
  ): number | null {
    switch (key) {
      case "ArrowRight":
        return (index + 1) % count;
      case "ArrowLeft":
        return (index - 1 + count) % count;
      case "Home":
        return 0;
      case "End":
        return count - 1;
      default:
        return null;
    }
  }

  function handleTablistKeydown(event: KeyboardEvent): void {
    const index = SOLO_JOURNAL_TABS.findIndex((tab) => tab.id === activeTab);
    const next = nextTabIndex(event.key, index, SOLO_JOURNAL_TABS.length);
    if (next === null) return;
    event.preventDefault();
    const target = SOLO_JOURNAL_TABS[next];
    if (target) selectTab(target.id, true);
  }

  function handleEscapeKeydown(event: KeyboardEvent): void {
    if (!expanded || event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    closeJournal();
  }

  function openJournal(): void {
    savedScrollTop = getScrollTop ? getScrollTop() : 0;
    expanded = true;
    void tick().then(() => document.getElementById(tabId(activeTab))?.focus());
  }

  function closeJournal(): void {
    expanded = false;
    const restoreTop = savedScrollTop;
    void tick().then(() => {
      if (onCloseRestore) {
        onCloseRestore(restoreTop);
      } else {
        triggerButton?.focus();
      }
    });
  }
</script>

<svelte:window onkeydown={handleEscapeKeydown} />

{#snippet personCard(person: SoloJournalPersonDetail)}
  {@const isOpen = isPersonExpanded(person.id)}
  <li class="rounded-lg border border-theme-border bg-theme-bg">
    <button
      type="button"
      class="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm font-medium text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-primary"
      aria-expanded={isOpen}
      aria-controls={`solo-person-detail-${person.id}`}
      data-testid={`solo-person-toggle-${person.id}`}
      onclick={() => togglePerson(person.id)}
    >
      <span class="min-w-0 truncate">{person.name}</span>
      <span class="flex shrink-0 items-center gap-2 text-xs text-theme-text">
        {#if person.presentHere}
          <span class="rounded-full border border-theme-border px-2 py-0.5">
            Here
          </span>
        {/if}
        <span
          aria-hidden="true"
          class={isOpen
            ? "icon-[lucide--chevron-up] h-4 w-4"
            : "icon-[lucide--chevron-down] h-4 w-4"}
        ></span>
      </span>
    </button>
    {#if isOpen}
      <div
        id={`solo-person-detail-${person.id}`}
        data-testid={`solo-person-detail-${person.id}`}
        class="space-y-2 border-t border-theme-border px-3 py-2.5 text-sm text-theme-text"
      >
        {#if person.aliases.length > 0}
          <p class="text-xs text-theme-text">
            Known as: {person.aliases.join(", ")}
          </p>
        {/if}
        {#if person.linkedFacts.length > 0}
          <ul class="space-y-1.5">
            {#each person.linkedFacts as fact (fact.id)}
              <li class="text-sm text-theme-text">
                <span class="font-medium">{fact.name}:</span>
                {fact.summary}
              </li>
            {/each}
          </ul>
        {:else if person.aliases.length === 0}
          <p class="text-xs text-theme-text">
            No extra notes recorded about {person.name} yet.
          </p>
        {/if}
      </div>
    {/if}
  </li>
{/snippet}

{#snippet peopleSection()}
  <section class="space-y-2" data-testid="solo-journal-people">
    <h4 class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      People You Know
    </h4>
    <ul class="space-y-2">
      {#each journal.people as person (person.id)}
        {@render personCard(person)}
      {/each}
    </ul>
  </section>
{/snippet}

{#snippet cluesSection()}
  <section class="space-y-2" data-testid="solo-journal-clues">
    <h4 class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      Clues & Scenes
    </h4>
    <ul class="space-y-2">
      {#each journal.discoveries as item (item.id)}
        <li
          class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-sm text-theme-text"
        >
          {#if item.title}
            <p class="font-medium text-theme-text">{item.title}</p>
          {/if}
          <p>{item.text}</p>
        </li>
      {/each}
    </ul>
  </section>
{/snippet}

{#snippet factsSection()}
  <section class="space-y-2" data-testid="solo-journal-facts">
    <h4 class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      Discoveries
    </h4>
    <ul class="space-y-2">
      {#each journal.facts as fact (fact.id)}
        <li
          class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-sm text-theme-text"
        >
          <p class="font-medium text-theme-text">{fact.name}</p>
          <p class="mt-0.5">{fact.summary}</p>
        </li>
      {/each}
    </ul>
  </section>
{/snippet}

{#snippet placesSection()}
  <section class="space-y-2" data-testid="solo-journal-places">
    <h4 class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      Places
    </h4>
    <ul class="space-y-2">
      {#each journal.places as place (place.id)}
        <li
          class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-sm text-theme-text"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="font-medium text-theme-text">{place.name}</span>
            {#if place.isCurrent}
              <span
                class="rounded-full border border-theme-border px-2 py-0.5 text-xs"
              >
                Current
              </span>
            {/if}
          </div>
          {#if place.relation}
            <p class="mt-0.5 text-xs text-theme-text">{place.relation}</p>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/snippet}

{#snippet discoveriesPanel()}
  {@const hasAnything =
    Boolean(journal.scenarioMap) ||
    journal.discoveries.length > 0 ||
    journal.facts.length > 0 ||
    journal.people.length > 0 ||
    journal.places.length > 0}
  <div class="space-y-5 text-theme-text">
    {#if !hasAnything}
      <p class="text-sm text-theme-text">
        Nothing discovered yet. Your journal will fill in as you play.
      </p>
    {/if}
    {#if journal.people.length > 0}
      {@render peopleSection()}
    {/if}
    {#if journal.discoveries.length > 0}
      {@render cluesSection()}
    {/if}
    {#if journal.facts.length > 0}
      {@render factsSection()}
    {/if}
    {#if journal.scenarioMap}
      <AdventurePlayMapPanel
        projection={journal.scenarioMap}
        title={journal.location ?? undefined}
        compact
      />
    {/if}
    {#if journal.places.length > 0}
      {@render placesSection()}
    {/if}
  </div>
{/snippet}

{#snippet activeObjectivesSection()}
  <section class="space-y-2" data-testid="solo-objectives-active">
    <h4 class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      Active Objectives
    </h4>
    {#if journal.activeObjectives.length === 0 && journal.activeLeads.length === 0}
      <p class="text-sm text-theme-text">No active objectives right now.</p>
    {:else}
      <ul class="space-y-2">
        {#each journal.activeObjectives as obj (obj.id)}
          <li
            class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-sm text-theme-text"
          >
            {obj.text}
          </li>
        {/each}
        {#each journal.activeLeads as lead (lead.id)}
          <li
            class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-sm text-theme-text"
          >
            <p class="font-medium text-theme-text">{lead.title}</p>
            {#if lead.goal}
              <p class="mt-0.5 text-xs text-theme-text">{lead.goal}</p>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/snippet}

{#snippet resolvedObjectivesSection()}
  <section class="space-y-2" data-testid="solo-objectives-resolved">
    <h4 class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      Resolved Objectives
    </h4>
    {#if journal.resolvedLeads.length === 0}
      <p class="text-sm text-theme-text">No resolved objectives yet.</p>
    {:else}
      <ul class="space-y-2">
        {#each journal.resolvedLeads as lead (lead.id)}
          <li
            class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-sm text-theme-text"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-medium text-theme-text">{lead.title}</span>
              <span
                class="rounded-full border border-theme-border px-2 py-0.5 text-xs capitalize"
              >
                {lead.status}
              </span>
            </div>
            {#if lead.note}
              <p class="mt-0.5 text-xs text-theme-text">{lead.note}</p>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/snippet}

{#snippet situationPanel()}
  <div class="space-y-5 text-theme-text">
    {#if journal.clock || journal.isUnexpandedHorizon}
      <section
        class="flex flex-wrap items-center gap-2"
        data-testid="solo-journal-clock-status"
      >
        {#if journal.clock}
          <AdventureClockReadout clock={journal.clock} />
        {/if}
        {#if journal.isUnexpandedHorizon}
          <AdventureHorizonBadge />
        {/if}
      </section>
    {/if}
    {#if journal.situation}
      <section class="space-y-1">
        <h4
          class="text-xs font-semibold tracking-wide text-theme-text uppercase"
        >
          Right Now
        </h4>
        <p class="text-sm leading-relaxed text-theme-text">
          {journal.situation}
        </p>
      </section>
    {/if}
    {@render activeObjectivesSection()}
    {@render resolvedObjectivesSection()}
  </div>
{/snippet}

{#snippet recapPanel()}
  <div class="space-y-4 text-theme-text">
    {#if journal.elapsedLabel}
      <p class="text-xs font-medium text-theme-text">
        Time elapsed: {journal.elapsedLabel}
      </p>
    {/if}
    {#if journal.recapTurns.length === 0}
      <p class="text-sm text-theme-text">No story turns yet.</p>
    {:else}
      {#if hiddenRecapCount > 0}
        <button
          type="button"
          data-testid="solo-recap-show-earlier"
          class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          onclick={() => (visibleRecapLimit += RECAP_PAGE_SIZE)}
        >
          Show earlier turns ({hiddenRecapCount} hidden)
        </button>
      {/if}
      <ol class="space-y-3" data-testid="solo-recap-turns">
        {#each visibleRecapTurns as turn (turn.sequence)}
          <li
            class="space-y-1 rounded-lg border border-theme-border bg-theme-bg px-3 py-2.5 text-sm text-theme-text"
          >
            <p class="text-xs font-semibold text-theme-text">
              Turn {turn.sequence}
            </p>
            {#if turn.playerAction}
              <p class="font-medium text-theme-text">{turn.playerAction}</p>
            {/if}
            <p class="text-sm leading-relaxed text-theme-text">
              {turn.narration}
            </p>
          </li>
        {/each}
      </ol>
    {/if}
  </div>
{/snippet}

{#snippet journalTablist()}
  <div
    role="tablist"
    aria-label="Journal sections"
    class="flex shrink-0 gap-1 border-b border-theme-border px-3"
    tabindex="-1"
    onkeydown={handleTablistKeydown}
  >
    {#each SOLO_JOURNAL_TABS as tab (tab.id)}
      <button
        id={tabId(tab.id)}
        type="button"
        role="tab"
        aria-selected={activeTab === tab.id}
        aria-controls={`solo-journal-panel-${tab.id}`}
        tabindex={activeTab === tab.id ? 0 : -1}
        data-testid={`solo-journal-tab-${tab.id}`}
        class={[
          "relative flex min-h-11 min-w-0 flex-1 items-center justify-center border-b-2 px-1 text-xs font-medium text-theme-text transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-primary",
          activeTab === tab.id
            ? "border-theme-primary font-semibold"
            : "border-transparent hover:bg-theme-primary/10",
        ]}
        onclick={() => selectTab(tab.id)}
      >
        <span class="min-w-0 truncate">{tab.label}</span>
      </button>
    {/each}
  </div>
{/snippet}

{#snippet journalDialog()}
  <div
    class="absolute inset-0 z-40"
    data-testid="solo-journal-overlay"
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
      use:focusTrap={triggerButton}
      id="solo-journal-dialog"
      data-testid="solo-journal-dialog"
      tabindex="-1"
      class="absolute inset-0 z-10 flex min-h-0 w-full flex-col overflow-hidden bg-theme-surface shadow-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:max-w-lg sm:border-l sm:border-theme-border"
      role="dialog"
      aria-modal="true"
      aria-labelledby="solo-journal-title"
      onkeydown={(event) => {
        if (dialogPanel) containTab(event, dialogPanel);
      }}
    >
      <div
        class="flex shrink-0 items-center justify-between gap-3 px-4 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]"
      >
        <h3
          id="solo-journal-title"
          class="font-header text-base font-bold text-theme-text"
        >
          Journal & Character
        </h3>
        <button
          type="button"
          data-testid="solo-journal-close"
          class="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-theme-text/75 bg-theme-bg text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          aria-label="Close journal"
          title="Close journal"
          onclick={closeJournal}
        >
          <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
        </button>
      </div>
      {@render journalTablist()}
      {#if activeTab === "discoveries"}
        <div
          id="solo-journal-panel-discoveries"
          role="tabpanel"
          aria-labelledby={tabId("discoveries")}
          tabindex="0"
          class="adventure-scrollbar min-h-0 flex-1 overflow-y-auto p-4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-primary"
        >
          {@render discoveriesPanel()}
        </div>
      {:else if activeTab === "situation"}
        <div
          id="solo-journal-panel-situation"
          role="tabpanel"
          aria-labelledby={tabId("situation")}
          tabindex="0"
          class="adventure-scrollbar min-h-0 flex-1 overflow-y-auto p-4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-primary"
        >
          {@render situationPanel()}
        </div>
      {:else if activeTab === "recap"}
        <div
          id="solo-journal-panel-recap"
          role="tabpanel"
          aria-labelledby={tabId("recap")}
          tabindex="0"
          class="adventure-scrollbar min-h-0 flex-1 overflow-y-auto p-4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-primary"
        >
          {@render recapPanel()}
        </div>
      {:else}
        <div
          id="solo-journal-panel-character"
          role="tabpanel"
          aria-labelledby={tabId("character")}
          tabindex="0"
          class="adventure-scrollbar min-h-0 flex-1 overflow-y-auto p-4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-primary"
        >
          <SoloAdventureCharacterPanel {character} />
          {#if characterTools}
            <div class="mt-5">{@render characterTools()}</div>
          {/if}
        </div>
      {/if}
    </div>
  </div>
{/snippet}

<button
  bind:this={triggerButton}
  type="button"
  data-testid="solo-journal-trigger"
  class="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md border border-theme-text/75 bg-theme-bg px-2.5 text-xs font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary sm:text-sm"
  aria-label="Open journal and character sheet"
  title="Open journal and character sheet"
  aria-expanded={expanded}
  aria-controls="solo-journal-dialog"
  onclick={openJournal}
>
  <span class="icon-[lucide--book-open] h-4 w-4" aria-hidden="true"></span>
  <span class="hidden sm:inline">Journal</span>
</button>

{#if expanded}
  {@render journalDialog()}
{/if}
