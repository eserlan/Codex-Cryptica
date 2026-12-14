<script lang="ts">
  import {
    FACET_LABELS,
    type ArtProposal,
    type DemandOrigin,
    type IdentityDemandGap,
    type IdentityDemandGapReport,
  } from "@codex/adventure-artwork-engine/curation";
  import type { ArtworkVocabulary } from "@codex/adventure-artwork-engine/vocabulary";
  import { identityGapToProposal } from "#lib/services/admin/artwork-identity-curation.js";
  import ArtworkIdentityGapTable from "./ArtworkIdentityGapTable.svelte";

  let {
    report,
    originFilter = "",
    genreFilter = "",
    vocabulary,
    onopenstudio,
  }: {
    report: IdentityDemandGapReport | null;
    originFilter?: "" | DemandOrigin;
    genreFilter?: string;
    vocabulary?: ArtworkVocabulary;
    onopenstudio?: (proposal: ArtProposal) => void;
  } = $props();

  const MAX_SECONDARY_ITEMS = 50;

  const validReport = $derived(report && !report.rejected ? report : null);
  const filteredGaps = $derived.by(() => {
    if (!validReport || originFilter === "adventure") return [];
    return validReport.gaps.filter(
      (gap) => !genreFilter || gap.requestedGenre === genreFilter,
    );
  });

  const coverageText = $derived.by(() => {
    if (!validReport) return "";
    const cov = validReport.summary.coverage;
    return `Coverage (${validReport.summary.coverageCountUnit}): ${cov.explicit} explicit · ${cov.unspecified} unspecified · ${cov.ambiguous} ambiguous · ${cov.contradictory} contradictory · ${cov.historicalUnknown} historical-unknown.`;
  });

  const governanceText = $derived.by(() => {
    if (!validReport) return "";
    const { thresholds, retentionDays } = validReport.summary;
    return `Origin: public-generator only · Privacy thresholds: >= ${thresholds.minObservations} observations across >= ${thresholds.minDays} UTC days · ${retentionDays}-day retention. Tables below use non-additive facet-observations (never summed into v4 observation totals or character counts).`;
  });

  const suppressedText = $derived.by(() => {
    if (!validReport) return "";
    const { cells, observations } = validReport.summary.suppressed;
    return `Suppressed rare cells below threshold: ${cells} cells (${observations} facet-observations, hidden for privacy).`;
  });

  const excludedRowsText = $derived.by(() => {
    if (!validReport) return "";
    const {
      unknownVocabularyRows,
      unknownVocabularyObservations,
      rejectedRows,
    } = validReport.summary;
    if (unknownVocabularyRows <= 0 && rejectedRows <= 0) return "";
    return `Excluded unrecognised or invalid identity rows: ${unknownVocabularyRows} unrecognised vocabulary rows (${unknownVocabularyObservations} facet-observations) · ${rejectedRows} rejected rows.`;
  });

  const rolelessText = $derived.by(() => {
    if (!validReport || validReport.summary.rolelessItems.length === 0) {
      return "";
    }
    const items = validReport.summary.rolelessItems;
    const shown = items
      .slice(0, MAX_SECONDARY_ITEMS)
      .map(
        (item) =>
          `${item.requestedGenre} ${FACET_LABELS[item.facet]}=${item.value} (${item.observations})`,
      )
      .join("; ");
    const extra =
      items.length > MAX_SECONDARY_ITEMS
        ? `; and ${items.length - MAX_SECONDARY_ITEMS} more`
        : "";
    return `Genre-wide NPC demand without an unambiguous role cue (${items.length} cells, not turned into empty-role proposals): ${shown}${extra}.`;
  });

  const coarseDisplayLines = $derived.by(() => {
    if (!validReport) return [];
    const lines = validReport.coarseItems
      .slice(0, MAX_SECONDARY_ITEMS)
      .map((coarse) => ({
        key: `${coarse.facet}:${coarse.value}`,
        text: `${FACET_LABELS[coarse.facet]}: ${coarse.value} · ${coarse.observationCount} facet-observations · ${coarse.distinctDays}+ days`,
      }));
    const overflow = validReport.coarseItems.length - MAX_SECONDARY_ITEMS;
    if (overflow > 0) {
      lines.push({
        key: "overflow",
        text: `And ${overflow} more coarse items.`,
      });
    }
    return lines;
  });

  const statusDisplayLines = $derived.by(() => {
    if (!validReport) return [];
    return validReport.statusSummary.map((status) => ({
      key: `${status.facet}:${status.resolution}`,
      text: `${FACET_LABELS[status.facet]} (${status.resolution}): ${status.observationCount} facet-observations · ${status.distinctDays}+ days`,
    }));
  });

  function openGap(gap: IdentityDemandGap) {
    if (!onopenstudio) return;
    const proposal = identityGapToProposal(gap, vocabulary);
    if (proposal) onopenstudio(proposal);
  }
</script>

{#snippet bulletSection(
  heading: string,
  testId: string,
  rows: readonly { key: string; text: string }[],
)}
  <div data-testid={testId}>
    <h4 class="mb-1 font-semibold">{heading}</h4>
    <ul class="list-disc pl-4">
      {#each rows as row (row.key)}
        <li>{row.text}</li>
      {/each}
    </ul>
  </div>
{/snippet}

{#snippet reportBody()}
  <p data-testid="identity-coverage-summary">{coverageText}</p>
  <p data-testid="identity-governance-notice">{governanceText}</p>
  <p data-testid="identity-suppressed-notice">{suppressedText}</p>

  {#if excludedRowsText}
    <p role="status" data-testid="identity-vocabulary-notice">
      <span
        class="icon-[lucide--alert-triangle] mr-1 inline-block h-3.5 w-3.5 align-text-bottom"
        aria-hidden="true"
      ></span>
      {excludedRowsText}
    </p>
  {/if}

  {#if originFilter === "adventure"}
    <p role="status" data-testid="identity-adventure-notice">
      Adventure and in-app generators never emit cultural identity cues; switch
      Origin to Combined or Generator only to inspect public-generator identity
      gaps.
    </p>
  {:else}
    <div>
      <h4 class="mb-1 font-semibold">
        Joint representation gaps (genre · role · approved cue)
      </h4>
      <ArtworkIdentityGapTable
        gaps={filteredGaps}
        canOpenStudio={Boolean(onopenstudio)}
        onopen={openGap}
      />
    </div>
  {/if}

  {#if rolelessText}
    <p data-testid="identity-roleless-notice">{rolelessText}</p>
  {/if}

  {#if coarseDisplayLines.length > 0}
    {@render bulletSection(
      "Residual coarse identity demand (collection-wide only; never attached to genre or role)",
      "identity-coarse-table",
      coarseDisplayLines,
    )}
  {/if}

  {#if statusDisplayLines.length > 0}
    {@render bulletSection(
      "Identity signal diagnostics (routed to review; never generate portraits)",
      "identity-status-diagnostics",
      statusDisplayLines,
    )}
  {/if}
{/snippet}

{#if report}
  <section
    class="mt-2 flex flex-col gap-3 rounded border border-theme-border p-3 text-xs text-theme-text"
    data-testid="identity-demand-panel"
  >
    <div class="flex flex-wrap items-center gap-2">
      <span class="icon-[lucide--users] h-4 w-4" aria-hidden="true"></span>
      <h3 class="text-sm font-semibold">
        Identity representation demand (public-generator only)
      </h3>
    </div>

    {#if !validReport}
      <p role="status" data-testid="identity-demand-rejected">
        Identity demand export failed validation and was ignored safely without
        affecting v4 priority counts.
      </p>
    {:else}
      {@render reportBody()}
    {/if}
  </section>
{/if}
