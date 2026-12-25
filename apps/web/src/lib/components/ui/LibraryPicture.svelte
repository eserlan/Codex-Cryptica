<script lang="ts">
  import { untrack } from "svelte";
  import type { LibrarySubject } from "@codex/adventure-artwork-engine";
  import {
    resolveLibraryArt,
    type ArtworkMode,
    type LibraryArt,
  } from "#lib/services/library-artwork";
  import SilhouetteGlyph from "./SilhouetteGlyph.svelte";
  let {
    subject,
    mode,
    theme,
    large = false,
    illustrationOnly = false,
    icon = "icon-[lucide--image]",
    onAssetChange,
  }: {
    subject: LibrarySubject;
    mode: ArtworkMode;
    theme: string;
    large?: boolean;
    illustrationOnly?: boolean;
    icon?: string;
    onAssetChange?: (asset: LibraryArt["asset"]) => void;
  } = $props();
  const variant = $derived(large ? "display" : "preview");
  const wrapper = $derived(
    large
      ? "relative block overflow-hidden rounded-lg"
      : "absolute inset-0 block overflow-hidden rounded",
  );
  const imageClass = $derived(
    large
      ? "mx-auto max-h-72 w-full object-contain"
      : "h-full w-full object-cover",
  );
  const glyphClass = $derived(
    large ? "mx-auto block h-40 w-40 sm:h-56 sm:w-56" : "absolute inset-0",
  );
  let art = $state.raw<LibraryArt>({});
  let failed = $state(false);
  $effect(() => {
    const pending = resolveLibraryArt(subject, theme, mode);
    let stale = false;
    art = {};
    failed = false;
    pending.then((result) => {
      if (!stale) art = result;
    });
    return () => {
      stale = true;
    };
  });
  $effect(() => {
    if (!onAssetChange) return;
    const resolved = art.asset && !failed ? art.asset : undefined;
    untrack(() => onAssetChange(resolved));
  });
</script>

{#if art.asset && !failed}
  {@const asset = art.asset}
  <span class={wrapper} title={"AI illustration · " + asset.alt}>
    <img
      src={asset.variants[variant].url}
      alt={"AI illustration · " + asset.alt}
      class={imageClass}
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      onerror={() => (failed = true)}
    />
    {#if large}<span
        class="absolute bottom-1 right-1 rounded bg-theme-bg px-2 py-1 text-xs text-theme-text"
        >AI illustration · Codex Cryptica</span
      >{/if}
  </span>
{:else if !illustrationOnly && art.glyph}
  <span class={glyphClass} title={art.glyph.name}
    ><SilhouetteGlyph silhouette={art.glyph} /></span
  >
{:else if !large && !illustrationOnly}
  <span class="{icon} h-4 w-4" aria-hidden="true"></span>
{/if}
