<script lang="ts">
  /**
   * Artwork tab (docs/plans/admin-artwork-curation.mini-spec.md): proposals
   * built in the browser from live demand rows and the bundled catalogue,
   * review decisions kept in R2, and a studio for approved briefs.
   */
  import ArtworkProposalCard from "./ArtworkProposalCard.svelte";
  import ArtworkStudio from "./ArtworkStudio.svelte";
  import { parseCatalogue } from "@codex/adventure-artwork-engine";
  import {
    buildArtworkBacklog,
    readyArtworkCatalogue,
    type ArtProposal,
    type ArtworkBacklogReport,
    type CurationReviewState,
  } from "@codex/adventure-artwork-engine/curation";
  import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import type { ArtworkCurationService } from "#lib/services/admin/artwork-curation.js";

  let { service, token }: { service: ArtworkCurationService; token: string } =
    $props();

  const assets = parseCatalogue(seedArtwork);

  let rows = $state<unknown[]>([]);
  let truncated = $state(false);
  let reviews = $state<Record<string, CurationReviewState>>({});
  let reviewsDamaged = $state(false);
  let report = $state<ArtworkBacklogReport | null>(null);
  let loading = $state(false);
  let error = $state("");
  let savingKey = $state<string | null>(null);
  let minObservations = $state(5);
  let typeFilter = $state("");
  let genreFilter = $state("");
  let studio = $state<ArtProposal | null>(null);

  const failure = (cause: unknown, fallback: string) =>
    cause instanceof AdminConsoleError ? cause.message : fallback;

  async function rebuild() {
    const catalogue = await readyArtworkCatalogue(assets);
    if (catalogue.status !== "ready") {
      error = "The bundled catalogue is not usable.";
      return;
    }
    // The engine rejects anything but a positive whole number.
    if (!Number.isSafeInteger(minObservations) || minObservations < 1) {
      minObservations = 5;
    }
    report = buildArtworkBacklog(rows, assets, catalogue, {
      minObservations,
      limit: 100,
      reviews,
    });
  }

  async function load() {
    loading = true;
    error = "";
    try {
      const [demand, saved] = await Promise.all([
        service.demand(token),
        service.reviews(token),
      ]);
      rows = demand.items;
      truncated = demand.truncated;
      reviews = saved.reviews;
      reviewsDamaged = saved.damaged === true;
      await rebuild();
    } catch (cause) {
      error = failure(cause, "Could not load artwork demand.");
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void load();
  });

  async function setReview(
    key: string,
    state: CurationReviewState,
  ): Promise<boolean> {
    // One whole-map save at a time, so a failed save cannot roll back another.
    if (savingKey) return false;
    const previous = reviews;
    const next = { ...reviews };
    if (state === "pending") delete next[key];
    else next[key] = state;
    savingKey = key;
    error = "";
    reviews = next;
    try {
      reviews = (await service.saveReviews(token, next)).reviews;
      reviewsDamaged = false;
      await rebuild();
      return true;
    } catch (cause) {
      reviews = previous;
      error = failure(cause, "Could not save the review.");
      return false;
    } finally {
      savingKey = null;
    }
  }

  const proposals = $derived(
    (report?.proposals ?? []).filter(
      (proposal) =>
        (!typeFilter || proposal.type === typeFilter) &&
        (!genreFilter || proposal.genre === genreFilter),
    ),
  );
  const types = $derived([
    ...new Set((report?.proposals ?? []).map((p) => p.type)),
  ]);
  const genres = $derived([
    ...new Set((report?.proposals ?? []).map((p) => p.genre)),
  ]);
</script>

{#snippet filters()}
  <div class="flex flex-wrap items-end gap-3 text-xs">
    <label class="flex flex-col gap-1">
      Type
      <select
        bind:value={typeFilter}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        <option value="">All</option>
        {#each types as type (type)}
          <option value={type}>{type}</option>
        {/each}
      </select>
    </label>
    <label class="flex flex-col gap-1">
      Genre
      <select
        bind:value={genreFilter}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        <option value="">All</option>
        {#each genres as genre (genre)}
          <option value={genre}>{genre}</option>
        {/each}
      </select>
    </label>
    <label class="flex flex-col gap-1">
      Min. observations
      <input
        type="number"
        min="1"
        max="1000"
        bind:value={minObservations}
        onchange={() => void rebuild()}
        class="w-20 rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>
    <button
      type="button"
      disabled={loading}
      class="inline-flex items-center gap-1 rounded border border-theme-text px-2 py-1 hover:underline disabled:cursor-not-allowed disabled:border-dashed"
      onclick={() => void load()}
    >
      <span class="icon-[lucide--refresh-cw] h-3 w-3" aria-hidden="true"></span>
      Reload
    </button>
  </div>
{/snippet}

{#snippet summary(current: ArtworkBacklogReport)}
  <p class="mt-3 text-xs text-theme-text" data-testid="artwork-summary">
    {rows.length} demand rows · {current.summary.unmetObservations} unmet of
    {current.summary.eligibleObservations} observations ·
    {current.proposals.length} proposals · catalogue
    {current.catalogueVersion.slice(0, 12)} · matcher {current.matcherVersion}
  </p>
  {#if truncated}
    <p class="text-xs text-theme-text">
      Only the 5,000 most observed demand rows are included.
    </p>
  {/if}
  {#if reviewsDamaged}
    <p class="text-xs text-theme-text" role="status">
      The saved review file could not be read; reviews start empty and the next
      change replaces it.
    </p>
  {/if}
{/snippet}

<div class="mt-3" data-testid="artwork-curation">
  {@render filters()}
  {#if error}
    <p class="mt-3 text-theme-text" role="alert">{error}</p>
  {/if}
  {#if report}
    {@render summary(report)}
  {/if}
  {#if studio}
    {#key studio.key}
      <ArtworkStudio
        {service}
        {token}
        proposal={studio}
        catalogue={assets}
        onclose={() => (studio = null)}
      />
    {/key}
  {/if}
  {#if loading && !report}
    <p class="mt-4 text-theme-text">Loading…</p>
  {:else if report && proposals.length === 0}
    <p class="mt-4 text-theme-text">
      No proposals: the catalogue covers what has been asked for, or nothing has
      reached {minObservations} observations yet.
    </p>
  {/if}
  <ul class="mt-3 flex flex-col gap-2">
    {#each proposals as proposal (proposal.key)}
      <ArtworkProposalCard
        {proposal}
        saving={savingKey !== null}
        active={studio?.key === proposal.key}
        onreview={(state) => setReview(proposal.key, state)}
        onstudio={() => (studio = proposal)}
      />
    {/each}
  </ul>
</div>
