<script lang="ts">
  /* eslint-disable svelte/no-useless-mustaches -- Class expressions retain contrast-review notes for unchanged styles. */
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { categories } from "#lib/stores/categories.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { readVaultBootSnapshot } from "#lib/stores/vault/boot-diagnostics.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { guestVault } from "#lib/stores/guest-vault.svelte.js";
  import {
    filterEntities,
    countEntityTypes,
  } from "#lib/components/explorer/entityListFiltering.js";
  import { EntityContentSearch } from "#lib/components/explorer/entity-content-search.svelte.js";
  import { searchService } from "@codex/search-orchestrator";
  import EntityTable from "#lib/components/table/EntityTable.svelte";
  import TableContextMenu from "#lib/components/table/TableContextMenu.svelte";
  import { computeVaultAuditCounts } from "#lib/components/table/vaultAudit.js";
  import { computeVaultDistribution } from "#lib/components/table/vaultDistribution.js";
  import { sortEntities } from "#lib/components/table/entityTableSort.js";
  import EmptyState from "#lib/components/ui/EmptyState.svelte";
  import VaultStartupRecovery from "#lib/components/vault/VaultStartupRecovery.svelte";
  import {
    computeConnectionCounts,
    countIncompleteEntities,
  } from "./table-data.js";
  import { TableFilters } from "./table-filters.svelte.js";
  import { TableSelection } from "./table-selection.svelte.js";
  import { TablePerformance } from "./table-performance.js";
  import TableControls from "./TableControls.svelte";
  import TableSelectionToolbar from "./TableSelectionToolbar.svelte";

  // Peer view (like /map, /timeline): reads the already-active vault from the store.
  const vaultId = $derived(vault.activeVaultId);
  const totalEntities = $derived(vault.allEntities.length);
  const boot = $derived(readVaultBootSnapshot(vault.bootDiagnostics));
  const hasBootFault = $derived(
    !vault.isGuest &&
      (boot.status === "failed" || boot.status === "timed_out") &&
      (!vault.isInitialized || totalEntities === 0),
  );
  const isTableLoading = $derived(
    !vault.isInitialized ||
      (!vault.isGuest && totalEntities === 0 && boot.status === "booting"),
  );
  const hasVaultError = $derived(
    !vault.isGuest && vault.status === "error" && totalEntities === 0,
  );
  const tableViewState = $derived.by(() => {
    if (hasBootFault) {
      return boot.status === "timed_out" ? "vault-stalled" : "vault-failed";
    }
    if (isTableLoading) return "loading";
    if (hasVaultError) return "vault-error";
    if (!vaultId) return "no-vault";
    if (totalEntities === 0) return "empty";
    return "ready";
  });
  const performance: TablePerformance = new TablePerformance(() => ({
    entityCount: totalEntities,
    resultCount: rows.length,
  }));
  const filters = new TableFilters(performance.measure);
  const contentSearch = new EntityContentSearch(() => searchService);
  contentSearch.connect(
    () => filters.searchQuery,
    () => totalEntities,
  );

  const connectionCounts = $derived(
    computeConnectionCounts(vault.allEntities, vault.inboundConnections ?? {}),
  );
  const incompleteCount = $derived(
    countIncompleteEntities(vault.allEntities, connectionCounts),
  );
  const auditCounts = $derived(
    computeVaultAuditCounts(vault.allEntities, connectionCounts),
  );
  const typeCounts = $derived(
    countEntityTypes(vault.allEntities, {
      allowedTypes: null,
      showDraftsOnly: false,
    }),
  );
  const filtered = $derived(
    filterEntities(vault.allEntities, {
      searchQuery: filters.searchQuery,
      typeFilters: filters.typeFilters,
      labelFilters: filters.labelFilters,
      allowedTypes: null,
      showDraftsOnly: false,
      textMatchIds: contentSearch.textMatchIds,
      textSearchPending: contentSearch.textSearchPending,
      textSearchUnavailable: contentSearch.textSearchUnavailable,
      showIncompleteOnly: filters.showIncompleteOnly,
      columnFilters: filters.columnFilters,
      connectionCounts,
    }),
  );
  const distributionSummary = $derived(
    computeVaultDistribution(vault.allEntities, filtered, categories.list),
  );

  const rows = $derived(sortEntities(filtered, filters.sort, connectionCounts));
  const selection = new TableSelection(() => rows);
  const graphHref = $derived(
    sessionModeStore.isGuestMode && guestVault.publishId
      ? resolve("/(app)/guest/[publishId]", { publishId: guestVault.publishId })
      : resolve("/(app)"),
  );

  $effect(() =>
    filters.syncAuditMode(
      page.url.searchParams.get("mode"),
      page.url.searchParams.get("audit"),
    ),
  );
  let previousVaultId: string | null = null;
  $effect(() => {
    const currentVaultId = vaultId ?? null;
    if (previousVaultId !== null && previousVaultId !== currentVaultId) {
      filters.resetForVaultChange();
    }
    previousVaultId = currentVaultId;
  });
  $effect(() => {
    if (vault.isInitialized && vaultId) performance.recordOpen();
  });
  // Filtering resets selection; sorting retains the same selected ids.
  $effect(() => {
    void filters.searchQuery;
    void filters.typeFilters;
    void filters.labelFilters;
    void filters.showIncompleteOnly;
    void filters.columnFilters;
    selection.reset();
  });
</script>

<svelte:head><title>Entity Table</title></svelte:head>
<svelte:window onkeydown={selection.handleKeyDown} />

<div
  class="flex h-full flex-col gap-3 overflow-y-auto bg-theme-bg p-3 sm:p-4 md:gap-4 md:overflow-visible md:p-6"
  style:background-image="var(--bg-texture-overlay)"
>
  <!-- The view icons above already say "Table" on a phone, so only screen
       readers get the heading there. -->
  <header
    class="sr-only md:not-sr-only md:flex md:items-start md:justify-between md:gap-3"
  >
    <div class="flex flex-col gap-0.5 md:gap-1">
      <h1 class="font-header text-lg font-bold text-theme-text">Table</h1>
      <p
        class={// ui-check-ignore: Existing colours preserved; phone layout change only.
        "text-xs text-theme-muted hidden md:block"}
      >
        Browse, filter, and sort every entity in this vault.
      </p>
    </div>

    <a
      href={graphHref}
      class="hidden md:flex md:min-h-8 md:h-8 flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-theme-border-interactive bg-theme-surface px-2.5 text-xs font-semibold text-theme-text transition hover:border-theme-primary hover:bg-theme-primary/10"
      data-testid="table-browse-as-graph"
      title="Browse the same entities as a knowledge graph"
    >
      <span aria-hidden="true" class="icon-[lucide--network] h-4 w-4"></span>
      View as graph
    </a>
  </header>

  {#if tableViewState === "vault-stalled" || tableViewState === "vault-failed" || tableViewState === "vault-error"}
    <div class="flex flex-1 items-center justify-center p-4">
      <VaultStartupRecovery
        mode={tableViewState === "vault-stalled"
          ? "vault-stalled"
          : "vault-failed"}
        area="tables"
        phase={boot.phase}
        errorCode={boot.errorCode ??
          (tableViewState === "vault-error" ? "vault_load_failed" : undefined)}
        isRetrying={false}
        diagnosticSummary={boot.summary}
        onRetry={() => vault.retryInit?.()}
      />
    </div>
  {:else if tableViewState === "loading"}
    <div
      class="flex flex-1 items-center justify-center text-sm text-theme-muted"
      data-testid="entity-table-loading"
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--loader-circle] mr-2 h-4 w-4 animate-spin"
      ></span>
      Loading vault…
    </div>
  {:else if tableViewState === "no-vault"}
    <EmptyState
      icon="icon-[lucide--table]"
      headline="No vault open"
      body="Open a vault to browse its entities in table view."
    />
  {:else if tableViewState === "empty"}
    <EmptyState
      icon="icon-[lucide--table]"
      headline="No entities yet"
      body="Create entities in this vault and they'll show up here as rows."
    />
  {:else if vaultId}
    <TableControls
      {filters}
      {vaultId}
      {graphHref}
      {typeCounts}
      {incompleteCount}
      {auditCounts}
      {distributionSummary}
      searchStatusMessage={contentSearch.statusMessage}
    />

    <!-- Results. On a phone the whole page scrolls, so the search row makes
         way for entries; on a desktop only the results do. -->
    <div class="shrink-0 md:min-h-0 md:shrink md:flex-1 md:overflow-auto">
      {#if rows.length === 0}
        <EmptyState
          icon="icon-[lucide--search-x]"
          headline="No matching entities"
          body="Try a different search or clear your filters."
          cta="Clear filters"
          onCta={filters.clearFilters}
        />
      {:else}
        <TableSelectionToolbar
          selectedCount={selection.selectedVisible.length}
          resultCount={rows.length}
          isGuest={vault.isGuest}
          onLabels={selection.openBulkLabels}
          onReport={selection.openBulkReport}
          onClear={selection.clearSelection}
        />
        <EntityTable
          entities={rows}
          {vaultId}
          sort={filters.sort}
          {connectionCounts}
          showIncompleteOnly={filters.showIncompleteOnly}
          columnFilters={filters.columnFilters}
          activeLabels={filters.labelFilters}
          onUpdateColumnFilters={filters.handleUpdateColumnFilters}
          onSort={filters.handleSort}
          selectedIds={selection.selectedIds}
          allSelected={selection.allSelected}
          someSelected={selection.someSelected}
          onToggleRow={selection.toggleRow}
          onToggleAll={selection.toggleAll}
          onFilterType={filters.toggleType}
          onFilterLabel={(label, event) =>
            filters.toggleLabel(
              label,
              Boolean(event?.ctrlKey || event?.metaKey),
            )}
          onRowContextMenu={selection.handleRowContextMenu}
        />
      {/if}
    </div>
  {/if}
</div>

{#if selection.contextMenu}
  <TableContextMenu
    x={selection.contextMenu.x}
    y={selection.contextMenu.y}
    selectedIds={selection.contextMenu.targetIds}
    onManageLabels={selection.handleManageLabels}
    onChangeType={selection.handleChangeType}
    onDelete={selection.handleDeleteSelected}
    onClose={selection.closeContextMenu}
  />
{/if}
