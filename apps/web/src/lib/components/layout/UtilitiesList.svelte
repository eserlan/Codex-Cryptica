<script lang="ts">
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { utilityGroups, type UtilityRow } from "./utility-items";
  import UtilityListRow from "./UtilityListRow.svelte";

  const groups = $derived(utilityGroups());

  /**
   * Closing without choosing puts focus back on the button that opened the
   * list. It waits a frame: the background is inert while the list is open.
   */
  function dismiss() {
    modalUIStore.closeUtilities();
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>('[data-testid="activity-bar-utilities"]')
        ?.focus(),
    );
  }

  function choose(row: UtilityRow) {
    modalUIStore.closeUtilities();
    if (row.kind === "action") row.run();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") dismiss();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  class="fixed inset-0 z-[100] bg-black/70"
  onclick={dismiss}
  role="presentation"
  data-testid="utilities-backdrop"
></div>

<div
  use:focusTrap
  class="fixed inset-x-0 bottom-0 z-[101] flex max-h-[85vh] flex-col rounded-t-lg border-t border-chrome-border bg-chrome-surface font-body shadow-2xl md:left-1/2 md:right-auto md:w-96 md:-translate-x-1/2"
  role="dialog"
  aria-modal="true"
  aria-labelledby="utilities-heading"
  tabindex="-1"
  data-testid="utilities-list"
>
  <div
    class="flex shrink-0 items-center justify-between border-b border-chrome-border px-4 py-2"
  >
    <h2
      id="utilities-heading"
      class="font-header text-sm font-bold uppercase tracking-widest text-chrome-text"
    >
      Utilities
    </h2>
    <button
      type="button"
      onclick={dismiss}
      class="flex h-11 w-11 items-center justify-center rounded-md text-chrome-muted hover:text-chrome-text focus-visible:outline-2 focus-visible:outline-chrome-text"
      aria-label="Close Utilities"
    >
      <span class="icon-[lucide--x] h-5 w-5" aria-hidden="true"></span>
    </button>
  </div>

  <div
    class="flex flex-col gap-4 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
  >
    {#each groups as group (group.label)}
      <section class="flex flex-col gap-2">
        <h3
          class="font-header text-xs font-bold uppercase tracking-widest text-chrome-muted"
        >
          {group.label}
        </h3>
        {#each group.rows as row (row.id)}
          <UtilityListRow {row} onChoose={choose} />
        {/each}
      </section>
    {/each}
  </div>
</div>
