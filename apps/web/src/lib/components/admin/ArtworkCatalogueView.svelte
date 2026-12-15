<script lang="ts">
  /**
   * Tab 3: Catalogue Assets manager (#5977). Search, filter, edit tags,
   * withdraw/reinstate, delete, or clone into Studio.
   */
  import {
    ARTWORK_GAP_TYPES,
    ARTWORK_GENRES,
    type ArtworkCatalogueGenre,
    type ArtworkGapType,
    type OpenCatalogueAsset,
  } from "@codex/adventure-artwork-engine/gaps-contract";
  import {
    filterCatalogueRows,
    type ArtworkCatalogueService,
    type CatalogueAssetRow,
  } from "#lib/services/admin/artwork-catalogue.js";
  import ArtworkCatalogueRow from "./ArtworkCatalogueRow.svelte";

  const PAGE_SIZE = 50;

  let {
    catalogueService,
    token,
    reviewer,
    items,
    loading = false,
    onrefresh,
    onclone,
  }: {
    catalogueService: ArtworkCatalogueService;
    token: string;
    reviewer: string;
    items: readonly CatalogueAssetRow[];
    loading?: boolean;
    onrefresh: () => Promise<void>;
    onclone: (asset: OpenCatalogueAsset) => void;
  } = $props();

  let query = $state("");
  let typeFilter = $state<ArtworkGapType | "">("");
  let genreFilter = $state<ArtworkCatalogueGenre | "">("");
  let statusFilter = $state<"all" | "active" | "withdrawn">("all");
  let visibleLimit = $state(PAGE_SIZE);

  const filtered = $derived(
    filterCatalogueRows(items, {
      query,
      type: typeFilter,
      genre: genreFilter,
      status: statusFilter,
    }),
  );

  const visibleItems = $derived(filtered.slice(0, visibleLimit));
</script>

<section class="mt-4 flex flex-col gap-3" data-testid="artwork-catalogue-view">
  <div
    class="flex flex-wrap items-end gap-2 rounded border border-theme-border bg-theme-surface p-3 text-xs"
  >
    <label class="flex min-w-44 flex-1 flex-col gap-1">
      <span>Search ID, alt, or cues</span>
      <input
        type="search"
        bind:value={query}
        placeholder="e.g. farmer, npc-fantasy"
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>

    <label class="flex flex-col gap-1">
      <span>Type</span>
      <select
        bind:value={typeFilter}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        <option value="">all</option>
        {#each ARTWORK_GAP_TYPES as t (t)}
          <option value={t}>{t}</option>
        {/each}
      </select>
    </label>

    <label class="flex flex-col gap-1">
      <span>Genre</span>
      <select
        bind:value={genreFilter}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        <option value="">all</option>
        {#each ARTWORK_GENRES as g (g)}
          <option value={g}>{g}</option>
        {/each}
      </select>
    </label>

    <label class="flex flex-col gap-1">
      <span>Status</span>
      <select
        bind:value={statusFilter}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        <option value="all">all</option>
        <option value="active">active</option>
        <option value="withdrawn">withdrawn</option>
      </select>
    </label>

    <button
      type="button"
      disabled={loading}
      onclick={() => void onrefresh()}
      class="inline-flex items-center gap-1 rounded border border-theme-text px-3 py-1 font-bold text-theme-text hover:underline disabled:cursor-not-allowed"
    >
      <span class="icon-[lucide--refresh-cw] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Refresh Catalogue
    </button>
  </div>

  <p class="text-xs text-theme-text" data-testid="catalogue-summary">
    Showing {visibleItems.length} of {filtered.length} matching assets ({items.length}
    total)
  </p>

  {#if loading && items.length === 0}
    <p class="text-xs text-theme-text">Loading catalogue…</p>
  {:else if filtered.length === 0}
    <p class="rounded border border-theme-border p-4 text-xs text-theme-text">
      No catalogue assets match your search.
    </p>
  {:else}
    <ul class="flex flex-col gap-2" data-testid="catalogue-list">
      {#each visibleItems as row (row.assetId)}
        <ArtworkCatalogueRow
          {row}
          {catalogueService}
          {token}
          {reviewer}
          onchanged={onrefresh}
          {onclone}
        />
      {/each}
    </ul>

    {#if filtered.length > visibleLimit}
      <button
        type="button"
        onclick={() => (visibleLimit += PAGE_SIZE)}
        class="self-start rounded border border-theme-text px-3 py-1 text-xs font-bold text-theme-text hover:underline"
      >
        Show more ({filtered.length - visibleLimit} remaining)
      </button>
    {/if}
  {/if}
</section>
