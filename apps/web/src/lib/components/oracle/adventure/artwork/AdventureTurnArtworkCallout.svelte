<script lang="ts">
  import type { ArtworkBlobHandle } from "#lib/services/adventure/artwork/ports.js";
  import { loadWhenVisible } from "./lazy-artwork-load.js";
  import { getAdventureLightbox } from "./adventure-artwork-lightbox.svelte.js";

  let {
    kind,
    subjectKey,
    name,
    alt,
    title,
    subtitle,
    description,
    cue,
    preview,
    loadFull,
  }: {
    kind: "location" | "npc" | "monster";
    subjectKey?: string;
    name: string;
    alt: string;
    title: string;
    subtitle?: string;
    description?: string;
    cue?: string;
    preview: (signal: AbortSignal) => Promise<ArtworkBlobHandle | null>;
    loadFull?: (signal: AbortSignal) => Promise<ArtworkBlobHandle | null>;
  } = $props();

  const lightbox = getAdventureLightbox();

  let container = $state<HTMLElement>();
  let handle = $state<ArtworkBlobHandle | null>(null);

  const lightboxItem = $derived(
    handle
      ? {
          key: `${kind}:${subjectKey ?? name}:${alt}`,
          src: handle.url,
          alt,
          title,
          subtitle,
          description,
          loadFull,
        }
      : null,
  );

  const label = $derived(
    kind === "location"
      ? `Show illustration of ${name}`
      : `Show ${kind === "monster" ? "creature illustration" : "portrait"} of ${name}, ${cue}`,
  );

  $effect(() => {
    if (!lightbox || !lightboxItem) return;
    return lightbox.register(lightboxItem);
  });

  $effect(() => {
    const element = container;
    const loader = preview;
    if (!element) return;
    const stop = loadWhenVisible(element, loader, (result) => {
      handle = result;
    });
    return () => {
      stop();
      handle = null;
    };
  });

  function failed() {
    handle?.release();
    handle = null;
  }
</script>

<div
  bind:this={container}
  class={kind === "location"
    ? "inline-flex min-h-px w-full max-w-md"
    : "inline-flex min-h-px max-w-full"}
>
  {#if handle && lightboxItem}
    {#if kind === "location"}
      <button
        type="button"
        class="mb-2 block w-full cursor-zoom-in overflow-hidden rounded-lg border border-theme-text/70 bg-theme-surface text-left text-xs text-theme-text transition-colors hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        aria-label={label}
        onclick={() => lightbox?.open(lightboxItem)}
      >
        <div class="aspect-video w-full overflow-hidden">
          <img
            src={handle.url}
            {alt}
            width="448"
            height="252"
            class="h-full w-full object-cover"
            onerror={failed}
          />
        </div>
        <div class="px-3 py-1.5 font-medium truncate">
          {name}
        </div>
      </button>
    {:else}
      <button
        type="button"
        class="mr-2 mb-1 inline-flex max-w-full cursor-zoom-in items-center gap-3 rounded-lg border border-theme-text bg-theme-surface p-2 pr-4 text-left text-xs text-theme-text transition-colors hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        aria-label={label}
        onclick={() => lightbox?.open(lightboxItem)}
      >
        <img
          src={handle.url}
          {alt}
          width="64"
          height="64"
          class={kind === "monster"
            ? "h-16 w-16 shrink-0 rounded-md object-cover"
            : "h-16 w-16 shrink-0 rounded-full object-cover"}
          onerror={failed}
        />
        <span class="truncate">
          <span class="font-medium">{name}</span>
          {cue}
        </span>
      </button>
    {/if}
  {/if}
</div>
