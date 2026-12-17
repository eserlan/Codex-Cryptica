<script lang="ts">
  import { goto, invalidateAll } from "$app/navigation";
  import { resolve } from "$app/paths";
  import type { PublicShareGalleryItem } from "schema";
  import SeoHead from "#lib/components/seo/SeoHead.svelte";
  import ShareGalleryCard from "#lib/components/sharing/ShareGalleryCard.svelte";
  import ShareGalleryEmptyState from "#lib/components/sharing/ShareGalleryEmptyState.svelte";
  import ShareGalleryFilters from "#lib/components/sharing/ShareGalleryFilters.svelte";
  import { buildAbsoluteUrl } from "#lib/seo/site.js";
  import { generatorShareService } from "#lib/services/sharing/GeneratorShareService.js";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  let generator = $state("");
  let theme = $state("");
  let q = $state("");
  let items = $state<PublicShareGalleryItem[]>([]);
  let cursor = $state<string | null>(null);
  let loadingMore = $state(false);
  let loadMoreError = $state("");
  let loadEpoch = 0;

  const hasActiveFilters = $derived(
    Boolean(data.query.generator || data.query.theme || data.query.q),
  );

  $effect(() => {
    loadEpoch += 1;
    loadingMore = false;
    generator = data.query.generator;
    theme = data.query.theme;
    q = data.query.q;
    items = data.items;
    cursor = data.cursor;
    loadMoreError = "";
  });

  function handleSearch(event: SubmitEvent) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (generator.trim()) params.set("generator", generator.trim());
    if (theme.trim()) params.set("theme", theme.trim());
    if (q.trim()) params.set("q", q.trim());
    const qs = params.toString();
    const base = resolve("/shares" as any);
    void goto(qs ? `${base}?${qs}` : base);
  }

  async function handleLoadMore() {
    if (!cursor || loadingMore) return;
    const epoch = ++loadEpoch;
    loadingMore = true;
    loadMoreError = "";
    try {
      const next = await generatorShareService.listPublic({
        generatorId: data.query.generator || undefined,
        theme: data.query.theme || undefined,
        q: data.query.q || undefined,
        cursor,
      });
      if (epoch !== loadEpoch) return;
      const existingIds = new Set(items.map((item) => item.shareId));
      const appended = next.items.filter(
        (item) => !existingIds.has(item.shareId),
      );
      items = [...items, ...appended];
      cursor = next.cursor;
    } catch {
      if (epoch !== loadEpoch) return;
      loadMoreError = "Could not load more shared results. Try again.";
    } finally {
      if (epoch === loadEpoch) {
        loadingMore = false;
      }
    }
  }
</script>

<SeoHead
  title="Public Share Gallery | Codex Cryptica"
  description="Browse generator results shared by the Codex Cryptica community."
  canonicalUrl={buildAbsoluteUrl("/shares")}
  image="https://assets.codexcryptica.com/screenshots/feature-connect.jpg"
  imageAlt="Codex Cryptica public share gallery"
  imageWidth={1600}
  imageHeight={1000}
  robots="noindex, follow"
/>

<main
  class="min-h-screen bg-theme-bg text-theme-text"
  style:background-image="var(--bg-texture-overlay)"
>
  <div class="mx-auto max-w-7xl space-y-8 px-4 py-12 sm:px-6 lg:px-8">
    <header class="space-y-3">
      <p
        class="font-mono text-xs font-semibold uppercase tracking-widest text-theme-text"
      >
        Community Gallery
      </p>
      <h1
        class="font-header text-3xl font-extrabold tracking-tight text-theme-text sm:text-4xl"
      >
        Public Share Gallery
      </h1>
      <p class="max-w-2xl text-base leading-relaxed text-theme-text">
        Browse NPCs, taverns, heists, locations, and other creations shared by
        fellow game masters and worldbuilders. Shares are unlisted by default
        and only appear here when creators opt in.
      </p>
    </header>

    <ShareGalleryFilters
      bind:generator
      bind:theme
      bind:q
      {hasActiveFilters}
      onSubmit={handleSearch}
    />

    {#if data.error}
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-theme-border bg-theme-surface px-5 py-4 text-sm text-theme-text"
      >
        <p>{data.error}</p>
        <button
          type="button"
          onclick={() => void invalidateAll()}
          class="rounded-lg border border-theme-text px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-text transition hover:bg-theme-bg"
        >
          Retry
        </button>
      </div>
    {:else if items.length === 0}
      <ShareGalleryEmptyState {hasActiveFilters} />
    {:else}
      <div class="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {#each items as item (item.shareId)}
          <ShareGalleryCard {item} />
        {/each}
      </div>

      {#if loadMoreError}
        <p
          role="alert"
          class="rounded-lg border border-theme-border bg-theme-surface px-4 py-3 text-sm text-theme-text"
        >
          {loadMoreError}
        </p>
      {/if}

      {#if cursor}
        <div class="flex justify-center pt-2">
          <button
            type="button"
            onclick={() => void handleLoadMore()}
            disabled={loadingMore}
            class="inline-flex items-center gap-2 rounded-lg border border-theme-text bg-theme-surface px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-theme-text transition hover:bg-theme-bg disabled:cursor-not-allowed"
          >
            {#if loadingMore}
              <span
                class="icon-[lucide--loader-2] h-4 w-4 animate-spin"
                aria-hidden="true"
              ></span>
              Loading…
            {:else}
              Load more
            {/if}
          </button>
        </div>
      {/if}
    {/if}
  </div>
</main>
