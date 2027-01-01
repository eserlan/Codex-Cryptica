<script lang="ts">
  import type { EntityMatchCandidate } from "@codex/adventure-engine/materialiser";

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
      class="rounded border border-chrome-muted bg-chrome-bg px-2.5 py-1 text-xs text-chrome-text outline-none focus:border-chrome-accent disabled:opacity-50"
    >
      <option value="">Create new</option>
      {#each candidates as candidate (candidate.entityId)}
        <option value={candidate.entityId}>
          Reuse existing: {optionLabels.get(candidate.entityId)}
        </option>
      {/each}
    </select>
  </div>
  <p class="text-helper text-chrome-muted">{helperNote}</p>
</div>
