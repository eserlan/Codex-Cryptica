<script lang="ts">
  import {
    JOURNAL_TABS,
    type JournalTab,
  } from "./adventure-journal-state.svelte.js";

  let {
    active,
    unseen,
    tabId,
    onselect,
  }: {
    active: JournalTab;
    unseen: Record<JournalTab, number>;
    tabId: (tab: JournalTab) => string;
    onselect: (tab: JournalTab, focus?: boolean) => void;
  } = $props();

  function handleKeydown(event: KeyboardEvent): void {
    const count = JOURNAL_TABS.length;
    const index = JOURNAL_TABS.findIndex((tab) => tab.id === active);
    const targets: Record<string, number> = {
      ArrowRight: (index + 1) % count,
      ArrowLeft: (index - 1 + count) % count,
      Home: 0,
      End: count - 1,
    };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onselect(JOURNAL_TABS[next]!.id, true);
  }
</script>

<div
  role="tablist"
  aria-label="Journal sections"
  class="flex shrink-0 gap-1 border-b border-theme-border px-3"
  tabindex="-1"
  onkeydown={handleKeydown}
>
  {#each JOURNAL_TABS as tab (tab.id)}
    <button
      id={tabId(tab.id)}
      type="button"
      role="tab"
      aria-selected={active === tab.id}
      aria-controls={`adventure-journal-panel-${tab.id}`}
      tabindex={active === tab.id ? 0 : -1}
      data-testid={`adventure-journal-tab-${tab.id}`}
      class={[
        "relative flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 border-b-2 px-1 text-xs font-medium text-theme-text transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-primary",
        active === tab.id
          ? "border-theme-primary font-semibold"
          : "border-transparent hover:bg-theme-primary/10",
      ]}
      onclick={() => onselect(tab.id)}
    >
      <span class="min-w-0 truncate">{tab.label}</span>
      {#if unseen[tab.id] > 0}
        <span
          data-testid={`adventure-journal-tab-dot-${tab.id}`}
          class="h-2 w-2 shrink-0 rounded-full bg-theme-primary"
          aria-hidden="true"
        ></span>
        <span class="sr-only">, {unseen[tab.id]} new</span>
      {/if}
    </button>
  {/each}
</div>
