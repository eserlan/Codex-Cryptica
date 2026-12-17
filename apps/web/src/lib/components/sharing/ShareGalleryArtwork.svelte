<script lang="ts">
  import {
    DEFAULT_SHARE_PORTRAIT_HEIGHT,
    DEFAULT_SHARE_PORTRAIT_WIDTH,
    isAllowedLegacyShareImageUrl,
    isAllowedPortraitAssetUrl,
    type PublicShareGalleryItem,
    type WorldThemeId,
  } from "schema";
  import { resolveEntitySilhouette } from "@codex/adventure-artwork-engine/silhouettes";
  import LibraryPicture from "#lib/components/ui/LibraryPicture.svelte";
  import SilhouetteGlyph from "#lib/components/ui/SilhouetteGlyph.svelte";

  let {
    item,
    resolvedThemeId,
  }: {
    item: PublicShareGalleryItem;
    resolvedThemeId: WorldThemeId;
  } = $props();

  let portraitLoadFailed = $state(false);

  $effect(() => {
    void item.shareId;
    portraitLoadFailed = false;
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
</script>

<div
  class="pointer-events-none relative aspect-[16/10] w-full overflow-hidden border-b border-theme-border bg-theme-bg/60"
>
  {#if portraitUrl && !portraitLoadFailed}
    <img
      src={portraitUrl}
      alt={portraitAlt}
      width={item.metadata.imageWidth ?? DEFAULT_SHARE_PORTRAIT_WIDTH}
      height={item.metadata.imageHeight ?? DEFAULT_SHARE_PORTRAIT_HEIGHT}
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      class="h-full w-full object-cover object-top"
      onerror={() => (portraitLoadFailed = true)}
    />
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
    />
  {:else if imageUrl && !portraitLoadFailed}
    <img
      src={imageUrl}
      alt=""
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      class="h-full w-full object-cover"
      onerror={() => (portraitLoadFailed = true)}
    />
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
