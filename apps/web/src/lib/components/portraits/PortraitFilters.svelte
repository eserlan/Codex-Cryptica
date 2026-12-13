<script lang="ts">
  import type {
    ArtworkAssetType,
    GalleryFacetOption,
    GalleryFacets,
  } from "./portrait-gallery";

  let {
    facets,
    totalCount,
    filteredCount,
    hasActiveFilters,
    searchQuery = $bindable(""),
    selectedType = $bindable<ArtworkAssetType | "all">("all"),
    selectedGenre = $bindable("all"),
    selectedRole = $bindable("all"),
    selectedAncestry = $bindable("all"),
    selectedDemographic = $bindable("all"),
    onReset,
  }: {
    facets: GalleryFacets;
    totalCount: number;
    filteredCount: number;
    hasActiveFilters: boolean;
    searchQuery: string;
    selectedType: ArtworkAssetType | "all";
    selectedGenre: string;
    selectedRole: string;
    selectedAncestry: string;
    selectedDemographic: string;
    onReset: () => void;
  } = $props();
</script>

{#snippet facetChipGroup(
  label: string,
  allLabel: string,
  testIdPrefix: string,
  options: readonly GalleryFacetOption[],
  selectedValue: string,
  onSelect: (value: string) => void,
  showCounts: boolean,
)}
  <div class="space-y-1.5">
    <span
      class="block font-mono text-micro font-bold uppercase tracking-[0.18em] text-theme-text"
    >
      {label}
    </span>
    <div role="group" aria-label={label} class="flex flex-wrap gap-1.5">
      <button
        type="button"
        aria-pressed={selectedValue === "all"}
        data-testid="{testIdPrefix}-all"
        onclick={() => onSelect("all")}
        class="rounded-full px-3 py-1 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text cursor-pointer {selectedValue ===
        'all'
          ? 'bg-theme-primary text-theme-on-primary font-semibold'
          : 'border border-theme-text/75 bg-theme-bg text-theme-text hover:bg-theme-surface'}"
      >
        {allLabel}
      </button>
      {#each options as chip (chip.value)}
        {@const isActive = selectedValue === chip.value}
        <button
          type="button"
          aria-pressed={isActive}
          data-testid="{testIdPrefix}-{chip.value}"
          onclick={() => onSelect(chip.value)}
          class="rounded-full px-3 py-1 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text cursor-pointer {isActive
            ? 'bg-theme-primary text-theme-on-primary font-semibold'
            : 'border border-theme-text/75 bg-theme-bg text-theme-text hover:bg-theme-surface'}"
        >
          {showCounts ? `${chip.label} (${chip.count})` : chip.label}
        </button>
      {/each}
    </div>
  </div>
{/snippet}

<section
  aria-label="Portrait filters"
  class="rounded-2xl border border-theme-border bg-theme-surface/80 p-4 sm:p-5 shadow-sm space-y-4"
  style:background-image="var(--bg-texture-overlay)"
>
  <div class="relative">
    <span
      aria-hidden="true"
      class="icon-[lucide--search] pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-theme-text"
    ></span>
    <input
      type="search"
      aria-label="Search portraits"
      bind:value={searchQuery}
      placeholder="Search portraits by role, ancestry, description, genre, or ID (e.g. ranger, half-elf, satchel)..."
      class="w-full rounded-xl border border-theme-text/75 bg-theme-bg py-2.5 pl-10 pr-10 text-sm text-theme-text placeholder:text-theme-text focus:border-theme-text focus:outline-2 focus:outline-offset-1 focus:outline-theme-text"
    />
    {#if searchQuery}
      <button
        type="button"
        onclick={() => (searchQuery = "")}
        aria-label="Clear search query"
        class="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-theme-text hover:bg-theme-surface focus-visible:outline-2 focus-visible:outline-theme-text cursor-pointer"
      >
        <span aria-hidden="true" class="icon-[lucide--x] h-4 w-4"></span>
      </button>
    {/if}
  </div>

  <div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
    <div class="flex flex-wrap gap-4 flex-1">
      {#if facets.showTypeFilter}
        {@render facetChipGroup(
          "Type",
          "All Types",
          "type-filter",
          facets.types,
          selectedType,
          (value) => (selectedType = value as ArtworkAssetType | "all"),
          true,
        )}
      {/if}

      {@render facetChipGroup(
        "Genre",
        "All Genres",
        "genre-filter",
        facets.genres,
        selectedGenre,
        (value) => (selectedGenre = value),
        true,
      )}

      {#if facets.demographics.length > 0}
        {@render facetChipGroup(
          "Presentation / Age",
          "All",
          "demographic-filter",
          facets.demographics,
          selectedDemographic,
          (value) => (selectedDemographic = value),
          false,
        )}
      {/if}
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:w-88 shrink-0">
      {#if facets.roles.length > 0}
        <label class="space-y-1 block">
          <span
            class="block font-mono text-micro font-bold uppercase tracking-[0.18em] text-theme-text"
          >
            Role / Subject
          </span>
          <select
            aria-label="Filter by role or subject"
            bind:value={selectedRole}
            class="w-full rounded-xl border border-theme-text/75 bg-theme-bg px-3 py-2 text-xs text-theme-text focus:border-theme-text focus:outline-2 focus:outline-offset-1 focus:outline-theme-text"
          >
            <option value="all">All roles ({facets.roles.length})</option>
            {#each facets.roles as role (role.value)}
              <option value={role.value}>
                {role.label} ({role.count})
              </option>
            {/each}
          </select>
        </label>
      {/if}

      {#if facets.ancestries.length > 0}
        <label class="space-y-1 block">
          <span
            class="block font-mono text-micro font-bold uppercase tracking-[0.18em] text-theme-text"
          >
            Ancestry
          </span>
          <select
            aria-label="Filter by ancestry"
            bind:value={selectedAncestry}
            class="w-full rounded-xl border border-theme-text/75 bg-theme-bg px-3 py-2 text-xs text-theme-text focus:border-theme-text focus:outline-2 focus:outline-offset-1 focus:outline-theme-text"
          >
            <option value="all">
              All ancestries ({facets.ancestries.length})
            </option>
            {#each facets.ancestries as ancestry (ancestry.value)}
              <option value={ancestry.value}>
                {ancestry.label} ({ancestry.count})
              </option>
            {/each}
          </select>
        </label>
      {/if}
    </div>
  </div>

  <div
    class="flex flex-wrap items-center justify-between gap-2 border-t border-theme-border/50 pt-3 text-xs text-theme-text"
  >
    <span>
      Showing <strong class="font-semibold text-theme-text"
        >{filteredCount}</strong
      >
      of {totalCount} portraits
    </span>
    {#if hasActiveFilters}
      <button
        type="button"
        onclick={onReset}
        class="inline-flex items-center gap-1.5 font-semibold text-theme-text underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text cursor-pointer"
      >
        <span aria-hidden="true" class="icon-[lucide--rotate-ccw] h-3.5 w-3.5"
        ></span>
        Reset filters
      </button>
    {/if}
  </div>
</section>
