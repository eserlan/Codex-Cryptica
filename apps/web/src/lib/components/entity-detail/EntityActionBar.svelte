<script lang="ts">
  import EntityActionMenu from "./EntityActionMenu.svelte";
  import type { EntityAction } from "./entity-actions.svelte.js";
  import {
    fitEntityActions,
    fullEntityBarWidth,
  } from "./entity-action-layout.js";

  // Icons only. The bar asks for the width that would hold everything, takes
  // what its flex parent can spare, and moves what does not fit into More.
  let {
    actions,
    availableWidth,
    class: className = "",
  }: {
    actions: EntityAction[];
    /** Overrides the measured width. */
    availableWidth?: number;
    class?: string;
  } = $props();

  let rootEl = $state<HTMLDivElement | null>(null);
  let measuredWidth = $state<number>();

  $effect(() => {
    if (!rootEl || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      // Rounded, so zoom rounding errors do not cost a slot.
      measuredWidth = Math.round(entry.contentRect.width);
    });
    observer.observe(rootEl);
    return () => observer.disconnect();
  });

  const layout = $derived.by(() => {
    const width = availableWidth ?? measuredWidth;
    if (width !== undefined) return fitEntityActions(actions, width);
    // Not measured yet: only what is sure to fit.
    return {
      bar: actions.filter((a) => a.barPriority === 1),
      menu: actions.filter((a) => a.barPriority !== 1),
    };
  });
</script>

<!-- The width comes from the list of actions, never from what is shown, so
     measuring cannot loop. The padding (undone by the margin) leaves room for
     focus outlines inside overflow-hidden. -->
<div
  bind:this={rootEl}
  class="-m-1 flex w-(--entity-bar-width) min-w-13 shrink flex-nowrap items-center justify-end gap-[4px] overflow-hidden p-1 {className}"
  style:--entity-bar-width="{fullEntityBarWidth(actions) + 8}px"
  data-testid="entity-action-bar"
>
  {#each layout.bar as action (action.id)}
    <button
      type="button"
      onclick={() => void action.run()}
      disabled={action.disabled}
      aria-label={action.ariaLabel ?? action.label}
      aria-busy={action.state === "busy" ? "true" : "false"}
      title={action.label}
      data-testid={action.testId}
      data-help-target={action.helpTarget}
      class="touch-target flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
    >
      <span aria-hidden="true" class="{action.icon} h-5 w-5 shrink-0"></span>
    </button>
  {/each}
  <EntityActionMenu items={layout.menu} />
</div>
