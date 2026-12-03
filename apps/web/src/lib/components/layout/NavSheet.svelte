<script lang="ts">
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import { firstDisplayed } from "#lib/utils/first-displayed.js";
  import type { UtilityGroup, UtilityRow } from "./utility-items";
  import UtilityListRow from "./UtilityListRow.svelte";

  /**
   * The panel opened from the navigation, over the current view: the
   * Utilities list (#5459) and the Prepare hub (#5458).
   */
  let {
    name,
    title,
    groups,
    openerSelector,
    close,
  }: {
    name: string;
    title: string;
    groups: (Omit<UtilityGroup, "label"> & { label?: string })[];
    /** Matches the buttons that open this sheet, at any width. */
    openerSelector: string;
    close: () => void;
  } = $props();

  const rowPrefix = $derived(name === "utilities" ? "utility" : name);

  /**
   * Closing without choosing puts focus back on the button that opened the
   * sheet. It waits a frame: the background is inert while the sheet is open.
   */
  function dismiss() {
    close();
    requestAnimationFrame(() =>
      (
        firstDisplayed(openerSelector) ??
        document.querySelector<HTMLElement>(openerSelector)
      )?.focus(),
    );
  }

  function choose(row: UtilityRow) {
    close();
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
  data-testid="{name}-backdrop"
></div>

<div
  use:focusTrap
  class="fixed inset-x-0 bottom-0 z-[101] flex max-h-[85vh] flex-col rounded-t-lg border-t border-chrome-border bg-chrome-surface font-body shadow-2xl md:left-1/2 md:right-auto md:w-96 md:-translate-x-1/2"
  role="dialog"
  aria-modal="true"
  aria-labelledby="{name}-heading"
  tabindex="-1"
  data-testid={name === "utilities" ? "utilities-list" : `${name}-hub`}
>
  <div
    class="flex shrink-0 items-center justify-between border-b border-chrome-border px-4 py-2"
  >
    <h2
      id="{name}-heading"
      class="font-header text-sm font-bold uppercase tracking-widest text-chrome-text"
    >
      {title}
    </h2>
    <button
      type="button"
      onclick={dismiss}
      class="flex h-11 w-11 items-center justify-center rounded-md text-chrome-muted hover:text-chrome-text focus-visible:outline-2 focus-visible:outline-chrome-text"
      aria-label="Close {title}"
    >
      <span class="icon-[lucide--x] h-5 w-5" aria-hidden="true"></span>
    </button>
  </div>

  <div
    class="flex flex-col gap-4 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
  >
    {#each groups as group (group.label ?? "")}
      <section class="flex flex-col gap-2">
        {#if group.label}
          <h3
            class="font-header text-xs font-bold uppercase tracking-widest text-chrome-muted"
          >
            {group.label}
          </h3>
        {/if}
        {#each group.rows as row (row.id)}
          <UtilityListRow {row} testIdPrefix={rowPrefix} onChoose={choose} />
        {/each}
      </section>
    {/each}
  </div>
</div>
