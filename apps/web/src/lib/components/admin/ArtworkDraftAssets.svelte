<script lang="ts">
  /**
   * Editable catalogue assets in the draft. When `seedImported` is active, this
   * holds the full D1 catalogue (`seed` and `studio` assets) that the next
   * release ships in `document.catalogue`.
   */
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import {
    assetTypesAndGenres,
    matchesDraftAssetFilter,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";
  import type {
    ArtworkVocabularyService,
    VocabularyAssetRow,
    VocabularyDraft,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import ArtworkDraftAssetFilters from "./ArtworkDraftAssetFilters.svelte";
  import ArtworkDraftAssetRow from "./ArtworkDraftAssetRow.svelte";

  const PAGE_SIZE = 24;

  let {
    service,
    token,
    draft,
    reviewer,
    onchanged,
  }: {
    service: ArtworkVocabularyService;
    token: string;
    draft: VocabularyDraft;
    reviewer: string;
    onchanged: () => void | Promise<void>;
  } = $props();

  let busy = $state<string | null>(null);
  let error = $state("");
  let query = $state("");
  let typeFilter = $state("");
  let genreFilter = $state("");
  let sourceFilter = $state<"" | "seed" | "studio">("");
  let statusFilter = $state<"" | "active" | "withdrawn">("");
  let page = $state(0);
  let editingId = $state<string | null>(null);
  let confirmRemoveId = $state<string | null>(null);

  const rows = $derived(draft.assets ?? []);
  const filterMeta = $derived(
    assetTypesAndGenres(rows.map((row) => row.asset)),
  );
  const hasSourceColumn = $derived(
    Boolean(draft.seedImported) || rows.some((row) => Boolean(row.source)),
  );
  const filtered = $derived(
    rows.filter((row) =>
      matchesDraftAssetFilter(row, {
        query,
        type: typeFilter,
        genre: genreFilter,
        source: sourceFilter,
        status: statusFilter,
      }),
    ),
  );
  const totalPages = $derived(
    Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)),
  );
  const safePage = $derived(Math.min(page, totalPages - 1));
  const paged = $derived(
    filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE),
  );
  const canWrite = $derived(busy === null && Boolean(reviewer.trim()));
  const reviewerHint = $derived(
    reviewer.trim() ? undefined : "Enter your reviewer name",
  );
  const introText = $derived(
    draft.seedImported
      ? "The full catalogue lives in D1. Edits, withdrawals and removals go into the next published release without redeploying the Worker."
      : "Artwork published from the studio joins the catalogue with the next release. Removing it here leaves the images in place and only affects releases published afterwards.",
  );
  const emptyText = $derived(
    draft.seedImported
      ? "No catalogue artwork in this draft."
      : "No new artwork in this draft.",
  );

  async function runAction(
    assetId: string,
    fallback: string,
    work: () => Promise<unknown>,
  ) {
    if (busy) return;
    busy = assetId;
    error = "";
    try {
      await work();
      await onchanged();
    } catch (cause) {
      error = cause instanceof AdminConsoleError ? cause.message : fallback;
    } finally {
      busy = null;
    }
  }

  function saveAsset(row: VocabularyAssetRow, nextAsset: ArtworkAsset) {
    return runAction(row.assetId, "Could not update the artwork.", async () => {
      await service.updateAsset(token, nextAsset, {
        reviewer,
        expectedRevision: row.revision,
      });
      editingId = null;
    });
  }

  function toggleWithdraw(row: VocabularyAssetRow) {
    confirmRemoveId = null;
    const isWithdrawn = Boolean(row.asset.withdrawn);
    const input = { reviewer, expectedRevision: row.revision };
    return runAction(
      row.assetId,
      isWithdrawn
        ? "Could not reinstate the artwork."
        : "Could not withdraw the artwork.",
      () =>
        isWithdrawn
          ? service.reinstateAsset(token, row.assetId, input)
          : service.withdrawAsset(token, row.assetId, input),
    );
  }

  function toggleEdit(row: VocabularyAssetRow) {
    error = "";
    confirmRemoveId = null;
    editingId = editingId === row.assetId ? null : row.assetId;
  }

  function remove(row: VocabularyAssetRow) {
    if (row.source === "seed" && confirmRemoveId !== row.assetId) {
      confirmRemoveId = row.assetId;
      return;
    }
    confirmRemoveId = null;
    return runAction(row.assetId, "Could not remove the artwork.", () =>
      service.removeAsset(token, row.assetId, {
        reviewer,
        expectedRevision: row.revision,
      }),
    );
  }
</script>

<section class="flex flex-col gap-2" data-testid="draft-assets">
  <p>{introText}</p>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if rows.length === 0}
    <p>{emptyText}</p>
  {/if}
  {#if rows.length > 0}
    <ArtworkDraftAssetFilters
      bind:query
      bind:typeFilter
      bind:genreFilter
      bind:sourceFilter
      bind:statusFilter
      types={filterMeta.types}
      genres={filterMeta.genres}
      {hasSourceColumn}
      onresetpage={() => (page = 0)}
    />
  {/if}
  {#if rows.length > 0 && filtered.length === 0}
    <p>No catalogue assets match the active filters.</p>
  {/if}
  {#if filtered.length > 0}
    <ul class="flex flex-col gap-2">
      {#each paged as row (row.assetId)}
        <ArtworkDraftAssetRow
          {row}
          editing={editingId === row.assetId}
          confirmingRemove={confirmRemoveId === row.assetId}
          busy={busy === row.assetId}
          {canWrite}
          {reviewerHint}
          ontoggleedit={() => toggleEdit(row)}
          ontogglewithdraw={() => void toggleWithdraw(row)}
          onremove={() => void remove(row)}
          oncancelremove={() => (confirmRemoveId = null)}
          onsave={(nextAsset) => saveAsset(row, nextAsset)}
          onvalidationerror={(message) => (error = message)}
        />
      {/each}
    </ul>
  {/if}
  {#if totalPages > 1}
    <div class="flex items-center justify-between pt-1">
      <span>
        Page {safePage + 1} of {totalPages} ({filtered.length} matching)
      </span>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="rounded border border-theme-text px-2 py-1 disabled:opacity-50"
          disabled={safePage <= 0}
          onclick={() => (page = Math.max(0, safePage - 1))}
        >
          Previous
        </button>
        <button
          type="button"
          class="rounded border border-theme-text px-2 py-1 disabled:opacity-50"
          disabled={safePage >= totalPages - 1}
          onclick={() => (page = Math.min(totalPages - 1, safePage + 1))}
        >
          Next
        </button>
      </div>
    </div>
  {/if}
</section>
