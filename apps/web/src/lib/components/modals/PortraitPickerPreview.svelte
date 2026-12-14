<script lang="ts">
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { isNpcAncestryCue } from "@codex/adventure-artwork-engine/cues";
  import {
    formatCueLabel,
    formatGenreLabel,
    formatPortraitTitle,
  } from "#lib/components/portraits/portrait-gallery.js";

  let { selectedAsset }: { selectedAsset: ArtworkAsset | null } = $props();
</script>

<aside
  aria-label="Selected portrait preview"
  class="flex shrink-0 flex-col gap-3 overflow-y-auto bg-theme-bg/40 p-4 md:w-80 lg:w-96"
>
  {#if selectedAsset}
    <img
      src={selectedAsset.variants.display.url}
      alt={selectedAsset.alt}
      class="max-h-52 w-full rounded-xl border border-theme-border bg-theme-bg object-contain md:max-h-72"
    />
    <div class="space-y-1.5">
      <h3 class="font-header text-base font-bold text-theme-text">
        {formatPortraitTitle(selectedAsset, isNpcAncestryCue)}
      </h3>
      <p class="text-xs leading-relaxed text-theme-text">
        {selectedAsset.alt}
      </p>
      <div class="flex flex-wrap gap-1.5 pt-1">
        {#each selectedAsset.genres as genre (genre)}
          <span
            class="rounded-full border border-theme-border bg-theme-surface px-2 py-0.5 text-micro font-medium text-theme-text"
          >
            {formatGenreLabel(genre)}
          </span>
        {/each}
        {#each selectedAsset.primaryCues as cue (cue)}
          <span
            class="rounded-full border border-theme-border bg-theme-bg px-2 py-0.5 text-micro text-theme-text"
          >
            {formatCueLabel(cue)}
          </span>
        {/each}
      </div>
      <p class="pt-1 text-micro text-theme-text">
        {selectedAsset.provenance.attribution}
      </p>
    </div>
  {:else}
    <p class="my-auto text-center text-xs text-theme-text">
      Select a portrait to preview it before saving to your vault.
    </p>
  {/if}
</aside>
