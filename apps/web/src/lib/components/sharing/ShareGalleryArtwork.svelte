<script lang="ts">
  import {
    DEFAULT_SHARE_PORTRAIT_HEIGHT,
    DEFAULT_SHARE_PORTRAIT_WIDTH,
    isAllowedLegacyShareImageUrl,
    isAllowedPortraitAssetUrl,
    type PublicShareGalleryItem,
    type WorldThemeId,
  } from "schema";
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { resolveEntitySilhouette } from "@codex/adventure-artwork-engine/silhouettes";
  import LibraryPicture from "#lib/components/ui/LibraryPicture.svelte";
  import SilhouetteGlyph from "#lib/components/ui/SilhouetteGlyph.svelte";
  import { lightboxStore } from "#lib/stores/ui/lightbox.svelte.js";

  let {
    item,
    resolvedThemeId,
  }: {
    item: PublicShareGalleryItem;
    resolvedThemeId: WorldThemeId;
  } = $props();

  let portraitLoadFailed = $state(false);
  let libraryAsset = $state.raw<ArtworkAsset | undefined>();

  $effect(() => {
    void item.shareId;
    void item.metadata.illustrationId;
    portraitLoadFailed = false;
    libraryAsset = undefined;
  });

  const portraitUrl = $derived(
    isAllowedPortraitAssetUrl(item.metadata.portraitUrl)
      ? item.metadata.portraitUrl
      : undefined,
  );
  const imageUrl = $derived(
    isAllowedLegacyShareImageUrl(item.metadata.imageUrl)
      ? item.metadata.imageUrl
      : undefined,
  );
  const portraitAlt = $derived(item.metadata.portraitAlt?.trim() || item.title);
  const libraryDisplayUrl = $derived(
    libraryAsset
      ? libraryAsset.variants.display.url || libraryAsset.variants.preview.url
      : undefined,
  );
  const libraryAlt = $derived(libraryAsset?.alt.trim() || portraitAlt);
  const silhouette = $derived(
    resolveEntitySilhouette(
      {
        silhouette: item.metadata.silhouette,
        type: item.generatorId,
        title: item.title,
        labels: item.metadata.labels,
      },
      { worldTheme: resolvedThemeId },
    ),
  );

  function openLightbox(
    event: MouseEvent & { currentTarget: HTMLButtonElement },
    url: string,
    alt: string,
  ) {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    lightboxStore.open(url, alt, {
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    });
  }
</script>

<div
  class="pointer-events-none relative aspect-[16/10] w-full overflow-hidden border-b border-theme-border bg-theme-bg/60"
>
  {#if portraitUrl && !portraitLoadFailed}
    <button
      type="button"
      onclick={(event) => openLightbox(event, portraitUrl, portraitAlt)}
      aria-label={`View ${portraitAlt} full size`}
      class="group pointer-events-auto relative z-10 block h-full w-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-text"
    >
      <img
        src={portraitUrl}
        alt={portraitAlt}
        width={item.metadata.imageWidth ?? DEFAULT_SHARE_PORTRAIT_WIDTH}
        height={item.metadata.imageHeight ?? DEFAULT_SHARE_PORTRAIT_HEIGHT}
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
        class="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
        onerror={() => (portraitLoadFailed = true)}
      />
      <span
        aria-hidden="true"
        class="pointer-events-none absolute right-2 bottom-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white opacity-0 shadow-sm backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        <span class="icon-[lucide--maximize-2] h-3.5 w-3.5"></span>
      </span>
    </button>
  {:else if !portraitLoadFailed && item.metadata.illustrationId}
    <LibraryPicture
      mode="illustrations-first"
      theme={resolvedThemeId}
      subject={{
        illustrationId: item.metadata.illustrationId,
        type: item.generatorId,
        title: item.title,
        labels: item.metadata.labels,
      }}
      onAssetChange={(asset) => (libraryAsset = asset)}
    />
    {#if libraryDisplayUrl}
      <button
        type="button"
        onclick={(event) => openLightbox(event, libraryDisplayUrl, libraryAlt)}
        aria-label={`View ${libraryAlt} full size`}
        class="group pointer-events-auto absolute inset-0 z-10 cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-text"
      >
        <span
          aria-hidden="true"
          class="pointer-events-none absolute right-2 bottom-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white opacity-0 shadow-sm backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          <span class="icon-[lucide--maximize-2] h-3.5 w-3.5"></span>
        </span>
      </button>
    {/if}
  {:else if imageUrl && !portraitLoadFailed}
    <button
      type="button"
      onclick={(event) => openLightbox(event, imageUrl, portraitAlt)}
      aria-label={`View ${portraitAlt} full size`}
      class="group pointer-events-auto relative z-10 block h-full w-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-text"
    >
      <img
        src={imageUrl}
        alt=""
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
        class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
        onerror={() => (portraitLoadFailed = true)}
      />
      <span
        aria-hidden="true"
        class="pointer-events-none absolute right-2 bottom-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white opacity-0 shadow-sm backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        <span class="icon-[lucide--maximize-2] h-3.5 w-3.5"></span>
      </span>
    </button>
  {:else if silhouette}
    <div
      class="flex h-full w-full items-center justify-center p-6 text-theme-text"
    >
      <div class="h-16 w-16">
        <SilhouetteGlyph {silhouette} />
      </div>
    </div>
  {:else}
    <div class="flex h-full w-full items-center justify-center text-theme-text">
      <span class="icon-[lucide--sparkles] h-8 w-8" aria-hidden="true"></span>
    </div>
  {/if}
</div>
