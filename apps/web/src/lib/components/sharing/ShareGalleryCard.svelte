<script lang="ts">
  import { resolve } from "$app/paths";
  import {
    formatGeneratorShareThemeLabel,
    type PublicShareGalleryItem,
  } from "schema";
  import { GENERATOR_CATALOGUE } from "#lib/content/generator-catalogue.js";
  import { resolveShareThemeId } from "#lib/components/seo/generator-page-identity.js";
  import PublicLabelChip from "#lib/components/labels/PublicLabelChip.svelte";
  import ShareGalleryArtwork from "./ShareGalleryArtwork.svelte";

  const GENERATOR_LABELS = new Map<string, string>(
    GENERATOR_CATALOGUE.map((entry) => [entry.slug, entry.label]),
  );

  let { item }: { item: PublicShareGalleryItem } = $props();

  const resolvedThemeId = $derived(
    resolveShareThemeId(item.metadata.theme) ?? "workspace",
  );
  const generatorLabel = $derived(
    GENERATOR_LABELS.get(item.generatorId) ?? item.generatorId,
  );
  const themeLabel = $derived(
    item.metadata.theme
      ? formatGeneratorShareThemeLabel(item.metadata.theme)
      : null,
  );
  const visibleLabels = $derived((item.metadata.labels ?? []).slice(0, 3));
  const formattedDate = $derived.by(() => {
    const parsed = new Date(item.createdAt);
    if (Number.isNaN(parsed.getTime())) return "";
    return parsed.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  });
</script>

<article
  class="relative flex h-full flex-col overflow-hidden rounded-xl border border-theme-border bg-theme-surface/75 transition hover:border-theme-primary/60"
  data-testid="public-share-card"
>
  <a
    href={resolve(`/share/${item.shareId}` as any)}
    class="absolute inset-0 z-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
    aria-label={`Open ${item.title}`}
  ></a>

  <ShareGalleryArtwork {item} {resolvedThemeId} />

  <div class="pointer-events-none flex flex-1 flex-col gap-3 p-4">
    <div class="flex flex-wrap items-center gap-1.5">
      <span
        class="rounded border border-theme-border bg-theme-bg px-2 py-0.5 font-mono text-xs text-theme-text"
      >
        {generatorLabel}
      </span>
      {#if themeLabel}
        <span
          class="rounded border border-theme-border bg-theme-bg px-2 py-0.5 font-mono text-xs text-theme-text"
        >
          {themeLabel}
        </span>
      {/if}
      {#if item.featured}
        <span
          class="inline-flex items-center gap-1 rounded border border-theme-primary/50 bg-theme-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-theme-text"
        >
          <span class="icon-[lucide--star] h-3 w-3" aria-hidden="true"></span>
          Featured
        </span>
      {/if}
    </div>

    <div class="space-y-1">
      <h2 class="font-header text-lg font-bold text-theme-text">
        {item.title}
      </h2>
      {#if item.metadata.description}
        <p class="line-clamp-3 text-sm leading-relaxed text-theme-text">
          {item.metadata.description}
        </p>
      {/if}
    </div>

    {#if visibleLabels.length > 0}
      <div class="pointer-events-auto relative z-10 flex flex-wrap gap-1.5">
        {#each visibleLabels as label (label)}
          <PublicLabelChip {label} size="sm" />
        {/each}
      </div>
    {/if}

    <div
      class="mt-auto flex items-center justify-between gap-2 border-t border-theme-border/60 pt-2 font-mono text-xs text-theme-text"
    >
      <span>{item.viewCount} {item.viewCount === 1 ? "view" : "views"}</span>
      {#if formattedDate}
        <time datetime={item.createdAt}>{formattedDate}</time>
      {/if}
    </div>
  </div>
</article>
