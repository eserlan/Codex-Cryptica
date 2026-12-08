<script lang="ts">
  /** Sortable vault table for the operator inventory. Rows open a panel. */
  import {
    formatLastActive,
    formatMegabytes,
    sortVaults,
    type SortDirection,
    type VaultInventoryRow,
    type VaultSortKey,
  } from "#lib/services/admin/vault-inventory.js";

  let {
    rows,
    showStatus,
    selectedId,
    onselect,
  }: {
    rows: VaultInventoryRow[];
    showStatus: boolean;
    selectedId: string | null;
    onselect: (row: VaultInventoryRow) => void;
  } = $props();

  const columns: { key: VaultSortKey; label: string; numeric: boolean }[] = [
    { key: "title", label: "Vault", numeric: false },
    { key: "sizeBytes", label: "Size", numeric: true },
    { key: "entityCount", label: "Entities", numeric: true },
    { key: "lastActiveAt", label: "Last active", numeric: false },
  ];

  let sortKey = $state<VaultSortKey>("lastActiveAt");
  let sortDirection = $state<SortDirection>("desc");
  const visible = $derived(sortVaults(rows, sortKey, sortDirection));

  const statusLabels = {
    disable: { label: "Disabled", tone: "font-bold text-theme-text" },
    delist: { label: "Delisted", tone: "font-bold text-theme-text" },
    live: { label: "Live", tone: "text-theme-text" },
  };

  function sortBy(key: VaultSortKey) {
    if (sortKey === key) {
      sortDirection = sortDirection === "asc" ? "desc" : "asc";
    } else {
      sortKey = key;
      sortDirection = key === "title" ? "asc" : "desc";
    }
  }

  function ariaSort(key: VaultSortKey) {
    if (sortKey !== key) return "none";
    return sortDirection === "asc" ? "ascending" : "descending";
  }
</script>

{#snippet sortHeader(column: (typeof columns)[number])}
  <th
    scope="col"
    aria-sort={ariaSort(column.key)}
    class="px-2 py-2 {column.numeric ? 'text-right' : ''}"
  >
    <button
      type="button"
      class="inline-flex items-center gap-1 font-bold hover:text-theme-text"
      onclick={() => sortBy(column.key)}
    >
      {column.label}
      {#if sortKey === column.key}
        <span
          class="{sortDirection === 'asc'
            ? 'icon-[lucide--chevron-up]'
            : 'icon-[lucide--chevron-down]'} h-3 w-3"
          aria-hidden="true"
        ></span>
      {/if}
    </button>
  </th>
{/snippet}

{#snippet vaultRow(vault: VaultInventoryRow)}
  {@const status = statusLabels[vault.suspension ?? "live"]}
  <tr
    class="border-b border-theme-border/40 {selectedId === vault.id
      ? 'bg-theme-bg/60'
      : ''}"
    data-testid="inventory-row"
  >
    <td class="px-2 py-2">
      <button
        type="button"
        class="text-left hover:underline"
        aria-label="Open {vault.title}"
        onclick={() => onselect(vault)}
      >
        <div class="font-bold">{vault.title}</div>
        <div class="text-xs text-theme-text">{vault.id}</div>
      </button>
    </td>
    <td class="px-2 py-2 text-right whitespace-nowrap">
      {formatMegabytes(vault.sizeBytes)}
    </td>
    <td class="px-2 py-2 text-right">{vault.entityCount ?? "—"}</td>
    <td class="px-2 py-2 whitespace-nowrap">
      {formatLastActive(vault.lastActiveAt)}
    </td>
    {#if showStatus}
      <td class="px-2 py-2"><span class={status.tone}>{status.label}</span></td>
    {/if}
  </tr>
{/snippet}

<div class="mt-3 overflow-x-auto">
  <table class="w-full border-collapse text-left">
    <thead>
      <tr class="border-b border-theme-border text-xs text-theme-text">
        {#each columns as column (column.key)}
          {@render sortHeader(column)}
        {/each}
        {#if showStatus}
          <th scope="col" class="px-2 py-2 font-bold">Status</th>
        {/if}
      </tr>
    </thead>
    <tbody>
      {#each visible as vault (vault.id)}
        {@render vaultRow(vault)}
      {/each}
    </tbody>
  </table>
</div>
