<script lang="ts">
  /** Inline editor for an existing catalogue asset's alt text, genres, and focal crop. */
  import { untrack } from "svelte";
  import {
    ARTWORK_GENRES,
    type ArtworkAsset,
  } from "@codex/adventure-artwork-engine";
  import { parseFocalCrop } from "#lib/services/admin/artwork-vocabulary-labels.js";
  import type { VocabularyAssetRow } from "#lib/services/admin/artwork-vocabulary.js";

  let {
    row,
    disabled,
    onvalidationerror,
    onsave,
    oncancel,
  }: {
    row: VocabularyAssetRow;
    disabled: boolean;
    onvalidationerror: (message: string) => void;
    onsave: (asset: ArtworkAsset) => Promise<void>;
    oncancel: () => void;
  } = $props();

  const initialAsset = untrack(() => row.asset);
  let editAlt = $state(initialAsset.alt);
  let editGenres = $state<string[]>([...initialAsset.genres]);
  let editCropX = $state(initialAsset.crop ? String(initialAsset.crop.x) : "");
  let editCropY = $state(initialAsset.crop ? String(initialAsset.crop.y) : "");

  function toggleGenre(genre: string) {
    editGenres = editGenres.includes(genre)
      ? editGenres.filter((g) => g !== genre)
      : [...editGenres, genre];
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const alt = editAlt.trim();
    if (!alt) {
      onvalidationerror("Alt text cannot be empty.");
      return;
    }
    if (editGenres.length === 0) {
      onvalidationerror("Select at least one genre.");
      return;
    }
    const parsedCrop = parseFocalCrop(editCropX, editCropY);
    if (parsedCrop.error) {
      onvalidationerror(parsedCrop.error);
      return;
    }
    const { crop: _prevCrop, ...rest } = row.asset;
    await onsave({
      ...rest,
      alt,
      genres: [...editGenres] as ArtworkAsset["genres"],
      ...(parsedCrop.crop ? { crop: parsedCrop.crop } : {}),
    });
  }
</script>

<form
  class="flex flex-col gap-2 rounded border border-theme-border bg-theme-bg/60 p-2"
  data-testid="edit-asset-form"
  onsubmit={(event) => void submit(event)}
>
  <label class="flex flex-col gap-1">
    <span class="font-semibold">Alt text</span>
    <input
      type="text"
      bind:value={editAlt}
      class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
    />
  </label>
  <div class="flex flex-col gap-1">
    <span class="font-semibold">Genres</span>
    <div class="flex flex-wrap gap-2">
      {#each ARTWORK_GENRES as genre (genre)}
        <label class="inline-flex items-center gap-1">
          <input
            type="checkbox"
            checked={editGenres.includes(genre)}
            onchange={() => toggleGenre(genre)}
          />
          <span>{genre}</span>
        </label>
      {/each}
    </div>
  </div>
  <div class="flex flex-wrap items-center gap-2">
    <label class="flex items-center gap-1">
      <span>Crop X</span>
      <input
        type="number"
        min="0"
        max="1"
        step="0.05"
        bind:value={editCropX}
        class="w-20 rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>
    <label class="flex items-center gap-1">
      <span>Crop Y</span>
      <input
        type="number"
        min="0"
        max="1"
        step="0.05"
        bind:value={editCropY}
        class="w-20 rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>
    <div class="ml-auto flex items-center gap-2">
      <button
        type="submit"
        class="rounded border border-theme-text px-2 py-1 font-semibold hover:underline disabled:opacity-50"
        {disabled}
      >
        Save
      </button>
      <button
        type="button"
        class="rounded border border-theme-text px-2 py-1 hover:underline"
        onclick={oncancel}
      >
        Cancel
      </button>
    </div>
  </div>
</form>
