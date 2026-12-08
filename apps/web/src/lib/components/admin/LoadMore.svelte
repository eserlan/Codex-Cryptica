<script lang="ts">
  /** Paging footer shared by the reports inbox and the audit log. */
  let {
    loading,
    hasMore,
    onmore,
  }: { loading: boolean; hasMore: boolean; onmore: () => void } = $props();
</script>

{#if loading}
  <p class="mt-2 text-theme-text">Loading…</p>
{:else if hasMore}
  <button type="button" class="mt-2 text-theme-text underline" onclick={onmore}>
    Load more
  </button>
{/if}
