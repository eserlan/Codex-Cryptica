<script lang="ts">
  import type { OneShotParentCandidate } from "#lib/services/generators/one-shot-materialise-types.js";

  import { buildEntityOptionLabels } from "./one-shot-option-labels.js";

  const PARENT_OPTION_LIMIT = 48;

  let {
    candidates = [],
    parentId = "",
    busy = false,
    inputClass,
    onSelect,
  }: {
    candidates?: readonly OneShotParentCandidate[];
    parentId?: string;
    busy?: boolean;
    inputClass: string;
    onSelect: (nextId: string) => void;
  } = $props();

  let searchQuery = $state("");
  let visibleLimit = $state(PARENT_OPTION_LIMIT);

  const optionLabels = $derived(buildEntityOptionLabels(candidates));
  const normalizedQuery = $derived(searchQuery.trim().toLowerCase());
  const filteredCandidates = $derived(
    normalizedQuery
      ? candidates.filter((c) =>
          c.title.toLowerCase().includes(normalizedQuery),
        )
      : candidates,
  );
  const slicedCandidates = $derived(filteredCandidates.slice(0, visibleLimit));
  const pinnedSelected = $derived.by(() => {
    if (!parentId) return null;
    if (slicedCandidates.some((c) => c.id === parentId)) return null;
    return candidates.find((c) => c.id === parentId) ?? null;
  });
</script>

<div class="flex flex-col gap-1">
  <label for="one-shot-parent-select" class="text-helper text-chrome-muted">
    Save under (parent entry)
  </label>

  {#if candidates.length > 0}
    <input
      type="search"
      class={inputClass}
      value={searchQuery}
      disabled={busy}
      placeholder="Filter parent entries..."
      aria-label="Filter choices"
      data-testid="one-shot-parent-filter"
      oninput={(e) => {
        searchQuery = e.currentTarget.value;
        visibleLimit = PARENT_OPTION_LIMIT;
      }}
    />
  {/if}

  <select
    id="one-shot-parent-select"
    aria-label="Save under (parent entry)"
    class={inputClass}
    value={parentId}
    disabled={busy}
    onchange={(e) => onSelect(e.currentTarget.value)}
    data-testid="one-shot-parent-select"
  >
    <option value="">Vault root</option>
    {#if pinnedSelected}
      <option value={pinnedSelected.id}>
        {optionLabels.get(pinnedSelected.id)}
      </option>
    {/if}
    {#each slicedCandidates as candidate (candidate.id)}
      <option value={candidate.id}>
        {optionLabels.get(candidate.id)}
      </option>
    {/each}
  </select>

  {#if normalizedQuery !== "" && filteredCandidates.length === 0}
    <p
      class="text-helper text-chrome-muted"
      data-testid="one-shot-parent-empty"
    >
      No matching parent entries.
    </p>
  {:else if candidates.length > PARENT_OPTION_LIMIT || slicedCandidates.length < filteredCandidates.length}
    <div
      class="flex flex-wrap items-center justify-between gap-2 text-helper text-chrome-muted"
      data-testid="one-shot-parent-pagination"
    >
      <span>
        Showing {slicedCandidates.length} of {filteredCandidates.length}{normalizedQuery
          ? ` (${candidates.length} total)`
          : ""} — filter to narrow
      </span>
      {#if slicedCandidates.length < filteredCandidates.length}
        <button
          type="button"
          disabled={busy}
          onclick={() => (visibleLimit += PARENT_OPTION_LIMIT)}
          class="font-semibold text-chrome-accent underline enabled:hover:opacity-80 disabled:cursor-not-allowed disabled:text-chrome-muted disabled:no-underline"
        >
          Show more
        </button>
      {/if}
    </div>
  {/if}
</div>
