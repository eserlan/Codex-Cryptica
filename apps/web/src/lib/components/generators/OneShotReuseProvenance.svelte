<script lang="ts">
  let {
    rows,
  }: {
    rows: ReadonlyArray<{
      sourceId: string;
      title: string;
      entityType: string;
    }>;
  } = $props();
</script>

{#if rows.length > 0}
  <fieldset class="flex flex-col gap-2" data-testid="one-shot-reuse-provenance">
    <legend class="text-helper font-bold text-chrome-muted">
      Matched from previous save
    </legend>
    {#each rows as row (row.sourceId)}
      <div
        class="flex flex-wrap items-center justify-between gap-2 rounded border border-chrome-border/60 bg-chrome-surface/60 px-3 py-2"
      >
        <span class="text-xs text-chrome-text">
          <strong>{row.title}</strong>
          <span class="text-chrome-muted">({row.entityType})</span>
        </span>
        <span
          class="inline-flex items-center gap-1 rounded border border-chrome-muted bg-chrome-bg px-2 py-0.5 text-helper font-semibold text-chrome-text"
        >
          <span aria-hidden="true" class="icon-[lucide--link-2] h-3.5 w-3.5"
          ></span>
          Reusing existing
        </span>
      </div>
    {/each}
  </fieldset>
{/if}
