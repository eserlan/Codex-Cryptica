<script lang="ts">
  import { untrack } from "svelte";
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { isNpcAncestryCue } from "@codex/adventure-artwork-engine/cues";
  import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import PortraitCard from "#lib/components/portraits/PortraitCard.svelte";
  import PortraitFilters from "#lib/components/portraits/PortraitFilters.svelte";
  import PortraitPickerFooter from "./PortraitPickerFooter.svelte";
  import PortraitPickerPreview from "./PortraitPickerPreview.svelte";
  import {
    PORTRAIT_GALLERY_TYPES,
    extractGalleryFacets,
    filterGalleryAssets,
    selectGalleryAssets,
    type ActivePortraitFilters,
  } from "#lib/components/portraits/portrait-gallery.js";
  import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue.js";
  import {
    vaultPortraitSnapshotService,
    type ApplyPortraitOptions,
    type PortraitSnapshotResult,
  } from "#lib/services/portraits/vault-portrait-snapshot.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import {
    defaultPortraitFilters,
    portraitApplyErrorMessage,
    reconcileHydratedCatalogue,
  } from "./portrait-picker-helpers.js";

  let {
    loadCatalogue = async () => (await defaultArtworkCatalogue.get()) ?? [],
    applyPortrait = (
      entityId: string,
      asset: ArtworkAsset,
      options?: ApplyPortraitOptions,
    ) =>
      vaultPortraitSnapshotService.applyCataloguePortraitToEntity(
        entityId,
        asset,
        options,
      ),
  }: {
    loadCatalogue?: () => Promise<readonly ArtworkAsset[] | null>;
    applyPortrait?: (
      entityId: string,
      asset: ArtworkAsset,
      options?: ApplyPortraitOptions,
    ) => Promise<PortraitSnapshotResult>;
  } = $props();

  const pickerState = $derived(modalUIStore.portraitPickerState);
  const entity = $derived(pickerState.entity);
  const openedFor = $derived.by(() => {
    void pickerState;
    return untrack(() => vault.activeVaultId);
  });

  const EMPTY_FILTERS: ActivePortraitFilters = {
    searchQuery: "",
    type: "all",
    genre: "all",
    role: "all",
    ancestry: "all",
    demographic: "all",
  };

  let sourceAssets = $state<readonly ArtworkAsset[]>(seedArtwork);
  let filters = $state<ActivePortraitFilters>({ ...EMPTY_FILTERS });
  let selectedAssetId = $state<string | null>(null);
  let isSaving = $state(false);
  let applyError = $state<string | null>(null);
  let activeController: AbortController | null = null;

  const allPortraits = $derived(
    selectGalleryAssets(sourceAssets, PORTRAIT_GALLERY_TYPES),
  );
  const facets = $derived(extractGalleryFacets(allPortraits, isNpcAncestryCue));
  const filteredPortraits = $derived(
    filterGalleryAssets(allPortraits, filters, isNpcAncestryCue),
  );
  const selectedAsset = $derived(
    selectedAssetId
      ? (allPortraits.find((asset) => asset.id === selectedAssetId) ?? null)
      : null,
  );
  const hasActiveFilters = $derived(
    filters.searchQuery.trim().length > 0 ||
      filters.type !== "all" ||
      filters.genre !== "all" ||
      filters.role !== "all" ||
      filters.ancestry !== "all" ||
      filters.demographic !== "all",
  );

  function cancelInFlight() {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    isSaving = false;
  }

  function resetFilters() {
    filters = { ...EMPTY_FILTERS };
  }

  function handleClose() {
    cancelInFlight();
    applyError = null;
    modalUIStore.closePortraitPicker();
  }

  $effect(() => {
    if (entity && openedFor !== vault.activeVaultId) handleClose();
  });

  $effect(() => {
    const activeEntity = pickerState.open ? entity : null;
    if (!activeEntity) {
      cancelInFlight();
      return;
    }
    let alive = true;
    cancelInFlight();
    selectedAssetId = null;
    applyError = null;
    const entityType = activeEntity.type;
    filters = defaultPortraitFilters(
      entityType,
      untrack(() => facets),
    );

    void (async () => {
      try {
        const loaded = await loadCatalogue();
        if (!alive || !loaded?.length) return;
        const hydrated = reconcileHydratedCatalogue(
          loaded,
          entityType,
          untrack(() => filters),
        );
        if (!hydrated) return;
        sourceAssets = hydrated.assets;
        filters = hydrated.filters;
      } catch {
        // Keep bundled seedArtwork fallback on catalogue load failure.
      }
    })();

    return () => {
      alive = false;
      cancelInFlight();
    };
  });

  async function handleConfirm() {
    if (!entity || !selectedAsset || isSaving || vault.isGuest) return;
    const targetVaultId = openedFor;
    const onImageChange = pickerState.onImageChange;
    cancelInFlight();
    const controller = new AbortController();
    activeController = controller;
    isSaving = true;
    applyError = null;

    const result = await applyPortrait(entity.id, selectedAsset, {
      signal: controller.signal,
      expectedVaultId: targetVaultId,
    });
    if (activeController !== controller || controller.signal.aborted) return;
    activeController = null;
    isSaving = false;

    if (!result.ok) {
      applyError = portraitApplyErrorMessage(result.reason);
      return;
    }
    onImageChange?.(result.image);
    notificationStore.notify("Portrait saved", "success");
    modalUIStore.closePortraitPicker();
  }
</script>

{#if pickerState.open && entity}
  <div
    class="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-0 md:p-4 backdrop-blur-xs"
    use:focusTrap
    role="dialog"
    aria-modal="true"
    aria-labelledby="portrait-picker-title"
    tabindex="-1"
    onkeydown={(e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
      }
    }}
    onclick={(e) => {
      if (e.target === e.currentTarget) handleClose();
    }}
  >
    <div
      class="flex h-full w-full flex-col overflow-hidden rounded-none border-0 border-theme-border bg-theme-surface shadow-2xl md:h-auto md:max-h-[90vh] md:max-w-6xl md:rounded-xl md:border"
    >
      <div
        class="flex items-center justify-between border-b border-theme-border bg-theme-bg/40 px-4 py-3 md:px-6 md:py-4"
      >
        <div>
          <h2
            id="portrait-picker-title"
            class="flex items-center gap-2 text-lg font-semibold text-theme-text"
          >
            <span
              aria-hidden="true"
              class="icon-[lucide--images] h-5 w-5 text-theme-primary"
            ></span>
            Pick portrait
          </h2>
          <p class="mt-0.5 text-xs text-theme-text">
            Choose a curated portrait for <strong>{entity.title}</strong>
          </p>
        </div>
        <button
          type="button"
          onclick={handleClose}
          class="touch-target flex min-h-11 min-w-11 items-center justify-center rounded-lg p-1.5 text-theme-text transition-colors hover:bg-theme-border/40"
          aria-label="Close modal"
        >
          <span aria-hidden="true" class="icon-[lucide--x] h-5 w-5"></span>
        </button>
      </div>

      {#if entity.image}
        <div
          data-testid="portrait-replace-warning"
          class="flex items-center gap-2 border-b border-theme-border bg-theme-primary/10 px-4 py-2 text-xs text-theme-text md:px-6"
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--alert-circle] h-4 w-4 shrink-0 text-theme-primary"
          ></span>
          <span
            >This entry already has an image. Applying a portrait will replace
            it.</span
          >
        </div>
      {/if}

      <div class="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        <div
          class="flex-1 space-y-4 overflow-y-auto border-b border-theme-border/60 p-3 md:border-b-0 md:border-r md:p-5"
        >
          <PortraitFilters
            {facets}
            totalCount={allPortraits.length}
            filteredCount={filteredPortraits.length}
            {hasActiveFilters}
            bind:searchQuery={filters.searchQuery}
            bind:selectedType={filters.type}
            bind:selectedGenre={filters.genre}
            bind:selectedRole={filters.role}
            bind:selectedAncestry={filters.ancestry}
            bind:selectedDemographic={filters.demographic}
            onReset={resetFilters}
          />
          {#if filteredPortraits.length === 0}
            <p
              class="rounded-xl border border-theme-border bg-theme-bg/50 p-6 text-center text-sm text-theme-text"
            >
              No portraits match the active filters.
            </p>
          {:else}
            <div
              class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
              data-testid="portrait-picker-grid"
            >
              {#each filteredPortraits as asset (asset.id)}
                <div
                  class={selectedAsset?.id === asset.id
                    ? "rounded-2xl ring-2 ring-theme-primary ring-offset-2 ring-offset-theme-surface"
                    : ""}
                >
                  <PortraitCard
                    {asset}
                    isAncestryCue={isNpcAncestryCue}
                    onSelect={(picked) => {
                      selectedAssetId = picked.id;
                      applyError = null;
                    }}
                  />
                </div>
              {/each}
            </div>
          {/if}
        </div>

        <PortraitPickerPreview {selectedAsset} />
      </div>

      <PortraitPickerFooter
        {applyError}
        hasExistingImage={Boolean(entity.image)}
        hasSelection={Boolean(selectedAsset)}
        {isSaving}
        isGuest={vault.isGuest}
        onCancel={handleClose}
        onConfirm={handleConfirm}
      />
    </div>
  </div>
{/if}
