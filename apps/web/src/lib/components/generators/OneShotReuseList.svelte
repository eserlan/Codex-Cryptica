<script lang="ts">
  import type {
    EntityMatchCandidate,
    EntityMatchDecision,
    SourceRole,
  } from "@codex/adventure-engine/materialiser";
  import { buildEntityOptionLabels } from "./one-shot-option-labels.js";
  import OneShotReuseProvenance from "./OneShotReuseProvenance.svelte";
  import OneShotReuseRow from "./OneShotReuseRow.svelte";

  const REUSE_PAGE_SIZE = 20;
  const MAX_REUSE_CANDIDATES = 25;

  // Reusing a note for the root, a scene, the briefing or the endings would
  // drop its generated text, so only world entries can be reused by title.
  const REUSABLE_ROLES: ReadonlySet<SourceRole> = new Set([
    "actor",
    "location",
    "faction",
    "item",
  ]);

  let {
    matchDecisions,
    confirmedReuse = {},
    cachedCandidates = new Map<string, readonly EntityMatchCandidate[]>(),
    busy = false,
    onSelectReuse,
  }: {
    matchDecisions: readonly EntityMatchDecision[];
    confirmedReuse?: Readonly<Record<string, string>>;
    cachedCandidates?: ReadonlyMap<string, readonly EntityMatchCandidate[]>;
    busy?: boolean;
    onSelectReuse: (sourceId: string, entityId: string | null) => void;
  } = $props();

  let searchQuery = $state("");
  let visibleLimit = $state(REUSE_PAGE_SIZE);

  const provenanceRows = $derived(
    matchDecisions
      .filter((d) => d.status === "reuse-provenance")
      .map((d) => ({
        sourceId: d.sourceId,
        title: d.candidates[0]?.title ?? d.title,
        entityType: d.entityType,
      })),
  );

  function sortedCandidatesFor(
    decision: EntityMatchDecision,
  ): EntityMatchCandidate[] {
    const base = cachedCandidates.get(decision.sourceId) ?? decision.candidates;
    const byId = new Map<string, EntityMatchCandidate>();
    for (const c of base) byId.set(c.entityId, c);
    for (const c of decision.candidates) byId.set(c.entityId, c);
    return [...byId.values()].sort((a, b) =>
      a.entityId.localeCompare(b.entityId),
    );
  }

  function boundCandidates(
    candidates: readonly EntityMatchCandidate[],
    selectedId: string,
  ): EntityMatchCandidate[] {
    if (candidates.length <= MAX_REUSE_CANDIDATES) {
      return [...candidates];
    }
    const slice = candidates.slice(0, MAX_REUSE_CANDIDATES);
    if (!selectedId || slice.some((c) => c.entityId === selectedId)) {
      return slice;
    }
    const selectedCandidate = candidates.find((c) => c.entityId === selectedId);
    if (!selectedCandidate) {
      return slice;
    }
    return [...slice.slice(0, MAX_REUSE_CANDIDATES - 1), selectedCandidate];
  }

  function selectedIdFor(decision: EntityMatchDecision): string {
    if (decision.status === "reuse-confirmed") {
      return (
        decision.matchedEntityId ?? confirmedReuse[decision.sourceId] ?? ""
      );
    }
    return confirmedReuse[decision.sourceId] ?? "";
  }

  function helperNoteFor(
    selectedId: string,
    totalCandidateCount: number,
    renderedCandidateCount: number,
  ): string {
    const base = selectedId
      ? "Reuses the selected vault entry without modifying its content."
      : `Creates a new entry alongside the existing vault match${totalCandidateCount > 1 ? "es" : ""}.`;
    if (totalCandidateCount > renderedCandidateCount) {
      return `${base} Showing ${renderedCandidateCount} of ${totalCandidateCount} candidates.`;
    }
    return base;
  }

  const interactiveRows = $derived(
    matchDecisions
      .filter(
        (d) =>
          REUSABLE_ROLES.has(d.role) &&
          (d.status === "ambiguous-title" ||
            d.status === "ambiguous-duplicate" ||
            d.status === "reuse-confirmed"),
      )
      .map((d) => {
        const allCandidates = sortedCandidatesFor(d);
        const selectedId = selectedIdFor(d);
        const candidates = boundCandidates(allCandidates, selectedId);
        return {
          sourceId: d.sourceId,
          title: d.title,
          entityType: d.entityType,
          candidates,
          optionLabels: buildEntityOptionLabels(
            allCandidates.map((c) => ({ ...c, id: c.entityId })),
          ),
          selectedId,
          helperNote: helperNoteFor(
            selectedId,
            allCandidates.length,
            candidates.length,
          ),
        };
      }),
  );

  const normalizedQuery = $derived(searchQuery.trim().toLowerCase());
  const filteredRows = $derived(
    normalizedQuery
      ? interactiveRows.filter((row) =>
          row.title.toLowerCase().includes(normalizedQuery),
        )
      : interactiveRows,
  );
  const selectedRows = $derived(
    interactiveRows.filter((row) => row.selectedId !== ""),
  );
  const displayedRows = $derived.by(() => {
    const selectedIds = new Set(selectedRows.map((row) => row.sourceId));
    const unselectedBudget = Math.max(0, visibleLimit - selectedRows.length);
    let unselectedUsed = 0;
    const visible: typeof interactiveRows = [];
    const seenIds = new Set<string>();

    for (const row of filteredRows) {
      if (selectedIds.has(row.sourceId)) {
        visible.push(row);
        seenIds.add(row.sourceId);
      } else if (unselectedUsed < unselectedBudget) {
        visible.push(row);
        seenIds.add(row.sourceId);
        unselectedUsed += 1;
      }
    }

    if (normalizedQuery) {
      for (const row of selectedRows) {
        if (!seenIds.has(row.sourceId)) {
          visible.push(row);
        }
      }
    }
    return visible;
  });
  const displayedIds = $derived(
    new Set(displayedRows.map((row) => row.sourceId)),
  );
  const filteredShownCount = $derived(
    filteredRows.filter((row) => displayedIds.has(row.sourceId)).length,
  );
  const hasMoreRows = $derived(
    filteredRows.some((row) => !displayedIds.has(row.sourceId)),
  );
  const showFilter = $derived(interactiveRows.length > REUSE_PAGE_SIZE);
  const showEmptyFilter = $derived(
    normalizedQuery !== "" && filteredRows.length === 0,
  );
  const showPagination = $derived(
    interactiveRows.length > REUSE_PAGE_SIZE || hasMoreRows,
  );
  const paginationLabel = $derived(
    `Showing ${filteredShownCount} of ${filteredRows.length}${normalizedQuery ? ` (${interactiveRows.length} total)` : ""}`,
  );
</script>

<OneShotReuseProvenance rows={provenanceRows} />

{#if interactiveRows.length > 0}
  <fieldset
    class="flex flex-col gap-2"
    data-testid="one-shot-reuse-confirmations"
  >
    <legend class="text-helper font-bold text-chrome-muted">
      Possible existing vault matches
    </legend>
    {#if showFilter}
      <input
        type="search"
        value={searchQuery}
        disabled={busy}
        placeholder="Filter matching entries..."
        aria-label="Filter matching entries"
        data-testid="one-shot-reuse-filter"
        oninput={(e) => {
          searchQuery = e.currentTarget.value;
          visibleLimit = REUSE_PAGE_SIZE;
        }}
        class="w-full rounded-lg border border-chrome-muted bg-chrome-bg px-3 py-1.5 text-xs text-chrome-text outline-none focus:border-chrome-accent disabled:opacity-50"
      />
    {/if}
    {#if showEmptyFilter}
      <p
        class="text-helper text-chrome-muted"
        data-testid="one-shot-reuse-empty"
      >
        No matching entries.
      </p>
    {/if}
    {#each displayedRows as row (row.sourceId)}
      <OneShotReuseRow
        sourceId={row.sourceId}
        title={row.title}
        entityType={row.entityType}
        candidates={row.candidates}
        optionLabels={row.optionLabels}
        selectedId={row.selectedId}
        helperNote={row.helperNote}
        {busy}
        {onSelectReuse}
      />
    {/each}
    {#if showPagination}
      <div
        class="flex flex-wrap items-center justify-between gap-2 text-helper text-chrome-muted"
        data-testid="one-shot-reuse-pagination"
      >
        <span>{paginationLabel}</span>
        {#if hasMoreRows}
          <button
            type="button"
            disabled={busy}
            onclick={() => (visibleLimit += REUSE_PAGE_SIZE)}
            class="font-semibold text-chrome-accent underline hover:opacity-80 disabled:opacity-50"
          >
            Show more
          </button>
        {/if}
      </div>
    {/if}
  </fieldset>
{/if}
