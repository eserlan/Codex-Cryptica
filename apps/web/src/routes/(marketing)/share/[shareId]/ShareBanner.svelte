<script lang="ts">
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { resolveAdventureCover } from "#lib/services/library-artwork";
  import { lightboxStore } from "#lib/stores/ui/lightbox.svelte.js";

  let {
    active,
    illustrationId,
    theme,
    title,
    onunavailable,
  }: {
    /** Only adventure shares show the banner. */
    active: boolean;
    illustrationId: string | undefined;
    theme: string;
    title: string;
    /** Called when no cover resolves or the image fails to load. */
    onunavailable: () => void;
  } = $props();

  let asset = $state.raw<ArtworkAsset | undefined>();

  $effect(() => {
    let stale = false;
    asset = undefined;
    if (!active) return;
    resolveAdventureCover(illustrationId, theme, title).then((result) => {
      if (stale) return;
      asset = result;
      if (!result) onunavailable();
    });
    return () => {
      stale = true;
    };
  });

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

{#if asset}
  {@const variant = asset.variants.display}
  {@const bannerAlt = asset.alt.trim() || title}
  <figure
    class="relative mb-8 overflow-hidden rounded-2xl border border-theme-border bg-theme-surface shadow-sm"
  >
    <button
      type="button"
      onclick={(event) => openLightbox(event, variant.url, bannerAlt)}
      aria-label={`View ${bannerAlt} full size`}
      class="group relative block w-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-text"
    >
      <img
        src={variant.url}
        alt={"AI illustration · " + asset.alt}
        width={variant.width}
        height={variant.height}
        loading="eager"
        decoding="async"
        referrerpolicy="no-referrer"
        class="aspect-video w-full object-cover transition-transform duration-300 group-hover:scale-[1.01] sm:aspect-[21/9]"
        onerror={() => {
          asset = undefined;
          onunavailable();
        }}
      />
      <span
        aria-hidden="true"
        class="pointer-events-none absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white opacity-0 shadow-sm backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        <span class="icon-[lucide--maximize-2] h-3.5 w-3.5"></span>
      </span>
    </button>
    <figcaption
      class="pointer-events-none absolute bottom-2 right-2 rounded bg-theme-bg px-2 py-1 text-xs text-theme-text"
    >
      AI illustration · Codex Cryptica
    </figcaption>
  </figure>
{/if}
