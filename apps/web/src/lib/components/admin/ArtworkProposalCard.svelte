<script lang="ts">
  /** One ranked art proposal with its review control. */
  import {
    CURATION_REVIEW_STATES,
    type ArtProposal,
    type CurationReviewState,
  } from "@codex/adventure-artwork-engine/curation";

  let {
    proposal,
    saving,
    active,
    onreview,
    onstudio,
  }: {
    proposal: ArtProposal;
    saving: boolean;
    active: boolean;
    onreview: (state: CurationReviewState) => Promise<boolean>;
    onstudio: () => void;
  } = $props();

  const actionLabel: Record<ArtProposal["action"], string> = {
    generate: "Generate",
    vary: "Vary",
    defer: "Defer",
  };

  const canGenerate = $derived(
    proposal.review === "approved" && proposal.action !== "defer",
  );
  const facets = $derived(
    [...proposal.requiredDemographic, ...proposal.requiredPrimary].join(", "),
  );
</script>

<li
  class="rounded border px-3 py-2 {active
    ? 'border-theme-primary'
    : 'border-theme-border'}"
  data-testid="artwork-proposal"
>
  <div class="flex flex-wrap items-center gap-2">
    <span class="font-bold">{actionLabel[proposal.action]}</span>
    <span>{proposal.type} · {proposal.genre} · {proposal.archetype}</span>
    <span class="text-xs text-theme-text">
      {proposal.coverableObservations} observations · {proposal.distinctSignatures}
      signatures{proposal.lastSeenAt
        ? ` · last ${proposal.lastSeenAt.slice(0, 10)}`
        : ""}
    </span>
    <label class="ml-auto inline-flex items-center gap-1 text-xs">
      <span class="sr-only">Review for {proposal.archetype}</span>
      <select
        value={proposal.review}
        disabled={saving}
        class="rounded border border-theme-text bg-theme-bg px-2 py-0.5 text-theme-text disabled:cursor-not-allowed disabled:border-dashed"
        onchange={async (event) => {
          const select = event.currentTarget;
          // The list re-renders only on success; put the control back otherwise.
          if (!(await onreview(select.value as CurationReviewState)))
            select.value = proposal.review;
        }}
      >
        {#each CURATION_REVIEW_STATES as state (state)}
          <option value={state}>{state}</option>
        {/each}
      </select>
    </label>
    {#if canGenerate}
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded bg-theme-primary px-2 py-0.5 text-xs font-bold text-theme-on-primary"
        onclick={onstudio}
      >
        <span class="icon-[lucide--sparkles] h-3 w-3" aria-hidden="true"></span>
        Studio
      </button>
    {/if}
  </div>
  <p class="mt-1 text-xs">Must show: {facets || "—"}</p>
  {#if proposal.optionalCues.length}
    <p class="text-xs">Context: {proposal.optionalCues.join(", ")}</p>
  {/if}
  {#if proposal.brief}
    <p class="text-xs">{proposal.brief.rationale}</p>
  {/if}
  {#if proposal.existingArchetypeAssetIds.length}
    <p class="text-xs">
      Existing: {proposal.existingArchetypeAssetIds.join(", ")}
    </p>
  {/if}
  {#if !canGenerate && proposal.action !== "defer"}
    <p class="text-xs">Approve to open the studio.</p>
  {/if}
</li>
