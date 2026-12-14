<script lang="ts">
  import {
    FACET_LABELS,
    type IdentityDemandGap,
  } from "@codex/adventure-artwork-engine/curation";

  let {
    gaps,
    canOpenStudio = false,
    onopen,
  }: {
    gaps: readonly IdentityDemandGap[];
    canOpenStudio?: boolean;
    onopen?: (gap: IdentityDemandGap) => void;
  } = $props();

  const GAPS_PAGE_SIZE = 50;
  let gapsPage = $state(0);

  const gapStatusLabel: Record<IdentityDemandGap["disposition"], string> = {
    "identity-art-gap": "Missing artwork",
    "identity-variant-gap": "Missing identity variant",
    "identity-covered": "Covered",
    "identity-unanchored-role": "Roleless",
    "identity-vocabulary-review": "Vocabulary review",
    "identity-signal-review": "Signal excluded",
  };

  const totalPages = $derived(
    Math.max(1, Math.ceil(gaps.length / GAPS_PAGE_SIZE)),
  );
  const currentPage = $derived(Math.min(gapsPage, totalPages - 1));
  const showAction = $derived(canOpenStudio && Boolean(onopen));
  const showPagination = $derived(gaps.length > GAPS_PAGE_SIZE);
  const pagedRows = $derived(
    gaps
      .slice(currentPage * GAPS_PAGE_SIZE, (currentPage + 1) * GAPS_PAGE_SIZE)
      .map((gap) => ({
        key: gap.key,
        gap,
        genreRole: `${gap.requestedGenre} · ${gap.roleCue}`,
        facetValue: `${FACET_LABELS[gap.facet]}: ${gap.value}`,
        outcomeBreakdown: `${gap.byOutcome.missing} / ${gap.byOutcome.fallback} / ${gap.byOutcome.partial} / ${gap.byOutcome.exact}`,
        daysLabel: `${gap.distinctDaysAtLeast}+`,
        actionable:
          showAction &&
          (gap.disposition === "identity-art-gap" ||
            gap.disposition === "identity-variant-gap"),
        statusSummary: `${gapStatusLabel[gap.disposition]} · generic: ${
          gap.existingArchetypeAssetIds.join(", ") || "none"
        } · identity: ${gap.existingIdentityAssetIds.join(", ") || "none"}`,
      })),
  );
  const pageSummary = $derived(
    `Showing ${currentPage * GAPS_PAGE_SIZE + 1}–${
      currentPage * GAPS_PAGE_SIZE + pagedRows.length
    } of ${gaps.length}`,
  );
</script>

{#if gaps.length === 0}
  <p>No joint identity representation gaps in this view.</p>
{:else}
  <div class="overflow-x-auto">
    <table
      class="w-full text-left text-xs text-theme-text"
      aria-label="Identity representation gaps"
    >
      <thead>
        <tr class="border-b border-theme-text">
          <th class="py-1 pr-2">Genre · Role</th>
          <th class="py-1 pr-2">Facet · Approved cue</th>
          <th class="py-1 pr-2 text-right">Facet-obs</th>
          <th class="py-1 pr-2">V4 breakdown (m/f/p/e)</th>
          <th class="py-1 pr-2 text-right">Days</th>
          <th class="py-1 pr-2">Status &amp; existing art</th>
          {#if showAction}
            <th class="py-1 pl-2 text-right">Action</th>
          {/if}
        </tr>
      </thead>
      <tbody>
        {#each pagedRows as row (row.key)}
          <tr
            class="border-b border-theme-text/20"
            data-testid="identity-gap-row"
          >
            <td class="py-1 pr-2">{row.genreRole}</td>
            <td class="py-1 pr-2">{row.facetValue}</td>
            <td class="py-1 pr-2 text-right">{row.gap.observations}</td>
            <td class="py-1 pr-2">{row.outcomeBreakdown}</td>
            <td class="py-1 pr-2 text-right">{row.daysLabel}</td>
            <td class="py-1 pr-2">{row.statusSummary}</td>
            {#if row.actionable}
              <td class="py-1 pl-2 text-right">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 whitespace-nowrap rounded border border-theme-text bg-theme-bg px-2 py-0.5 text-xs text-theme-text hover:underline"
                  onclick={() => onopen?.(row.gap)}
                >
                  <span
                    class="icon-[lucide--sparkles] h-3 w-3"
                    aria-hidden="true"
                  ></span>
                  Open in Studio
                </button>
              </td>
            {:else if showAction}
              <td class="py-1 pl-2 text-right"></td>
            {/if}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if showPagination}
    <nav
      class="mt-2 flex items-center gap-3 text-xs text-theme-text"
      aria-label="Identity gap pages"
    >
      <button
        type="button"
        disabled={currentPage === 0}
        onclick={() => (gapsPage = Math.max(0, currentPage - 1))}
        class="rounded border border-theme-text bg-theme-bg px-2 py-0.5 text-theme-text hover:underline disabled:cursor-not-allowed disabled:border-dashed"
      >
        Previous
      </button>
      <span>{pageSummary}</span>
      <button
        type="button"
        disabled={currentPage + 1 >= totalPages}
        onclick={() => (gapsPage = Math.min(totalPages - 1, currentPage + 1))}
        class="rounded border border-theme-text bg-theme-bg px-2 py-0.5 text-theme-text hover:underline disabled:cursor-not-allowed disabled:border-dashed"
      >
        Next
      </button>
    </nav>
  {/if}
{/if}
