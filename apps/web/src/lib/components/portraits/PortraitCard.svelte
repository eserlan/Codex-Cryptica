<script lang="ts">
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { isNpcAncestryCue } from "@codex/adventure-artwork-engine/cues";
  import {
    formatGenreLabel,
    formatPortraitTitle,
    type AncestryCuePredicate,
  } from "./portrait-gallery";

  let {
    asset,
    onSelect,
    isAncestryCue = isNpcAncestryCue,
  }: {
    asset: ArtworkAsset;
    onSelect: (asset: ArtworkAsset) => void;
    isAncestryCue?: AncestryCuePredicate;
  } = $props();

  const title = $derived(formatPortraitTitle(asset, isAncestryCue));
  const primaryGenre = $derived(
    asset.genres[0] ? formatGenreLabel(asset.genres[0]) : "",
  );
</script>

<button
  type="button"
  data-testid="portrait-card"
  data-portrait-id={asset.id}
  aria-label={`Inspect portrait: ${title}`}
  onclick={() => onSelect(asset)}
  class="group flex w-full flex-col overflow-hidden rounded-2xl border border-theme-text/75 bg-theme-surface text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-theme-primary hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text cursor-pointer"
  style:background-image="var(--bg-texture-overlay)"
>
  <div class="relative w-full overflow-hidden bg-theme-bg/60">
    <img
      src={asset.variants.preview.url}
      alt={asset.alt}
      width={asset.variants.preview.width}
      height={asset.variants.preview.height}
      loading="lazy"
      decoding="async"
      class="block h-auto w-full transition-transform duration-300 group-hover:scale-[1.02]"
    />
    {#if primaryGenre}
      <span
        class="absolute left-2.5 top-2.5 rounded-full border border-theme-border bg-theme-bg/90 px-2.5 py-0.5 text-micro font-semibold text-theme-text backdrop-blur-xs"
      >
        {primaryGenre}
      </span>
    {/if}
  </div>

  <div class="flex flex-1 flex-col gap-1.5 p-3.5">
    <h2
      class="font-header text-sm font-bold text-theme-text group-hover:underline line-clamp-1"
    >
      {title}
    </h2>
    <p class="text-xs text-theme-text leading-relaxed line-clamp-2">
      {asset.alt}
    </p>
  </div>
</button>
