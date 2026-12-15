<script lang="ts">
  /**
   * Tab 1: Missing Gaps inbox (#5977). Lists open/resolved/ignored public
   * generator gaps sorted by hits descending, with 1-click Studio handoff.
   */
  import {
    ARTWORK_GAP_TYPES,
    ARTWORK_GENRES,
    GAP_ENVIRONMENTS,
    GAP_OUTCOMES,
    GAP_STATUSES,
    type ArtworkCatalogueGenre,
    type ArtworkGapType,
    type GapEnvironment,
    type GapOutcome,
    type GapStatus,
  } from "@codex/adventure-artwork-engine/gaps-contract";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import type {
    ArtworkGapRow,
    ArtworkGapsService,
  } from "#lib/services/admin/artwork-gaps.js";
  import ArtworkGapRowCard from "./ArtworkGapRow.svelte";

  let {
    gapsService,
    token,
    reviewer,
    items,
    totals,
    loading = false,
    onopenstudio,
    onrefresh,
  }: {
    gapsService: ArtworkGapsService;
    token: string;
    reviewer: string;
    items: readonly ArtworkGapRow[];
    totals: { openCount: number; openHits: number };
    loading?: boolean;
    onopenstudio: (gap: ArtworkGapRow) => void;
    onrefresh: (filters: {
      status: GapStatus | "all";
      type: ArtworkGapType | "";
      genre: ArtworkCatalogueGenre | "";
      outcome: GapOutcome | "";
      environment: GapEnvironment | "";
      q: string;
    }) => Promise<void>;
  } = $props();

  let status = $state<GapStatus | "all">("open");
  let type = $state<ArtworkGapType | "">("");
  let genre = $state<ArtworkCatalogueGenre | "">("");
  let outcome = $state<GapOutcome | "">("");
  let environment = $state<GapEnvironment | "">("");
  let q = $state("");
  let busyKey = $state<string | null>(null);
  let actionError = $state("");

  function currentFilters() {
    return { status, type, genre, outcome, environment, q };
  }

  async function applyFilters() {
    actionError = "";
    await onrefresh(currentFilters());
  }

  async function updateStatus(gap: ArtworkGapRow, nextStatus: GapStatus) {
    if (busyKey) return;
    busyKey = gap.gapKey;
    actionError = "";
    try {
      await gapsService.setStatus(token, gap.gapKey, nextStatus, reviewer);
      await onrefresh(currentFilters());
    } catch (cause) {
      actionError =
        cause instanceof AdminConsoleError
          ? cause.message
          : "Could not update gap status.";
    } finally {
      busyKey = null;
    }
  }
</script>

<section class="mt-4 flex flex-col gap-3" data-testid="artwork-gaps-view">
  <div
    class="flex flex-wrap items-end gap-2 rounded border border-theme-border bg-theme-surface p-3 text-xs"
  >
    <label class="flex flex-col gap-1">
      <span>Status</span>
      <select
        bind:value={status}
        onchange={() => void applyFilters()}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        {#each GAP_STATUSES as s (s)}
          <option value={s}>{s}</option>
        {/each}
        <option value="all">all</option>
      </select>
    </label>

    <label class="flex flex-col gap-1">
      <span>Type</span>
      <select
        bind:value={type}
        onchange={() => void applyFilters()}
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
        bind:value={genre}
        onchange={() => void applyFilters()}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        <option value="">all</option>
        {#each ARTWORK_GENRES as g (g)}
          <option value={g}>{g}</option>
        {/each}
      </select>
    </label>

    <label class="flex flex-col gap-1">
      <span>Outcome</span>
      <select
        bind:value={outcome}
        onchange={() => void applyFilters()}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        <option value="">all</option>
        {#each GAP_OUTCOMES as o (o)}
          <option value={o}>{o}</option>
        {/each}
      </select>
    </label>

    <label class="flex flex-col gap-1">
      <span>Env</span>
      <select
        bind:value={environment}
        onchange={() => void applyFilters()}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        <option value="">all</option>
        {#each GAP_ENVIRONMENTS as envName (envName)}
          <option value={envName}>{envName}</option>
        {/each}
      </select>
    </label>

    <label class="flex min-w-40 flex-1 flex-col gap-1">
      <span>Search cues</span>
      <input
        type="search"
        bind:value={q}
        placeholder="e.g. farmer"
        onkeydown={(event) => {
          if (event.key === "Enter") void applyFilters();
        }}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>

    <button
      type="button"
      disabled={loading}
      onclick={() => void applyFilters()}
      class="inline-flex items-center gap-1 rounded border border-theme-text px-3 py-1 font-bold text-theme-text hover:underline disabled:cursor-not-allowed"
    >
      <span class="icon-[lucide--refresh-cw] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Refresh
    </button>
  </div>

  <p class="text-xs text-theme-text" data-testid="gaps-summary">
    {totals.openCount} open gaps · {totals.openHits} open hits · showing {items.length}
  </p>

  {#if actionError}
    <p
      class="rounded border border-theme-danger bg-theme-bg px-3 py-2 text-xs font-medium text-theme-text"
      role="alert"
    >
      {actionError}
    </p>
  {/if}

  {#if loading && items.length === 0}
    <p class="text-xs text-theme-text">Loading gaps…</p>
  {:else if items.length === 0}
    <p class="rounded border border-theme-border p-4 text-xs text-theme-text">
      No gaps match the current filters.
    </p>
  {:else}
    <ul class="flex flex-col gap-2" data-testid="gaps-list">
      {#each items as gap (gap.gapKey)}
        <ArtworkGapRowCard
          {gap}
          busy={busyKey === gap.gapKey}
          {onopenstudio}
          onstatus={(target, next) => void updateStatus(target, next)}
        />
      {/each}
    </ul>
  {/if}
</section>
