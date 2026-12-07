<script lang="ts">
  /**
   * A capped list of titled items (entities, deleted items). A world can hold
   * thousands, so only the first `limit` render, with a count of the rest.
   */
  let {
    items,
    empty,
    limit = 200,
  }: {
    items: { id: string; title?: string; label: string }[];
    empty: string;
    limit?: number;
  } = $props();

  const shown = $derived(items.slice(0, limit));
</script>

<ul class="max-h-64 overflow-y-auto">
  {#each shown as item, index (index)}
    <li>
      {item.title ?? item.id}
      <span class="text-xs text-theme-text">{item.label}</span>
    </li>
  {:else}
    <li class="text-theme-text">{empty}</li>
  {/each}
  {#if items.length > shown.length}
    <li class="text-xs text-theme-text" data-testid="list-overflow">
      …and {items.length - shown.length} more
    </li>
  {/if}
</ul>
