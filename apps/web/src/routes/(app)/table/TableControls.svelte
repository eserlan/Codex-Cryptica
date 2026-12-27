<script lang="ts">
  /* eslint-disable svelte/no-useless-mustaches -- Class expressions retain contrast-review notes for unchanged styles. */
  import type { TableFilters } from "./table-filters.svelte.js";
  import EntityTableSearch from "#lib/components/table/EntityTableSearch.svelte";
  import TableViewPresets from "#lib/components/table/TableViewPresets.svelte";
  import VaultAuditPanel from "#lib/components/table/VaultAuditPanel.svelte";
  import type { VaultAuditCounts } from "#lib/components/table/vaultAudit.js";
  import type { VaultDistributionSummary } from "#lib/components/table/vaultDistribution.js";
  import type { SortKey } from "#lib/components/table/entityTableSort.js";
  import TableFilterBar from "./TableFilterBar.svelte";
  import TablePhoneMenu, {
    type TablePhoneMenuItem,
  } from "./TablePhoneMenu.svelte";
  let {
    filters,
    vaultId,
    graphHref,
    typeCounts,
    incompleteCount,
    auditCounts,
    distributionSummary,
    searchStatusMessage,
  }: {
    filters: TableFilters;
    vaultId: string;
    graphHref: string;
    typeCounts: Map<string, number>;
    incompleteCount: number;
    auditCounts: VaultAuditCounts;
    distributionSummary: VaultDistributionSummary;
    searchStatusMessage: string | null;
  } = $props();
  const hasFilterPanel = $derived(
    typeCounts.size > 0 ||
      filters.labelFilters.size > 0 ||
      filters.hasActiveFilters,
  );

  let showSavedViews = $state(false);

  /** `notes` describe the order: ascending first, then descending. */
  const SORT_CHOICES: {
    id: SortKey;
    label: string;
    icon: string;
    notes: [string, string];
  }[] = [
    {
      id: "title",
      label: "Name",
      icon: "icon-[lucide--case-sensitive]",
      notes: ["A to Z", "Z to A"],
    },
    {
      id: "type",
      label: "Type",
      icon: "icon-[lucide--shapes]",
      notes: ["A to Z", "Z to A"],
    },
    {
      id: "connections",
      label: "Connections",
      icon: "icon-[lucide--link]",
      notes: ["Fewest first", "Most first"],
    },
    {
      id: "modified",
      label: "Last changed",
      icon: "icon-[lucide--clock]",
      notes: ["Oldest first", "Newest first"],
    },
  ];
  const sortItems = $derived<TablePhoneMenuItem[]>(
    SORT_CHOICES.map(({ id, label, icon, notes }) => ({
      id,
      label,
      icon,
      checked: filters.sort.key === id,
      note: notes[filters.sort.direction === "asc" ? 0 : 1],
      onSelect: () => filters.chooseSort(id),
    })),
  );
  const moreItems = $derived<TablePhoneMenuItem[]>([
    {
      id: "audit",
      label: filters.showAuditPanel ? "Close audit" : "Audit",
      icon: "icon-[lucide--clipboard-check]",
      onSelect: filters.toggleAuditPanel,
    },
    {
      id: "saved-views",
      label: "Saved views",
      icon: "icon-[lucide--bookmark]",
      onSelect: () => (showSavedViews = true),
    },
    {
      id: "graph",
      label: "View as graph",
      icon: "icon-[lucide--network]",
      href: graphHref,
    },
  ]);
</script>

<!-- Controls -->
<div class="flex shrink-0 flex-col gap-2.5 md:gap-3">
  <div class="relative flex items-center gap-1.5 md:gap-3">
    <div
      class="flex min-w-0 flex-1 md:max-w-md"
      data-testid="entity-table-search-row"
    >
      <EntityTableSearch
        bind:searchQuery={filters.searchQuery}
        bind:labelFilters={filters.labelFilters}
        onSearchChange={filters.setSearchQuery}
      />
    </div>

    <!-- Phone controls: icons only, so they fit beside the search box. -->
    <button
      type="button"
      onclick={() => (filters.showMobileFilters = !filters.showMobileFilters)}
      title="Filters"
      aria-label={filters.activeFilterCount > 0
        ? `Filters, ${filters.activeFilterCount} active`
        : "Filters"}
      aria-expanded={filters.showMobileFilters}
      aria-controls={hasFilterPanel ? "entity-table-filter-panel" : undefined}
      data-testid="entity-table-mobile-filters-toggle"
      class="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border bg-theme-surface text-theme-text transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-text md:hidden {filters.showMobileFilters ||
      filters.activeFilterCount > 0
        ? 'border-theme-primary'
        : 'border-theme-text/75'}"
    >
      <span class="icon-[lucide--filter] h-4 w-4" aria-hidden="true"></span>
      {#if filters.activeFilterCount > 0}
        <span
          class={// ui-check-ignore: Colours copied unchanged from the table route during decomposition.
          "absolute -right-1 -top-1 min-w-5 rounded-full bg-theme-primary px-1 text-center text-xs font-bold text-theme-bg"}
          data-testid="entity-table-active-filter-badge"
        >
          {filters.activeFilterCount}
        </span>
      {/if}
    </button>
    <TablePhoneMenu
      id="table-phone-sort"
      label="Sort"
      icon="icon-[lucide--arrow-up-down]"
      items={sortItems}
    />
    <TablePhoneMenu
      id="table-phone-more"
      label="More"
      icon="icon-[lucide--ellipsis]"
      items={moreItems}
    />

    <!-- Desktop Incomplete only toggle -->
    <button
      type="button"
      onclick={filters.toggleIncompleteOnly}
      aria-pressed={filters.showIncompleteOnly}
      data-testid="entity-table-incomplete-filter"
      class="hidden md:inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/40 {filters.showIncompleteOnly
        ? /* ui-check-ignore: Colours copied unchanged from the table route during decomposition. */ 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-400'
        : /* ui-check-ignore: Colours copied unchanged from the table route during decomposition. */ 'border-theme-border bg-theme-surface text-theme-muted hover:border-amber-500/50 hover:text-theme-text'}"
    >
      <span class="icon-[lucide--alert-circle] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Incomplete only
      <span
        class="rounded-full px-1.5 py-0.2 text-xs {filters.showIncompleteOnly
          ? /* ui-check-ignore: Colours copied unchanged from the table route during decomposition. */ 'bg-amber-500/20 text-amber-600 dark:text-amber-400 font-bold'
          : /* ui-check-ignore: Colours copied unchanged from the table route during decomposition. */ 'bg-theme-border text-theme-muted'}"
      >
        {incompleteCount}
      </span>
    </button>

    <!-- Desktop Audit toggle -->
    <button
      type="button"
      onclick={filters.toggleAuditPanel}
      aria-pressed={filters.showAuditPanel}
      aria-expanded={filters.showAuditPanel}
      aria-controls={filters.showAuditPanel ? "vault-audit-panel" : undefined}
      data-testid="entity-table-audit-toggle"
      class="hidden md:inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/40 {filters.showAuditPanel
        ? /* ui-check-ignore: Colours copied unchanged from the table route during decomposition. */ 'border-theme-primary bg-theme-primary/15 text-theme-primary'
        : /* ui-check-ignore: Colours copied unchanged from the table route during decomposition. */ 'border-theme-border bg-theme-surface text-theme-muted hover:border-theme-primary/50 hover:text-theme-text'}"
    >
      <span
        class="icon-[lucide--clipboard-check] h-3.5 w-3.5"
        aria-hidden="true"
      ></span>
      Audit
    </button>

    <TableViewPresets
      activeVaultId={vaultId}
      currentFilterState={filters}
      bind:isOpen={showSavedViews}
      onApplyPreset={filters.handleApplyPreset}
      onResetFilters={filters.handleResetFilters}
    />
  </div>

  {@render auditPanel()}

  {#if searchStatusMessage}
    <p
      class={// ui-check-ignore: Colours copied unchanged from the table route during decomposition.
      "text-xs text-theme-muted"}
      aria-live="polite"
    >
      {searchStatusMessage}
    </p>
  {/if}

  <TableFilterBar {filters} {typeCounts} {incompleteCount} {hasFilterPanel} />
</div>

{#snippet auditPanel()}
  {#if filters.showAuditPanel}
    <VaultAuditPanel
      counts={auditCounts}
      {distributionSummary}
      activeTypeFilter={filters.typeFilters.size === 1
        ? Array.from(filters.typeFilters)[0]
        : null}
      activeLabelFilter={filters.labelFilters.size === 1
        ? Array.from(filters.labelFilters)[0]
        : null}
      activeLabelMode={filters.columnFilters.labelMode ?? null}
      activeTab={filters.auditPanelTab}
      onTabChange={(tab) => (filters.auditPanelTab = tab)}
      onSelectCategory={filters.handleSelectDistributionCategory}
      onSelectLabel={filters.handleSelectDistributionLabel}
      onSelectUnlabelled={filters.handleSelectDistributionUnlabelled}
      activePresetId={filters.activeAuditPresetId}
      onApplyPreset={filters.handleApplyAuditPreset}
      onDrillDown={filters.handleAuditDrillDown}
      onClose={() => (filters.showAuditPanel = false)}
    />
  {/if}
{/snippet}
