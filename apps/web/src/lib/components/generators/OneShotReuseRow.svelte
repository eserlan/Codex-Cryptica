<script lang="ts">
  import type { EntityMatchCandidate } from "@codex/adventure-engine/materialiser";

  const CANDIDATE_PAGE_SIZE = 25;

  let {
    sourceId,
    title,
    entityType,
    candidates,
    optionLabels,
    selectedId,
    helperNote,
    busy = false,
    onSelectReuse,
  }: {
    sourceId: string;
    title: string;
    entityType: string;
    candidates: readonly EntityMatchCandidate[];
    optionLabels: ReadonlyMap<string, string>;
    selectedId: string;
    helperNote: string;
    busy?: boolean;
    onSelectReuse: (sourceId: string, entityId: string | null) => void;
  } = $props();

  let candidateQuery = $state("");
  let candidateLimit = $state(CANDIDATE_PAGE_SIZE);

  const normalizedQuery = $derived(candidateQuery.trim().toLowerCase());
  const hasOverflow = $derived(candidates.length > CANDIDATE_PAGE_SIZE);
  const filteredCandidates = $derived(
    normalizedQuery
      ? candidates.filter((candidate) => {
          const label = optionLabels.get(candidate.entityId) ?? candidate.title;
          return (
            label.toLowerCase().includes(normalizedQuery) ||
            candidate.entityId.toLowerCase().includes(normalizedQuery)
          );
        })
      : candidates,
  );
  const renderedCandidates = $derived.by(() => {
    const slice = filteredCandidates.slice(0, candidateLimit);
    if (!selectedId || slice.some((c) => c.entityId === selectedId)) {
      return slice;
    }
    const selected = candidates.find((c) => c.entityId === selectedId);
    if (!selected) return slice;
    return [...slice.slice(0, Math.max(0, candidateLimit - 1)), selected];
  });
  const renderedIds = $derived(
    new Set(renderedCandidates.map((c) => c.entityId)),
  );
  const filteredShownCount = $derived(
    filteredCandidates.filter((c) => renderedIds.has(c.entityId)).length,
  );
  const hasMoreCandidates = $derived(
    filteredCandidates.some((c) => !renderedIds.has(c.entityId)),
  );
  const showEmptyCandidates = $derived(
    hasOverflow && normalizedQuery !== "" && filteredCandidates.length === 0,
  );
</script>

<div
  class="flex flex-col gap-1.5 rounded border border-chrome-border/60 bg-chrome-surface/60 p-2.5"
>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <span class="text-xs text-chrome-text">
      <strong>{title}</strong>
      <span class="text-chrome-muted">({entityType})</span>
    </span>
    <select
      aria-label={`Match action for ${title}`}
      value={selectedId}
      disabled={busy}
      onchange={(e) => onSelectReuse(sourceId, e.currentTarget.value || null)}
      class="rounded border border-chrome-muted bg-chrome-bg px-2.5 py-1 text-xs text-chrome-text outline-none focus:border-chrome-accent disabled:cursor-not-allowed disabled:border-chrome-border disabled:bg-chrome-surface disabled:text-chrome-muted"
    >
      <option value="">Create new</option>
      {#each renderedCandidates as candidate (candidate.entityId)}
        <option value={candidate.entityId}>
          Reuse existing: {optionLabels.get(candidate.entityId)}
        </option>
      {/each}
    </select>
  </div>
  {#if hasOverflow}
    <div class="flex flex-col gap-1">
      <input
        type="search"
        value={candidateQuery}
        disabled={busy}
        placeholder="Filter candidates..."
        aria-label={`Filter candidates for ${title}`}
        data-testid={`one-shot-reuse-candidate-filter-${sourceId}`}
        oninput={(e) => {
          candidateQuery = e.currentTarget.value;
          candidateLimit = CANDIDATE_PAGE_SIZE;
        }}
        class="w-full rounded border border-chrome-muted bg-chrome-bg px-2.5 py-1 text-xs text-chrome-text outline-none focus:border-chrome-accent disabled:cursor-not-allowed disabled:border-chrome-border disabled:bg-chrome-surface disabled:text-chrome-muted"
      />
      {#if showEmptyCandidates}
        <p class="text-helper text-chrome-muted">No matching candidates.</p>
      {:else}
        <div
          class="flex flex-wrap items-center justify-between gap-2 text-helper text-chrome-muted"
          data-testid={`one-shot-reuse-candidate-pagination-${sourceId}`}
        >
          <span>
            Showing {filteredShownCount} of {filteredCandidates.length}{normalizedQuery
              ? ` (${candidates.length} total)`
              : ""} candidates
          </span>
          {#if hasMoreCandidates}
            <button
              type="button"
              disabled={busy}
              onclick={() => (candidateLimit += CANDIDATE_PAGE_SIZE)}
              class="font-semibold text-chrome-accent underline enabled:hover:opacity-80 disabled:cursor-not-allowed disabled:text-chrome-muted disabled:no-underline"
            >
              More candidates
            </button>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
  <p class="text-helper text-chrome-muted">{helperNote}</p>
</div>
