<script lang="ts">
  /** One ranked art proposal with its review control. */
  import {
    CURATION_REVIEW_STATES,
    type ArtProposal,
    type CurationReviewState,
  } from "@codex/adventure-artwork-engine/curation";
  import { formatIdentityContextLines } from "#lib/services/admin/artwork-identity-curation.js";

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
  const facetsText = $derived(
    [...proposal.requiredDemographic, ...proposal.requiredPrimary].join(", ") ||
      "—",
  );
  const metricsText = $derived.by(() => {
    if (
      proposal.countUnit === "facet-observations" &&
      proposal.identityDemand
    ) {
      return `${proposal.coverableObservations} facet-observations · ${proposal.identityDemand.distinctDaysAtLeast}+ days · origin: ${proposal.identityDemand.origin}`;
    }
    const lastSuffix = proposal.lastSeenAt
      ? ` · last ${proposal.lastSeenAt.slice(0, 10)}`
      : "";
    return `${proposal.coverableObservations} observations · ${proposal.distinctSignatures} signatures${lastSuffix}`;
  });
  const identityText = $derived.by(() => {
    if (proposal.type !== "npc" || !proposal.identityContext) return "";
    const lines = formatIdentityContextLines(proposal.identityContext);
    return lines.length ? `Identity: ${lines.join(" — ")}` : "";
  });
  const existingCoverageText = $derived.by(() => {
    if (proposal.identityContext?.variantMode === "requested-identity") {
      const generic = proposal.existingArchetypeAssetIds.join(", ") || "none";
      const identity = proposal.existingIdentityAssetIds?.length
        ? proposal.existingIdentityAssetIds.join(", ")
        : "none";
      return `Existing generic role: ${generic} · Existing identity coverage: ${identity}`;
    }
    if (proposal.existingArchetypeAssetIds.length) {
      return `Existing: ${proposal.existingArchetypeAssetIds.join(", ")}`;
    }
    return "";
  });
  const cardBorderClass = $derived(
    active ? "border-theme-primary" : "border-theme-border",
  );
  const needsApprovalHint = $derived(
    !canGenerate && proposal.action !== "defer",
  );
</script>

<li
  class="rounded border px-3 py-2 {cardBorderClass}"
  data-testid="artwork-proposal"
>
  <div class="flex flex-wrap items-center gap-2">
    <span class="font-bold">{actionLabel[proposal.action]}</span>
    <span>{proposal.type} · {proposal.genre} · {proposal.archetype}</span>
    <span class="text-xs text-theme-text" data-testid="proposal-metrics">
      {metricsText}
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
  <p class="mt-1 text-xs">Must show: {facetsText}</p>
  {#if identityText}
    <p class="text-xs text-theme-text" data-testid="proposal-identity-context">
      {identityText}
    </p>
  {/if}
  {#if proposal.optionalCues.length}
    <p class="text-xs">Context: {proposal.optionalCues.join(", ")}</p>
  {/if}
  {#if proposal.brief}
    <p class="text-xs">{proposal.brief.rationale}</p>
  {/if}
  {#if existingCoverageText}
    <p class="text-xs" data-testid="proposal-existing-coverage">
      {existingCoverageText}
    </p>
  {/if}
  {#if needsApprovalHint}
    <p class="text-xs">Approve to open the studio.</p>
  {/if}
</li>
