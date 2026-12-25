<script lang="ts">
  import {
    DEFAULT_SHARE_PORTRAIT_HEIGHT,
    DEFAULT_SHARE_PORTRAIT_WIDTH,
    isAllowedPortraitAssetUrl,
    type GeneratorShare,
    type SilhouetteDefinition,
  } from "schema";
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { resolveShareThemeId } from "#lib/components/seo/generator-page-identity.js";
  import LibraryPicture from "#lib/components/ui/LibraryPicture.svelte";
  import SilhouetteGlyph from "#lib/components/ui/SilhouetteGlyph.svelte";
  import { lightboxStore } from "#lib/stores/ui/lightbox.svelte.js";

  let {
    share,
    portraitAlt,
    silhouette,
    hidden = false,
  }: {
    share: GeneratorShare;
    portraitAlt: string;
    silhouette: SilhouetteDefinition | null;
    /** Set while an adventure cover banner stands in for the thumbnail. */
    hidden?: boolean;
  } = $props();

  let portraitLoadFailed = $state(false);
  let libraryAsset = $state.raw<ArtworkAsset | undefined>();

  $effect(() => {
    void share.shareId;
    void share.metadata.illustrationId;
    portraitLoadFailed = false;
    libraryAsset = undefined;
  });

  const portraitUrl = $derived(
    isAllowedPortraitAssetUrl(share.metadata.portraitUrl)
      ? share.metadata.portraitUrl
      : undefined,
  );
  const resolvedThemeId = $derived(
    resolveShareThemeId(share.metadata.theme) ?? "workspace",
  );
  const libraryDisplayUrl = $derived(
    libraryAsset
      ? libraryAsset.variants.display.url || libraryAsset.variants.preview.url
      : undefined,
  );
  const libraryAlt = $derived(libraryAsset?.alt.trim() || portraitAlt);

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

{#if hidden}
  <!-- The adventure banner is shown instead. -->
{:else if portraitUrl && !portraitLoadFailed}
  <figure
    class="w-24 aspect-[3/4] shrink-0 overflow-hidden rounded-2xl border border-theme-border bg-theme-surface shadow-sm sm:w-32"
    title={`AI illustration · ${portraitAlt}`}
  >
    <button
      type="button"
      onclick={(event) => openLightbox(event, portraitUrl, portraitAlt)}
      aria-label={`View ${portraitAlt} full size`}
      class="group relative block h-full w-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-text"
    >
      <img
        src={portraitUrl}
        alt={portraitAlt}
        width={share.metadata.imageWidth ?? DEFAULT_SHARE_PORTRAIT_WIDTH}
        height={share.metadata.imageHeight ?? DEFAULT_SHARE_PORTRAIT_HEIGHT}
        loading="eager"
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
  </figure>
{:else if !portraitLoadFailed && share.metadata.illustrationId}
  <!-- A fixed thumbnail beside the title: unbounded, the picture took the
       row on phones and pushed the title off screen. -->
  <div
    data-testid="share-illustration-thumb"
    class="relative h-20 w-28 shrink-0 overflow-hidden rounded-2xl border border-theme-border bg-theme-surface shadow-sm sm:h-28 sm:w-40"
  >
    <LibraryPicture
      mode="illustrations-first"
      theme={resolvedThemeId}
      subject={{
        illustrationId: share.metadata.illustrationId,
        type: share.generatorId,
        title: share.title,
        labels: share.metadata.labels,
      }}
      onAssetChange={(asset) => (libraryAsset = asset)}
    />
    {#if libraryDisplayUrl}
      <button
        type="button"
        onclick={(event) => openLightbox(event, libraryDisplayUrl, libraryAlt)}
        aria-label={`View ${libraryAlt} full size`}
        class="group absolute inset-0 z-10 cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-text"
      >
        <span
          aria-hidden="true"
          class="pointer-events-none absolute right-2 bottom-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white opacity-0 shadow-sm backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          <span class="icon-[lucide--maximize-2] h-3.5 w-3.5"></span>
        </span>
      </button>
    {/if}
  </div>
{:else if silhouette}
  <div
    class={[
      /* ui-check-ignore: Preserved /share silhouette graphic colour (3.88:1 in horror satisfies >=3:1 WCAG non-text contrast). */
      "hidden h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-theme-border bg-theme-surface p-3 text-theme-primary shadow-sm sm:flex",
    ]}
  >
    <SilhouetteGlyph {silhouette} eager />
  </div>
{/if}
