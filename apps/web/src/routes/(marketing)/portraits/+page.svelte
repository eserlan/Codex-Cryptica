<script lang="ts">
  import { onMount } from "svelte";
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { isNpcAncestryCue } from "@codex/adventure-artwork-engine/cues";
  import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
  import SeoHead from "#lib/components/seo/SeoHead.svelte";
  import PortraitCard from "#lib/components/portraits/PortraitCard.svelte";
  import PortraitFilters from "#lib/components/portraits/PortraitFilters.svelte";
  import PortraitLightbox from "#lib/components/portraits/PortraitLightbox.svelte";
  import {
    PORTRAIT_GALLERY_TYPES,
    extractGalleryFacets,
    filterGalleryAssets,
    reconcileGalleryFilters,
    selectGalleryAssets,
    type ArtworkAssetType,
  } from "#lib/components/portraits/portrait-gallery";
  import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue.js";
  import { buildAbsoluteUrl } from "#lib/seo/site.js";
  import { basePath } from "#lib/utils/base-path.js";

  let sourceAssets = $state<readonly ArtworkAsset[]>(seedArtwork);
  let catalogueRevision = $state(0);

  const ancestryClassifier = $derived.by(() => {
    const _revision = catalogueRevision;
    return (cue: string) => isNpcAncestryCue(cue);
  });

  const allPortraits = $derived(
    selectGalleryAssets(sourceAssets, PORTRAIT_GALLERY_TYPES),
  );
  const facets = $derived(
    extractGalleryFacets(allPortraits, ancestryClassifier),
  );
  const cleanBase = $derived(basePath());

  let searchQuery = $state("");
  let selectedType = $state<ArtworkAssetType | "all">("all");
  let selectedGenre = $state("all");
  let selectedRole = $state("all");
  let selectedAncestry = $state("all");
  let selectedDemographic = $state("all");
  let activeAssetId = $state<string | null>(null);

  const activeAsset = $derived(
    activeAssetId
      ? (allPortraits.find((portrait) => portrait.id === activeAssetId) ?? null)
      : null,
  );

  const filteredPortraits = $derived(
    filterGalleryAssets(
      allPortraits,
      {
        searchQuery,
        type: selectedType,
        genre: selectedGenre,
        role: selectedRole,
        ancestry: selectedAncestry,
        demographic: selectedDemographic,
      },
      ancestryClassifier,
    ),
  );

  const hasActiveFilters = $derived(
    searchQuery.trim().length > 0 ||
      selectedType !== "all" ||
      selectedGenre !== "all" ||
      selectedRole !== "all" ||
      selectedAncestry !== "all" ||
      selectedDemographic !== "all",
  );

  function resetFilters() {
    searchQuery = "";
    selectedType = "all";
    selectedGenre = "all";
    selectedRole = "all";
    selectedAncestry = "all";
    selectedDemographic = "all";
  }

  async function hydrateRuntimeCatalogue(isActive: () => boolean) {
    try {
      const runtimeAssets = await defaultArtworkCatalogue.get();
      if (!isActive() || !runtimeAssets) return;

      const nextPortraits = selectGalleryAssets(
        runtimeAssets,
        PORTRAIT_GALLERY_TYPES,
      );
      if (nextPortraits.length === 0) return;

      const nextFacets = extractGalleryFacets(nextPortraits, isNpcAncestryCue);
      const reconciled = reconcileGalleryFilters(
        {
          searchQuery,
          type: selectedType,
          genre: selectedGenre,
          role: selectedRole,
          ancestry: selectedAncestry,
          demographic: selectedDemographic,
        },
        nextFacets,
      );

      sourceAssets = runtimeAssets;
      catalogueRevision += 1;
      selectedType = reconciled.type;
      selectedGenre = reconciled.genre;
      selectedRole = reconciled.role;
      selectedAncestry = reconciled.ancestry;
      selectedDemographic = reconciled.demographic;
    } catch {
      // Fail-closed fallback: keep rendering the bundled seedArtwork gallery.
    }
  }

  onMount(() => {
    let active = true;
    void hydrateRuntimeCatalogue(() => active);
    return () => {
      active = false;
    };
  });
</script>

<SeoHead
  title="Illustrated RPG Character & Monster Portraits | Codex Cryptica"
  description={`Browse ${allPortraits.length}+ curated, first-party illustrated RPG character portraits in WebP format. Filter by genre, role, ancestry, and presentation with free downloads.`}
  canonicalUrl={buildAbsoluteUrl("/portraits")}
  image="https://assets.codexcryptica.com/screenshots/feature-connect.jpg"
  imageAlt="Codex Cryptica character portrait gallery and worldbuilding tools"
  imageWidth={1600}
  imageHeight={1000}
  keywords={[
    "rpg character portraits",
    "tabletop npc portraits",
    "free dnd portraits",
    "ttrpg portrait gallery",
    "illustrated npc tokens",
  ]}
/>

<div
  class="min-h-screen bg-theme-bg text-theme-text font-body"
  style:background-image="var(--bg-texture-overlay)"
>
  <header
    class="border-b border-theme-border/60 py-12 sm:py-16 px-4 sm:px-6 lg:px-8"
  >
    <div class="mx-auto max-w-7xl space-y-5">
      <div class="flex flex-wrap items-center gap-2.5">
        <p
          class="font-mono text-xs font-bold uppercase tracking-[0.24em] text-theme-text"
        >
          Free Tabletop Assets
        </p>
        <span class="text-theme-border">•</span>
        <span
          class="inline-flex items-center gap-1.5 rounded-full border border-theme-border bg-theme-surface px-3 py-0.5 text-xs font-medium text-theme-text"
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--users] h-3.5 w-3.5 text-theme-text"
          ></span>
          {allPortraits.length}+ Illustrated Portraits
        </span>
      </div>

      <h1
        class="font-header text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-theme-text max-w-3xl"
      >
        Tabletop Character & Monster Portraits
      </h1>

      <div
        class="max-w-3xl rounded-xl border border-theme-border/70 bg-theme-surface/55 p-4 sm:p-5 space-y-2"
      >
        <h2 class="font-header text-base font-bold text-theme-text">
          Ready-to-use NPC art for your next session
        </h2>
        <p
          class="text-sm sm:text-base font-light text-theme-text leading-relaxed"
        >
          Browse {allPortraits.length}+ first-party illustrated portraits
          created for Codex Cryptica campaigns. Filter by genre, role, ancestry,
          or presentation, inspect full-resolution artwork, and download WebP
          files free for personal tabletop campaigns and virtual tabletops.
        </p>
      </div>
    </div>
  </header>

  <main class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-8">
    <PortraitFilters
      {facets}
      totalCount={allPortraits.length}
      filteredCount={filteredPortraits.length}
      {hasActiveFilters}
      bind:searchQuery
      bind:selectedType
      bind:selectedGenre
      bind:selectedRole
      bind:selectedAncestry
      bind:selectedDemographic
      onReset={resetFilters}
    />

    {#if filteredPortraits.length === 0}
      <div
        class="rounded-2xl border border-dashed border-theme-border bg-theme-surface/50 px-6 py-14 text-center space-y-3"
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--search-x] mx-auto block h-9 w-9 text-theme-text"
        ></span>
        <h2 class="font-header text-lg font-bold text-theme-text">
          No portraits match your filters
        </h2>
        <p class="mx-auto max-w-md text-sm text-theme-text">
          Try clearing one of the active genre, role, ancestry, or search
          filters to see all available portraits.
        </p>
        <button
          type="button"
          onclick={resetFilters}
          class="inline-flex items-center gap-1.5 rounded-xl bg-theme-primary px-4 py-2 text-xs font-bold text-theme-on-primary hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text transition-all cursor-pointer"
        >
          <span aria-hidden="true" class="icon-[lucide--rotate-ccw] h-3.5 w-3.5"
          ></span>
          Reset filters
        </button>
      </div>
    {:else}
      <div
        class="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5 items-start"
      >
        {#each filteredPortraits as portrait (portrait.id)}
          <PortraitCard
            asset={portrait}
            isAncestryCue={ancestryClassifier}
            onSelect={(selected) => (activeAssetId = selected.id)}
          />
        {/each}
      </div>
    {/if}

    <section
      class="rounded-2xl border border-theme-border bg-theme-surface/80 p-6 sm:p-8 shadow-md space-y-4"
      style:background-image="var(--bg-texture-overlay)"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span
          class="inline-flex items-center gap-1.5 rounded-full border border-theme-border bg-theme-bg px-3 py-1 text-xs font-semibold text-theme-text"
        >
          <span aria-hidden="true" class="icon-[lucide--sparkles] h-3.5 w-3.5"
          ></span>
          Built for Codex Cryptica Campaigns
        </span>
      </div>

      <h2 class="font-header text-xl sm:text-2xl font-bold text-theme-text">
        Pair these portraits with NPCs inside your vault
      </h2>

      <p class="max-w-3xl text-sm text-theme-text leading-relaxed">
        Every portrait is first-party team-generated artwork (Codex Cryptica
        Team, AI-assisted), free to download for personal tabletop campaigns,
        character dossiers, and virtual tabletops without creating an account.
        Inside Codex Cryptica vaults, NPCs and adventure encounters match
        portraits automatically offline.
      </p>

      <div class="flex flex-wrap gap-3 pt-1">
        <a
          href="{cleanBase}/generators/npc"
          class="inline-flex items-center gap-2 rounded-xl bg-theme-primary px-4 py-2.5 text-xs font-bold text-theme-on-primary hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text transition-all"
        >
          <span aria-hidden="true" class="icon-[lucide--sparkles] h-4 w-4"
          ></span>
          Generate an NPC
        </a>
        <a
          href="{cleanBase}/free-rpg-campaign-manager"
          class="inline-flex items-center gap-2 rounded-xl border border-theme-text/75 bg-theme-bg px-4 py-2.5 text-xs font-semibold text-theme-text hover:bg-theme-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text transition-colors"
        >
          <span aria-hidden="true" class="icon-[lucide--castle] h-4 w-4"></span>
          Explore Campaign Workspace
        </a>
        <a
          href="{cleanBase}/silhouettes"
          class="inline-flex items-center gap-2 rounded-xl border border-theme-text/75 bg-theme-bg px-4 py-2.5 text-xs font-semibold text-theme-text hover:bg-theme-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text transition-colors"
        >
          <span aria-hidden="true" class="icon-[lucide--shapes] h-4 w-4"></span>
          Browse Vector Silhouettes
        </a>
      </div>
    </section>
  </main>
</div>

<PortraitLightbox
  asset={activeAsset}
  isAncestryCue={ancestryClassifier}
  onClose={() => (activeAssetId = null)}
/>
