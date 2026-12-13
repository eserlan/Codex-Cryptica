<script lang="ts">
  /**
   * Retagging catalogue assets in the draft (#5884). Only tags change here:
   * images, alt text and review stay in code.
   */
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { compileArtworkVocabulary } from "@codex/adventure-artwork-engine/vocabulary";
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import { assetTypesAndGenres } from "#lib/services/admin/artwork-vocabulary-labels.js";
  import ArtworkAssetTags from "./ArtworkAssetTags.svelte";
  import ArtworkBulkTag from "./ArtworkBulkTag.svelte";
  import LabeledSelect from "./LabeledSelect.svelte";

  let {
    service,
    token,
    draft,
    assets,
    reviewer,
    onchanged,
    bulkWord = "",
  }: {
    service: ArtworkVocabularyService;
    token: string;
    draft: VocabularyDraft;
    assets: readonly ArtworkAsset[];
    reviewer: string;
    onchanged: () => void | Promise<void>;
    /** A word to tag several assets with, chosen from the words list. */
    bulkWord?: string;
  } = $props();

  const PAGE_SIZE = 60;

  let type = $state("");
  let genre = $state("");
  let search = $state("");
  let selectedId = $state<string | null>(null);
  let visibleCount = $state(PAGE_SIZE);

  const vocabulary = $derived.by(() => {
    try {
      return compileArtworkVocabulary(draft.document);
    } catch {
      return null;
    }
  });
  const facets = $derived(assetTypesAndGenres(assets));
  const filtered = $derived(
    assets.filter(
      (a) =>
        (!type || a.type === type) &&
        (!genre || (a.genres as readonly string[]).includes(genre)) &&
        (!search || a.id.includes(search.toLowerCase())),
    ),
  );
  const shown = $derived(filtered.slice(0, visibleCount));

  $effect(() => {
    void type;
    void genre;
    void search;
    visibleCount = PAGE_SIZE;
  });
  const selected = $derived(assets.find((a) => a.id === selectedId));
  const overrideOf = (asset: ArtworkAsset) =>
    draft.tags.find(
      (t) => t.assetId === asset.id && t.version === asset.version,
    );
</script>

<div data-testid="tag-editor" class="flex flex-col gap-4 text-xs">
  <div class="flex flex-wrap items-end gap-2">
    <LabeledSelect
      label="Type"
      bind:value={type}
      options={facets.types}
      placeholder="All"
    />
    <LabeledSelect
      label="Genre"
      bind:value={genre}
      options={facets.genres}
      placeholder="All"
    />
    <label class="flex flex-col gap-1"
      >Find asset
      <input
        bind:value={search}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>
  </div>

  <ul class="flex max-h-48 flex-col overflow-y-auto" aria-label="Assets">
    {#each shown as asset (asset.id)}
      <li>
        <button
          type="button"
          class="flex w-full items-center gap-2 py-1 text-left hover:underline"
          aria-pressed={selectedId === asset.id}
          onclick={() => (selectedId = asset.id)}
        >
          <img
            src={asset.variants.preview.url}
            alt=""
            class="h-8 w-6 rounded object-cover"
          />
          {asset.id}
          {#if overrideOf(asset)}<span>(retagged)</span>{/if}
        </button>
      </li>
    {/each}
  </ul>

  {#if filtered.length > PAGE_SIZE}
    <div class="flex flex-wrap items-center gap-2 text-xs text-theme-text">
      <span data-testid="tag-editor-count">
        Showing {shown.length} of {filtered.length} assets
      </span>
      {#if filtered.length > visibleCount}
        <button
          type="button"
          class="rounded border border-theme-text px-2 py-1 hover:underline"
          onclick={() => (visibleCount += PAGE_SIZE)}
        >
          Show more
        </button>
      {/if}
    </div>
  {/if}

  {#if !vocabulary}
    <p role="alert">The draft vocabulary could not be read.</p>
  {:else if selected}
    {#key `${selected.id}:${overrideOf(selected)?.revision ?? 0}:${draft.draftRevision}`}
      <ArtworkAssetTags
        {service}
        {token}
        asset={selected}
        override={overrideOf(selected)}
        {vocabulary}
        {reviewer}
        {onchanged}
      />
    {/key}
  {/if}

  <ArtworkBulkTag
    {service}
    {token}
    {draft}
    {assets}
    {reviewer}
    {onchanged}
    initialWord={bulkWord}
  />
</div>
