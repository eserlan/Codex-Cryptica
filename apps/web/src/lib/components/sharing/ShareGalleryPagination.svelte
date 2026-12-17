<script lang="ts">
  let {
    cursor,
    loadingMore,
    loadMoreError,
    onLoadMore,
  }: {
    cursor: string | null;
    loadingMore: boolean;
    loadMoreError: string;
    onLoadMore: () => void;
  } = $props();
</script>

{#if loadMoreError}
  <p
    role="alert"
    class="rounded-lg border border-theme-border bg-theme-surface px-4 py-3 text-sm text-theme-text"
  >
    {loadMoreError}
  </p>
{/if}

{#if cursor}
  <div class="flex justify-center pt-2">
    <button
      type="button"
      onclick={onLoadMore}
      disabled={loadingMore}
      class="inline-flex items-center gap-2 rounded-lg border border-theme-text bg-theme-surface px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-theme-text transition hover:bg-theme-bg disabled:cursor-not-allowed"
    >
      {#if loadingMore}
        <span
          class="icon-[lucide--loader-2] h-4 w-4 animate-spin"
          aria-hidden="true"
        ></span>
        Loading…
      {:else}
        Load more
      {/if}
    </button>
  </div>
{/if}
