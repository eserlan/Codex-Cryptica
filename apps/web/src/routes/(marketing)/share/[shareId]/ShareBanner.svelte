<script lang="ts">
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { resolveAdventureCover } from "#lib/services/library-artwork";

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
</script>

{#if asset}
  {@const variant = asset.variants.display}
  <figure
    class="relative mb-8 overflow-hidden rounded-2xl border border-theme-border bg-theme-surface shadow-sm"
  >
    <img
      src={variant.url}
      alt={"AI illustration · " + asset.alt}
      width={variant.width}
      height={variant.height}
      loading="eager"
      decoding="async"
      referrerpolicy="no-referrer"
      class="aspect-video w-full object-cover sm:aspect-[21/9]"
      onerror={() => {
        asset = undefined;
        onunavailable();
      }}
    />
    <figcaption
      class="absolute bottom-2 right-2 rounded bg-theme-bg px-2 py-1 text-xs text-theme-text"
    >
      AI illustration · Codex Cryptica
    </figcaption>
  </figure>
{/if}
