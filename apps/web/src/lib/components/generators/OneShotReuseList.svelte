<script lang="ts">
  import type {
    EntityMatchCandidate,
    EntityMatchDecision,
    SourceRole,
  } from "@codex/adventure-engine/materialiser";
  import { buildEntityOptionLabels } from "./one-shot-option-labels.js";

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

  function selectedIdFor(decision: EntityMatchDecision): string {
    if (decision.status === "reuse-confirmed") {
      return (
        decision.matchedEntityId ?? confirmedReuse[decision.sourceId] ?? ""
      );
    }
    return confirmedReuse[decision.sourceId] ?? "";
  }

  function helperNoteFor(selectedId: string, candidateCount: number): string {
    if (selectedId) {
      return "Reuses the selected vault entry without modifying its content.";
    }
    const suffix = candidateCount > 1 ? "es" : "";
    return `Creates a new entry alongside the existing vault match${suffix}.`;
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
        const candidates = sortedCandidatesFor(d);
        const selectedId = selectedIdFor(d);
        return {
          sourceId: d.sourceId,
          title: d.title,
          entityType: d.entityType,
          candidates,
          optionLabels: buildEntityOptionLabels(
            candidates.map((c) => ({ ...c, id: c.entityId })),
          ),
          selectedId,
          helperNote: helperNoteFor(selectedId, candidates.length),
        };
      }),
  );
</script>

{#if provenanceRows.length > 0}
  <fieldset class="flex flex-col gap-2" data-testid="one-shot-reuse-provenance">
    <legend class="text-helper font-bold text-chrome-muted">
      Matched from previous save
    </legend>
    {#each provenanceRows as row (row.sourceId)}
      <div
        class="flex flex-wrap items-center justify-between gap-2 rounded border border-chrome-border/60 bg-chrome-surface/60 px-3 py-2"
      >
        <span class="text-xs text-chrome-text">
          <strong>{row.title}</strong>
          <span class="text-chrome-muted">({row.entityType})</span>
        </span>
        <span
          class="inline-flex items-center gap-1 rounded border border-chrome-muted bg-chrome-bg px-2 py-0.5 text-helper font-semibold text-chrome-text"
        >
          <span aria-hidden="true" class="icon-[lucide--link-2] h-3.5 w-3.5"
          ></span>
          Reusing existing
        </span>
      </div>
    {/each}
  </fieldset>
{/if}

{#if interactiveRows.length > 0}
  <fieldset
    class="flex flex-col gap-2"
    data-testid="one-shot-reuse-confirmations"
  >
    <legend class="text-helper font-bold text-chrome-muted">
      Possible existing vault matches
    </legend>
    {#each interactiveRows as row (row.sourceId)}
      <div
        class="flex flex-col gap-1.5 rounded border border-chrome-border/60 bg-chrome-surface/60 p-2.5"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs text-chrome-text">
            <strong>{row.title}</strong>
            <span class="text-chrome-muted">({row.entityType})</span>
          </span>
          <select
            aria-label={`Match action for ${row.title}`}
            value={row.selectedId}
            disabled={busy}
            onchange={(e) =>
              onSelectReuse(row.sourceId, e.currentTarget.value || null)}
            class="rounded border border-chrome-muted bg-chrome-bg px-2.5 py-1 text-xs text-chrome-text outline-none focus:border-chrome-accent disabled:opacity-50"
          >
            <option value="">Create new</option>
            {#each row.candidates as candidate (candidate.entityId)}
              <option value={candidate.entityId}>
                Reuse existing: {row.optionLabels.get(candidate.entityId)}
              </option>
            {/each}
          </select>
        </div>
        <p class="text-helper text-chrome-muted">{row.helperNote}</p>
      </div>
    {/each}
  </fieldset>
{/if}
