<script lang="ts">
  import type {
    ArtworkAssessment,
    ArtworkOutcome,
    ArtworkSelectionReason,
  } from "@codex/adventure-artwork-engine";
  import type { ArtworkCueIndicator } from "#lib/services/adventure/artwork/artwork-cue-summary.js";

  let { summary }: { summary: ArtworkCueIndicator | null } = $props();

  const catalogueStatusLabels = {
    loading: "catalogue loading",
    ready: "catalogue ready",
    failed: "catalogue unavailable",
    disabled: "catalogue disabled",
  } as const;

  const abstentionLabels: Partial<Record<ArtworkSelectionReason, string>> = {
    "insufficient-cues": "not enough visual details",
    disabled: "artwork disabled",
    dismissed: "artwork dismissed",
    "missing-source": "source record unavailable",
    "invalid-source": "invalid source record",
    "invalid-association": "unrecognized saved artwork",
    "saved-asset-unavailable": "saved artwork unavailable",
    "scene-priority": "scene illustration takes priority",
  };

  function formatMatch(match: string | null, reason?: ArtworkSelectionReason) {
    const abstention = reason && abstentionLabels[reason];
    const label =
      match === "vault:custom"
        ? "Vault image"
        : match === "snapshot:custom"
          ? "saved snapshot"
          : match;
    if (!label) return abstention ?? "no matching image";
    return abstention ? `${label} (${abstention})` : label;
  }

  const pendingReasons = new Set<ArtworkSelectionReason | undefined>([
    undefined,
    "no-match",
    "saved-asset-unavailable",
  ]);
  function formatSlotMatch(
    match: string | null,
    reason?: ArtworkSelectionReason,
  ) {
    if (!match && pendingReasons.has(reason)) {
      if (summary?.catalogueStatus === "loading") return "catalogue loading";
      if (summary?.catalogueStatus === "failed") return "catalogue unavailable";
    }
    return formatMatch(match, reason);
  }

  const outcomeLabels: Record<ArtworkOutcome, string> = {
    exact: "Exact match",
    partial: "Partial match",
    fallback: "Fallback image",
    "catalogue-gap": "No suitable catalogue image",
    "vocabulary-gap": "Unrecognised visual details",
    "detection-failure": "Not enough visual details",
    private: "Your image",
    "saved-override": "Your chosen image",
    unavailable: "Matching unavailable",
    disabled: "Artwork disabled",
    dismissed: "Artwork dismissed",
  };

  const assessmentReasonLabels: Partial<
    Record<ArtworkAssessment["reason"], string>
  > = {
    ...abstentionLabels,
    "unknown-genre": "genre not supported",
    "catalogue-unavailable": "catalogue not ready",
    "neutral-genre": "genre-neutral image",
    "required-missing": "required details not covered",
  };

  function coverageDetails(assessment: ArtworkAssessment): string[] {
    const coverage = assessment.coverage;
    if (!coverage) return [];
    const parts: string[] = [];
    if (coverage.requiredMissing.length)
      parts.push(
        `missing required details: ${coverage.requiredMissing.join(", ")}`,
      );
    if (coverage.optionalMissing.length)
      parts.push(
        `missing optional details: ${coverage.optionalMissing.join(", ")}`,
      );
    return parts;
  }

  function fallbackGapLabel(assessment: ArtworkAssessment): string | null {
    if (assessment.outcome !== "fallback") return null;
    const labels = {
      "catalogue-gap": "no suitable subject image",
      "vocabulary-gap": "unrecognised subject details",
      "detection-failure": "not enough subject details",
      none: null,
      "not-evaluable": null,
    };
    return labels[assessment.gap];
  }

  function describeAssessment(assessment: ArtworkAssessment): string {
    const source =
      assessment.selectedAssetType && assessment.selectionSource === "catalogue"
        ? `${assessment.selectedAssetType} image`
        : null;
    const display = {
      "not-observed": "display not observed",
      pending: "image loading",
      loaded: "image loaded",
      failed: "image could not load",
    }[assessment.displayStatus];
    const parts = [
      outcomeLabels[assessment.outcome],
      assessmentReasonLabels[assessment.reason],
      source,
    ];
    if (assessment.selectionSource !== "none") parts.push(display);
    if (
      assessment.candidateQuality !== "none" &&
      assessment.candidateQuality !== assessment.outcome
    )
      parts.push(`catalogue candidate: ${assessment.candidateQuality}`);
    return [
      ...parts,
      fallbackGapLabel(assessment),
      ...coverageDetails(assessment),
    ]
      .filter(Boolean)
      .join(" · ");
  }

  function formatCueLine(slot: {
    cues: readonly string[];
    match: string | null;
    candidateId?: string | null;
    reason?: ArtworkSelectionReason;
    assessment?: ArtworkAssessment;
    unmappedCues?: readonly string[];
  }) {
    const tagText = slot.cues.length ? slot.cues.join(", ") : "none";
    if (slot.assessment) {
      const unknown = slot.unmappedCues?.length
        ? ` · unrecognised: ${slot.unmappedCues.join(", ")}`
        : "";
      return `${tagText} — ${describeAssessment(slot.assessment)}${unknown}`;
    }
    const matchText = formatSlotMatch(slot.match, slot.reason);
    const candidate =
      slot.candidateId && slot.candidateId !== slot.match
        ? ` (catalogue candidate: ${slot.candidateId})`
        : "";
    return `${tagText} — ${matchText}${candidate}`;
  }
</script>

{#if summary}
  <details
    class="rounded-md border border-theme-border bg-theme-surface px-3 py-1.5 text-xs text-theme-text"
    data-testid="adventure-artwork-cue-indicator"
  >
    <summary class="flex cursor-pointer items-center gap-1.5 select-none">
      <span class="icon-[lucide--tag] h-3.5 w-3.5 shrink-0" aria-hidden="true"
      ></span>
      <span>Artwork matching details</span>
    </summary>
    <div
      class="mt-1.5 space-y-1 border-t border-theme-border pt-1.5 text-theme-text"
    >
      <p><span class="font-medium">Genre:</span> {summary.genre}</p>
      {#if summary.catalogueStatus}
        <p>
          <span class="font-medium">Catalogue:</span>
          {catalogueStatusLabels[summary.catalogueStatus]}
        </p>
      {/if}
      {#if summary.place}
        <p>
          <span class="font-medium">Place ({summary.place.name}):</span>
          {formatCueLine(summary.place)}
        </p>
      {/if}
      {#if summary.scene}
        <p>
          <span class="font-medium">Scene:</span>
          {formatCueLine(summary.scene)}
        </p>
      {/if}
      {#if summary.atmosphere}
        <p>
          <span class="font-medium">Atmosphere:</span>
          {formatCueLine(summary.atmosphere)}
        </p>
      {/if}
      {#each summary.npcs as npc (npc.subjectKey ?? npc.name)}
        <p>
          <span class="font-medium">NPC ({npc.name}):</span>
          {formatCueLine(npc)}
        </p>
      {/each}
      {#each summary.monsters ?? [] as creature (creature.subjectKey ?? creature.name)}
        <p>
          <span class="font-medium">Creature ({creature.name}):</span>
          {formatCueLine(creature)}
        </p>
      {/each}
    </div>
  </details>
{/if}
