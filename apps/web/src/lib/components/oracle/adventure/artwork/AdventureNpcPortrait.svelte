<script lang="ts">
  import type { ArtworkDisplayStatus } from "@codex/adventure-artwork-engine";
  import { getAdventureLightbox } from "./adventure-artwork-lightbox.svelte.js";

  let {
    name,
    subjectType,
    subjectKey,
    src,
    alt,
    aiLabel,
    credits,
    description,
    size = "compact",
    loadFull,
    onDisplayStatus,
  }: {
    name: string;
    subjectType?: "monster";
    subjectKey?: string;
    src: string | null | undefined;
    alt: string;
    aiLabel?: string;
    credits?: string;
    description?: string;
    size?: "compact" | "inline";
    onDisplayStatus?: (status: ArtworkDisplayStatus) => void;
    loadFull?: (
      signal: AbortSignal,
    ) => Promise<{ url: string; release: () => void } | null>;
  } = $props();

  const imgWidth = $derived(size === "inline" ? 112 : 96);
  const imgHeight = $derived(size === "inline" ? 144 : 128);
  const imgClass = $derived(
    size === "inline"
      ? "h-16 w-14 rounded object-cover sm:h-28 sm:w-22"
      : "h-32 w-24 rounded object-cover",
  );

  let failedSrc = $state<string | null>(null);
  const visibleSrc = $derived(src && failedSrc !== src ? src : null);
  const lightbox = getAdventureLightbox();
  const subtitle = $derived(
    [aiLabel, credits].filter((part) => Boolean(part)).join(" · ") || undefined,
  );
  const lightboxItem = $derived(
    visibleSrc
      ? {
          key: `${subjectType ?? "npc"}:${subjectKey ?? name}:${alt}`,
          src: visibleSrc,
          alt,
          title: name,
          subtitle,
          description,
          loadFull,
        }
      : null,
  );

  $effect(() => {
    if (!lightbox || !lightboxItem) return;
    return lightbox.register(lightboxItem);
  });
</script>

{#if visibleSrc}
  <figure
    class={size === "inline"
      ? "inline-flex max-w-full items-center gap-2 rounded-lg border border-theme-border bg-theme-surface p-1.5 sm:max-w-xs sm:gap-2.5 sm:p-2"
      : "inline-flex max-w-xs items-center gap-2.5 rounded-lg border border-theme-border bg-theme-surface p-2"}
  >
    <button
      type="button"
      class="shrink-0 cursor-zoom-in rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      aria-label={`Enlarge ${subjectType === "monster" ? "creature illustration" : "portrait"} of ${name}`}
      onclick={() => lightboxItem && lightbox?.open(lightboxItem)}
    >
      <img
        src={visibleSrc}
        {alt}
        width={imgWidth}
        height={imgHeight}
        loading="lazy"
        class={imgClass}
        onload={() => onDisplayStatus?.("loaded")}
        onerror={() => {
          failedSrc = visibleSrc;
          onDisplayStatus?.("failed");
        }}
      />
    </button>
    <figcaption class="min-w-0 space-y-0.5 text-xs">
      <p class="truncate font-medium text-theme-text">{name}</p>
      {#if description}
        <p
          class="line-clamp-3 text-xs text-theme-text"
          data-testid="adventure-npc-portrait-description"
        >
          {description}
        </p>
      {/if}
    </figcaption>
  </figure>
{/if}
