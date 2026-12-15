<script lang="ts">
  /**
   * Simplified 3-tab Admin Artwork Console (#5977):
   *   1. Missing Gaps
   *   2. Studio (2-click generate & direct D1/R2 publish)
   *   3. Catalogue Assets
   */
  import { untrack } from "svelte";
  import type {
    ArtworkCatalogueGenre,
    ArtworkGapType,
    GapEnvironment,
    GapOutcome,
    GapStatus,
    OpenCatalogueAsset,
  } from "@codex/adventure-artwork-engine/gaps-contract";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import {
    ArtworkAliasesService,
    type ArtworkCueAliasRow,
  } from "#lib/services/admin/artwork-aliases.js";
  import {
    ArtworkCatalogueService,
    type CatalogueAssetRow,
  } from "#lib/services/admin/artwork-catalogue.js";
  import {
    ArtworkGapsService,
    type ArtworkGapRow,
  } from "#lib/services/admin/artwork-gaps.js";
  import {
    ArtworkStudioService,
    assetToStudioSeed,
    blankStudioSeed,
    gapToStudioSeed,
    readReviewerName,
    saveReviewerName,
    type StudioSeed,
  } from "#lib/services/admin/artwork-studio.js";
  import {
    browserSessionStorage,
    browserStorage,
    type StorageLike,
  } from "#lib/utils/runtime-deps.js";
  import ArtworkCatalogueView from "./ArtworkCatalogueView.svelte";
  import ArtworkCueAliasesCard from "./ArtworkCueAliasesCard.svelte";
  import ArtworkGapsView from "./ArtworkGapsView.svelte";
  import ArtworkStudioView from "./ArtworkStudioView.svelte";

  type ArtworkTab = "gaps" | "studio" | "catalogue";

  let {
    token,
    gapsService = new ArtworkGapsService(),
    catalogueService = new ArtworkCatalogueService(),
    studioService = new ArtworkStudioService(),
    aliasesService = new ArtworkAliasesService(),
    storage = browserStorage,
    identityStorage = browserSessionStorage,
  }: {
    token: string;
    gapsService?: ArtworkGapsService;
    catalogueService?: ArtworkCatalogueService;
    studioService?: ArtworkStudioService;
    aliasesService?: ArtworkAliasesService;
    storage?: StorageLike | null;
    identityStorage?: StorageLike | null;
  } = $props();

  let activeTab = $state<ArtworkTab>("gaps");
  const initialReviewer = untrack(() => readReviewerName(storage));
  let reviewer = $state(initialReviewer);
  let reviewerDraft = $state(initialReviewer);

  let gapItems = $state<ArtworkGapRow[]>([]);
  let gapTotals = $state({ openCount: 0, openHits: 0 });
  let catalogueItems = $state<CatalogueAssetRow[]>([]);
  let aliasItems = $state<ArtworkCueAliasRow[]>([]);
  let loadingGaps = $state(false);
  let loadingCatalogue = $state(false);
  let loadingAliases = $state(false);
  let loadError = $state("");
  let aliasLoadError = $state("");
  let aliasListGeneration = 0;

  let studioSeed = $state<StudioSeed>(blankStudioSeed("npc", "fantasy"));
  let lastFilters: {
    status: GapStatus | "all";
    type: ArtworkGapType | "";
    genre: ArtworkCatalogueGenre | "";
    outcome: GapOutcome | "";
    environment: GapEnvironment | "";
    q: string;
  } = {
    status: "open",
    type: "",
    genre: "",
    outcome: "",
    environment: "",
    q: "",
  };

  const catalogueAssets = $derived(catalogueItems.map((row) => row.asset));

  async function refreshGaps(filters = lastFilters) {
    lastFilters = filters;
    loadingGaps = true;
    loadError = "";
    try {
      const res = await gapsService.list(token, filters);
      gapItems = res.items;
      gapTotals = res.totals;
    } catch (cause) {
      loadError =
        cause instanceof AdminConsoleError
          ? cause.message
          : "Could not load artwork gaps.";
    } finally {
      loadingGaps = false;
    }
  }

  async function refreshCatalogue() {
    loadingCatalogue = true;
    loadError = "";
    try {
      const res = await catalogueService.list(token);
      catalogueItems = res.items;
    } catch (cause) {
      loadError =
        cause instanceof AdminConsoleError
          ? cause.message
          : "Could not load catalogue assets.";
    } finally {
      loadingCatalogue = false;
    }
  }

  async function refreshAliases() {
    const generation = ++aliasListGeneration;
    loadingAliases = true;
    aliasLoadError = "";
    try {
      const res = await aliasesService.list(token);
      if (generation === aliasListGeneration) aliasItems = res.items;
    } catch (cause) {
      if (generation === aliasListGeneration) {
        aliasLoadError =
          cause instanceof AdminConsoleError
            ? cause.message
            : "Could not load cue aliases.";
      }
    } finally {
      if (generation === aliasListGeneration) loadingAliases = false;
    }
  }

  $effect(() => {
    void refreshGaps();
    void refreshCatalogue();
    void refreshAliases();
  });

  function commitReviewer() {
    if (saveReviewerName(storage, reviewerDraft)) {
      reviewer = reviewerDraft.trim();
    } else {
      reviewer = "";
    }
  }

  function openGapInStudio(gap: ArtworkGapRow) {
    studioSeed = gapToStudioSeed(gap);
    activeTab = "studio";
  }

  function cloneAssetInStudio(asset: OpenCatalogueAsset) {
    studioSeed = assetToStudioSeed(asset);
    activeTab = "studio";
  }
</script>

<div class="mt-4 flex flex-col gap-3" data-testid="artwork-curation">
  <div
    class="flex flex-wrap items-center justify-between gap-2 border-b border-theme-border pb-2"
  >
    <div
      class="flex flex-wrap gap-1"
      role="tablist"
      aria-label="Artwork admin sections"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "gaps"}
        onclick={() => (activeTab = "gaps")}
        class="inline-flex items-center gap-1 rounded px-3 py-1.5 text-xs font-bold {activeTab ===
        'gaps'
          ? 'bg-theme-primary text-theme-on-primary'
          : 'border border-theme-text text-theme-text hover:underline'}"
      >
        <span class="icon-[lucide--inbox] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Missing Gaps ({gapTotals.openCount})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "studio"}
        onclick={() => (activeTab = "studio")}
        class="inline-flex items-center gap-1 rounded px-3 py-1.5 text-xs font-bold {activeTab ===
        'studio'
          ? 'bg-theme-primary text-theme-on-primary'
          : 'border border-theme-text text-theme-text hover:underline'}"
      >
        <span
          class="icon-[lucide--wand-sparkles] h-3.5 w-3.5"
          aria-hidden="true"
        ></span>
        Studio
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "catalogue"}
        onclick={() => (activeTab = "catalogue")}
        class="inline-flex items-center gap-1 rounded px-3 py-1.5 text-xs font-bold {activeTab ===
        'catalogue'
          ? 'bg-theme-primary text-theme-on-primary'
          : 'border border-theme-text text-theme-text hover:underline'}"
      >
        <span class="icon-[lucide--images] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Catalogue Assets ({catalogueItems.length})
      </button>
    </div>

    <label class="inline-flex items-center gap-1.5 text-xs">
      <span>Reviewer</span>
      <input
        bind:value={reviewerDraft}
        onblur={commitReviewer}
        onchange={commitReviewer}
        placeholder="Operator name (optional)"
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>
  </div>

  {#if loadError}
    <p
      class="rounded border border-theme-danger bg-theme-bg px-3 py-2 text-xs font-medium text-theme-text"
      role="alert"
    >
      {loadError}
    </p>
  {/if}

  {#if activeTab === "gaps"}
    <ArtworkGapsView
      {gapsService}
      {token}
      {reviewer}
      items={gapItems}
      totals={gapTotals}
      loading={loadingGaps}
      onopenstudio={openGapInStudio}
      onrefresh={refreshGaps}
    />
    <ArtworkCueAliasesCard
      {aliasesService}
      {token}
      {reviewer}
      items={aliasItems}
      loading={loadingAliases}
      loadError={aliasLoadError}
      onrefresh={refreshAliases}
    />
  {:else if activeTab === "studio"}
    <ArtworkStudioView
      {studioService}
      {catalogueService}
      {gapsService}
      {token}
      seed={studioSeed}
      catalogue={catalogueAssets}
      {reviewer}
      {identityStorage}
      onnewartwork={(next) => (studioSeed = next)}
      onpublished={async () => {
        await Promise.all([refreshGaps(), refreshCatalogue()]);
      }}
    />
  {:else}
    <ArtworkCatalogueView
      {catalogueService}
      {token}
      {reviewer}
      items={catalogueItems}
      loading={loadingCatalogue}
      onrefresh={refreshCatalogue}
      onclone={cloneAssetInStudio}
    />
  {/if}
</div>
