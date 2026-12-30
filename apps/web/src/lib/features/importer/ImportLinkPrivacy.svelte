<script lang="ts">
  import { refsOf, type CCImportSession } from "@codex/importer";

  interface Props {
    session: CCImportSession;
    onConfirm?: (index: number, confirmed: boolean) => void;
  }

  let { session, onConfirm }: Props = $props();

  let itemsByRef = $derived(
    new Map(
      session.items.flatMap((item) =>
        refsOf(item).map((ref) => [ref, item] as const),
      ),
    ),
  );
  let hiddenCount = $derived(
    session.relationships.filter(({ draft }) => draft.visibility === "hidden")
      .length,
  );
  // Links of an entry that is skipped or left out aren't changed.
  let reveals = $derived(
    session.relationships.flatMap((rel, index) => {
      const from = itemsByRef.get(rel.draft.fromRef);
      const to = itemsByRef.get(rel.draft.toRef);
      // An entry outside the file has no decision: its links are always added.
      const isUpdated =
        !from ||
        (from.decision === "include" && from.matchDecision === "update");
      if (!rel.reveals || !isUpdated) return [];
      const name = rel.draft.label || rel.draft.type;
      return [
        {
          index,
          confirmed: rel.revealConfirmed ?? false,
          text: `${from?.draft.title ?? rel.draft.fromRef} → ${to?.draft.title ?? rel.draft.toRef} (${name})`,
        },
      ];
    }),
  );

  // Thousands of checkboxes at once would freeze the review.
  const STEP = 100;
  let shown = $state(STEP);
  let remaining = $derived(reveals.length - shown);
</script>

{#if hiddenCount > 0}
  <p class="text-xs text-theme-text">{hiddenCount} hidden from players.</p>
{/if}

{#if reveals.length > 0}
  <fieldset
    class="px-3 py-2 border border-amber-500/50 rounded text-xs text-theme-text"
  >
    <legend class="px-1 font-semibold">Show hidden links to players?</legend>
    {#each reveals.slice(0, shown) as reveal (reveal.index)}
      <label class="flex items-start gap-2 py-1">
        <input
          type="checkbox"
          class="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-theme-primary)]"
          checked={reveal.confirmed}
          onchange={(event) =>
            onConfirm?.(reveal.index, event.currentTarget.checked)}
        />
        <span class="min-w-0 break-words">{reveal.text}</span>
      </label>
    {/each}
    {#if remaining > 0}
      <button
        type="button"
        class="my-1 underline"
        onclick={() => (shown += STEP)}
      >
        Show {Math.min(STEP, remaining)} more of {remaining}
      </button>
    {/if}
    <p class="text-theme-text">Links left unticked stay hidden.</p>
  </fieldset>
{/if}
