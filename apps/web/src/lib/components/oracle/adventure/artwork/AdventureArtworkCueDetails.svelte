<script lang="ts">
  import type { ArtworkSelectionReason } from "@codex/adventure-artwork-engine";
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

  function formatCueLine(slot: {
    cues: readonly string[];
    match: string | null;
    candidateId?: string | null;
    reason?: ArtworkSelectionReason;
  }) {
    const tagText = slot.cues.length ? slot.cues.join(", ") : "none";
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
