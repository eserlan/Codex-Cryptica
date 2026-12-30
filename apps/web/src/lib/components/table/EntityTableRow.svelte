<script lang="ts">
  /* eslint-disable svelte/no-useless-mustaches -- Class expressions retain inline ui-check-ignore notes for preserved colours (#5525). */
  import { resolve } from "$app/paths";
  import type { Entity } from "schema";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { categories } from "#lib/stores/categories.svelte.js";
  import { getIconClass } from "#lib/utils/icon.js";
  import { buildGuestEntityUrl } from "#lib/services/publishing/guest-link.js";
  import { entitySnippet } from "./entityTableSnippet";
  import {
    getEntityCreatedAt,
    getEntityLabels,
    getEntityModifiedAt,
    type ConnectionSummary,
  } from "./entityTableSort";

  let {
    entity,
    vaultId,
    selected = false,
    showIncompleteOnly = false,
    onToggleSelect,
    connectionSummary,
    onFilterType,
    onFilterLabel,
    activeLabels,
    onContextMenu,
  }: {
    entity: Entity;
    vaultId: string;
    selected?: boolean;
    showIncompleteOnly?: boolean;
    onToggleSelect?: (
      id: string,
      options?: { shift?: boolean; ctrl?: boolean },
    ) => void;
    connectionSummary: ConnectionSummary;
    onFilterType?: (type: string) => void;
    onFilterLabel?: (label: string) => void;
    activeLabels?: Set<string>;
    onContextMenu?: (id: string, x: number, y: number) => void;
  } = $props();

  const cat = $derived(categories.getCategory(entity.type));
  // Type accent: colored left border so entity types stay scannable at a
  // glance in Table view too, matching the List view treatment (#2329).
  const typeColor = $derived(cat?.color ?? null);
  // In guest mode the entity popout route can't resolve the snapshot, so the
  // title link falls back to the guest page (clicks are intercepted anyway).
  const href = $derived(
    sessionModeStore.isGuestMode
      ? buildGuestEntityUrl(vaultId, entity.id, "")
      : resolve("/(app)/vault/[id]/entity/[entityId]", {
          id: vaultId,
          entityId: entity.id,
        }),
  );

  const snippet = $derived(entitySnippet(entity));
  const chips = $derived(getEntityLabels(entity).slice(0, 3));
  const extraChips = $derived(
    Math.max(0, getEntityLabels(entity).length - chips.length),
  );
  const createdAt = $derived(getEntityCreatedAt(entity));
  const modifiedAt = $derived(getEntityModifiedAt(entity));

  function formatDate(ts: number | undefined): string {
    if (!ts) return "";
    return new Date(ts).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  // Open the zen detail view in place so closing it returns directly to the
  // active table view with filters, scroll, and selection intact (#3204).
  function openEntity() {
    vault.selectedEntityId = entity.id;
    modalUIStore.openZenMode(entity.id);
  }

  // Whole-row selection toggle
  function handleRowClick(event: MouseEvent) {
    const target = event.target as HTMLElement;
    if (target.closest("a")) return; // let the title link handle it
    if (target.closest("button")) return; // let filter chips handle it
    if (target.closest("[data-row-select]")) return; // let the checkbox toggle
    onToggleSelect?.(entity.id, {
      shift: event.shiftKey,
      ctrl: event.ctrlKey || event.metaKey,
    });
  }

  function handleTitleClick(event: MouseEvent) {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.button !== 0
    ) {
      // Let the browser handle modifier-clicks (open in new tab/window).
      return;
    }
    event.preventDefault();
    openEntity();
  }

  function handleContextMenu(event: MouseEvent) {
    event.preventDefault();
    onContextMenu?.(entity.id, event.clientX, event.clientY);
  }
</script>

<tr
  class="relative grid min-h-14 grid-cols-[auto_1fr_auto] content-center items-center gap-x-2.5 px-3 py-2 md:static md:table-row md:p-0 group cursor-pointer border-b border-theme-border/60 transition-colors hover:bg-theme-primary/5 {selected
    ? 'bg-theme-primary/10'
    : ''}"
  style:border-left-width={typeColor ? "3px" : null}
  style:border-left-color={typeColor}
  data-testid="entity-table-row"
  data-selected={selected}
  onclick={handleRowClick}
  ondblclick={openEntity}
  oncontextmenu={handleContextMenu}
>
  <!-- Select -->
  <td class="hidden md:table-cell px-3 py-2 align-top" data-row-select>
    <label
      class="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center"
    >
      <input
        type="checkbox"
        checked={selected}
        onchange={() => onToggleSelect?.(entity.id)}
        aria-label="Select {entity.title}"
        data-testid="entity-table-row-select"
        class="h-4 w-4 cursor-pointer accent-theme-primary"
      />
    </label>
  </td>

  <!-- Name -->
  <td class="p-0 md:table-cell md:px-3 md:py-2 align-top min-w-0">
    <!-- On a phone the link covers the row, so a tap anywhere opens the entry. -->
    <a
      {href}
      onclick={handleTitleClick}
      class={// ui-check-ignore: Existing colours preserved; target-size-only change (#5525).
      "font-header text-sm font-semibold text-theme-text hover:text-theme-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/40 rounded flex items-center min-w-0 after:absolute after:inset-0 md:inline-flex md:min-h-6 md:after:hidden"}
      data-testid="entity-table-row-link"
    >
      <span class="truncate md:whitespace-normal md:overflow-visible">
        {entity.title}
      </span>
    </a>
  </td>

  <!-- Type -->
  <td
    class="order-first p-0 md:table-cell md:px-3 md:py-2 align-top whitespace-nowrap"
  >
    <span
      class="flex md:hidden"
      style:color={cat?.color}
      data-testid="entity-table-row-type-icon"
    >
      <span
        role="img"
        aria-label={cat?.label ?? (entity.type || "note")}
        class="{cat
          ? getIconClass(cat.icon)
          : 'icon-[lucide--file-text]'} h-4 w-4"
      ></span>
    </span>
    {#if onFilterType}
      <button
        type="button"
        onclick={() => onFilterType(entity.type)}
        title="Filter by {cat?.label ?? entity.type}"
        data-testid="entity-table-row-type-filter"
        class={// ui-check-ignore: Existing colours preserved; target-size-only change (#5525).
        "hidden md:inline-flex md:min-h-6 items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/40 rounded-full"}
      >
        <span
          class={// ui-check-ignore: Existing colours preserved; target-size-only change (#5525).
          `inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium hover:bg-theme-surface ${
            cat
              ? ""
              : /* ui-check-ignore: Existing colours preserved; target-size-only change (#5525). */ "border-theme-border text-theme-muted"
          }`}
          style={cat
            ? `border-color: ${cat.color}55; color: ${cat.color};`
            : ""}
        >
          {#if cat}
            <span
              class="{getIconClass(cat.icon)} h-3.5 w-3.5"
              aria-hidden="true"
            ></span>
          {/if}
          {cat?.label ?? (entity.type || "note")}
        </span>
      </button>
    {:else if cat}
      <span
        class="hidden md:inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium"
        style="border-color: {cat.color}55; color: {cat.color};"
      >
        <span class="{getIconClass(cat.icon)} h-3.5 w-3.5" aria-hidden="true"
        ></span>
        {cat.label}
      </span>
    {:else}
      <span
        class={// ui-check-ignore: Existing colours preserved; phone layout change only.
        "hidden text-xs text-theme-muted md:inline"}>{entity.type}</span
      >
    {/if}
  </td>

  <!-- Connections -->
  <td
    class={// ui-check-ignore: Existing colours preserved; phone layout change only.
    "p-0 md:table-cell md:px-3 md:py-2 align-top whitespace-nowrap text-xs text-theme-muted/90"}
    data-testid="entity-table-connections-{entity.id}"
  >
    <span
      role="img"
      aria-label="Connections"
      class="icon-[lucide--link] mr-0.5 inline-block h-3 w-3 align-[-1px] md:hidden"
    ></span>
    {#if connectionSummary.total > 0}
      <span class="font-medium text-theme-text">{connectionSummary.total}</span>
      <span
        class={// ui-check-ignore: Existing colours preserved; phone layout change only.
        "hidden text-theme-muted md:inline"}
      >
        {connectionSummary.inbound} in · {connectionSummary.outbound} out
      </span>
    {:else if showIncompleteOnly}
      <span
        class="inline-block rounded bg-amber-500/10 px-1.5 py-0.5 text-xs font-semibold text-amber-600 dark:text-amber-400"
        >0 connections</span
      >
    {:else}
      <span class="font-medium text-theme-text">0</span>
    {/if}
  </td>

  <!-- Summary snippet -->
  <td
    class="col-span-2 col-start-2 min-w-0 p-0 md:table-cell md:px-3 md:py-2 align-top"
  >
    {#if snippet}
      <span
        class={// ui-check-ignore: Existing colours preserved; phone layout change only.
        "line-clamp-1 text-xs text-theme-muted/90 md:line-clamp-2"}
        >{snippet}</span
      >
    {:else if showIncompleteOnly}
      <span
        class="inline-block rounded bg-amber-500/10 px-1.5 py-0.5 text-xs font-semibold text-amber-600 dark:text-amber-400"
        aria-label="No summary">Missing summary</span
      >
    {:else}
      <span class="text-theme-muted/50 hidden md:inline" aria-label="No summary"
        >—</span
      >
    {/if}
  </td>

  <!-- Labels -->
  <td class="hidden md:table-cell px-3 py-2 align-top">
    {#if chips.length}
      <span class="flex flex-wrap gap-1.5">
        {#each chips as chip (chip)}
          {#if onFilterLabel}
            <button
              type="button"
              onclick={() => onFilterLabel(chip)}
              title="Filter by {chip}"
              data-testid="entity-table-row-label-filter"
              class="inline-flex min-h-6 items-center text-xs px-2 py-0.5 rounded-md font-semibold transition-all border cursor-pointer {activeLabels?.has(
                chip,
              )
                ? 'bg-theme-primary text-theme-bg border-theme-primary shadow-sm'
                : chip.toLowerCase() === 'chatty'
                  ? 'bg-theme-secondary/20 text-theme-secondary border-theme-secondary/35 hover:border-theme-secondary/60 hover:bg-theme-secondary/30'
                  : 'bg-theme-primary/20 text-theme-primary border-theme-primary/35 hover:border-theme-primary/60 hover:bg-theme-primary/30'} focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-theme-accent/40"
              >{chip}</button
            >
          {:else}
            <span
              class="inline-flex min-h-6 items-center text-xs px-2 py-0.5 rounded-md font-semibold border {activeLabels?.has(
                chip,
              )
                ? 'bg-theme-primary text-theme-bg border-theme-primary shadow-sm'
                : 'border-theme-primary/35 bg-theme-primary/20 text-theme-primary'}"
              >{chip}</span
            >
          {/if}
        {/each}
        {#if extraChips > 0}
          <span class="text-xs text-theme-text font-semibold flex items-center"
            >+{extraChips}</span
          >
        {/if}
      </span>
    {:else if showIncompleteOnly}
      <span
        class="inline-block rounded bg-amber-500/10 px-1.5 py-0.5 text-xs font-semibold text-amber-600 dark:text-amber-400"
        aria-label="No labels">No labels</span
      >
    {:else}
      <span class="text-theme-muted/50" aria-label="No labels">—</span>
    {/if}
  </td>

  <!-- Created -->
  <td
    class="hidden md:table-cell px-3 py-2 align-top whitespace-nowrap text-xs text-theme-muted/90"
  >
    {#if createdAt}
      {formatDate(createdAt)}
    {:else}
      <span class="text-theme-muted/50" aria-label="No created date">—</span>
    {/if}
  </td>

  <!-- Modified -->
  <td
    class="hidden md:table-cell px-3 py-2 align-top whitespace-nowrap text-xs text-theme-muted/90"
  >
    {#if modifiedAt}
      {formatDate(modifiedAt)}
    {:else}
      <span class="text-theme-muted/50" aria-label="No modified date">—</span>
    {/if}
  </td>
</tr>
