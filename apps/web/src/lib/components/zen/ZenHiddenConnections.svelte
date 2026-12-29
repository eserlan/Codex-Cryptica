<script lang="ts">
  interface Props {
    count: number;
    /** Off for guests, who can't change connections. */
    canShow: boolean;
    onShowAll: () => void;
  }

  let { count, canShow, onShowAll }: Props = $props();
</script>

{#if count > 0}
  <div
    class="flex items-center justify-between gap-2 text-xs text-theme-text"
    data-testid="hidden-connections-bar"
  >
    <span>
      {count}
      {count === 1 ? "connection is" : "connections are"} hidden from the graph
    </span>
    {#if canShow}
      <button
        type="button"
        class="touch-target shrink-0 font-bold underline underline-offset-2"
        onclick={onShowAll}
      >
        Show all connections
      </button>
    {/if}
  </div>
{/if}
