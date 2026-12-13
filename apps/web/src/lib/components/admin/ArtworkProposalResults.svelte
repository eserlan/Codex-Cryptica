<script lang="ts">
  import ArtworkProposalCard from "./ArtworkProposalCard.svelte";
  import type {
    ArtProposal,
    ArtworkBacklogReport,
    CurationReviewState,
  } from "@codex/adventure-artwork-engine/curation";

  let {
    loading,
    report,
    proposals,
    minObservations,
    page,
    saving,
    activeKey,
    onreview,
    onstudio,
    onpage,
  }: {
    loading: boolean;
    report: ArtworkBacklogReport | null;
    proposals: readonly ArtProposal[];
    minObservations: number;
    page: number;
    saving: boolean;
    activeKey: string | null;
    onreview: (key: string, state: CurationReviewState) => Promise<boolean>;
    onstudio: (proposal: ArtProposal) => void;
    onpage: (page: number) => void;
  } = $props();
</script>

{#if loading && !report}
  <p class="mt-4 text-theme-text">Loading…</p>
{:else if report && proposals.length === 0}
  {#if report.summary.unmetObservations === 0 && report.summary.matcherExclusion.staleMatcherRows > 0}
    <p class="mt-4 text-theme-text" data-testid="proposals-empty-stale-matcher">
      No proposals: no unmet demand from matcher v{report.matcherVersion} ({report
        .summary.matcherExclusion.staleMatcherRows} rows / {report.summary
        .matcherExclusion.staleMatcherObservations} observations from older matcher
      versions were excluded; review them in Unmet demand).
    </p>
  {:else}
    <p class="mt-4 text-theme-text">
      No proposals: the catalogue covers what has been asked for, or nothing has
      reached {minObservations} observations yet.
    </p>
  {/if}
{/if}
<ul class="mt-3 flex flex-col gap-2">
  {#each proposals as proposal (proposal.key)}
    <ArtworkProposalCard
      {proposal}
      {saving}
      active={activeKey === proposal.key}
      onreview={(state) => onreview(proposal.key, state)}
      onstudio={() => onstudio(proposal)}
    />
  {/each}
</ul>
{#if report && report.totalProposals > 100}
  <nav class="mt-3 flex items-center gap-3" aria-label="Proposal pages">
    <button
      type="button"
      disabled={page === 0}
      onclick={() => onpage(page - 1)}
      class="rounded border border-theme-text px-2 py-1 disabled:opacity-50"
      >Previous</button
    >
    <span class="text-xs text-theme-text"
      >Showing {page * 100 + 1}–{page * 100 + proposals.length} of {report.totalProposals}</span
    >
    <button
      type="button"
      disabled={(page + 1) * 100 >= report.totalProposals}
      onclick={() => onpage(page + 1)}
      class="rounded border border-theme-text px-2 py-1 disabled:opacity-50"
      >Next</button
    >
  </nav>
{/if}
