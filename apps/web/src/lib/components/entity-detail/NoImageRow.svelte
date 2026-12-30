<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Entity } from "schema";
  import VaultArt from "../ui/VaultArt.svelte";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

  /**
   * Stands in for an entry's missing artwork: one compact row, never a large
   * empty frame. The silhouette is what the graph paints for the entry, and
   * doubles as the way into the picker.
   */
  let {
    entity,
    label,
    testId,
    children,
  }: {
    entity: Entity | null;
    label: string;
    testId?: string;
    /** Actions, and any overlay, for the row. */
    children: Snippet;
  } = $props();
</script>

{#if entity}<VaultArt subject={entity} large illustrationOnly />{/if}
<div
  class="relative flex flex-wrap items-center gap-3 overflow-hidden rounded-lg border border-dashed border-theme-border bg-theme-primary/5 p-1 md:p-2"
>
  <button
    type="button"
    onclick={() => entity && modalUIStore.openSilhouettePicker(entity)}
    disabled={!entity}
    class="touch-target group/sil flex shrink-0 cursor-pointer items-center justify-center rounded disabled:cursor-default"
    aria-label="Choose artwork"
    title="Choose artwork"
    data-testid={testId}
  >
    {#if entity}<span
        class="relative flex h-9 w-9 md:h-12 md:w-12 items-center justify-center"
        ><VaultArt subject={entity} /></span
      >{/if}
  </button>
  <span class="min-w-0 flex-1 text-xs text-theme-text">{label}</span>
  {@render children()}
</div>
