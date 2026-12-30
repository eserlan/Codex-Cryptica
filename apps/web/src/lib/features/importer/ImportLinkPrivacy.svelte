<script lang="ts">
  import { refsOf, type CCImportSession } from "@codex/importer";

  interface Props {
    session: CCImportSession;
    onConfirm?: (index: number, confirmed: boolean) => void;
  }

  let { session, onConfirm }: Props = $props();

  // Ticking a link changes neither list, so neither is searched again.
  let items = $derived(session.items);
  let relationships = $derived(session.relationships);

  let itemsByRef = $derived(
    new Map(
      items.flatMap((item) => refsOf(item).map((ref) => [ref, item] as const)),
    ),
  );
  let reveals = $derived(
    [...relationships.keys()].filter((index) => {
      const { reveals, draft } = relationships[index];
      if (!reveals) return false;
      // Links of an entry that is skipped or left out aren't changed. An entry
      // outside the file has no decision: its links are always added.
      const from = itemsByRef.get(draft.fromRef);
      // A link to an entry that is left out isn't imported.
      if (itemsByRef.get(draft.toRef)?.decision === "ignore") return false;
      return (
        !from ||
        (from.decision === "include" &&
          (from.matchDecision ?? "skip") !== "skip")
      );
    }),
  );

  /** The links that are hidden after the import if no box is ticked. */
  let hiddenIfUnticked = $derived(
    new Set(
      [...relationships.keys()].filter((index) => {
        const { draft, storedHidden } = relationships[index];
        const from = itemsByRef.get(draft.fromRef);
        const to = itemsByRef.get(draft.toRef);
        if (from?.decision === "ignore" || to?.decision === "ignore") {
          return false;
        }
        // A skipped entry's links stay as they are.
        if (from?.match && (from.matchDecision ?? "skip") === "skip") {
          return storedHidden;
        }
        // A new copy gets a new link instead of the stored one.
        const isNewLink =
          from?.matchDecision === "create" || to?.matchDecision === "create";
        return draft.visibility === "hidden" || (storedHidden && !isNewLink);
      }),
    ),
  );
  let shownIfTicked = $derived(
    new Set(reveals.filter((index) => hiddenIfUnticked.has(index))),
  );
  // Ticking a box looks only at the ticked links, not at every link again.
  let hiddenCount = $derived.by(() => {
    let count = hiddenIfUnticked.size;
    for (const index of session.confirmedReveals ?? []) {
      if (shownIfTicked.has(index)) count--;
    }
    return count;
  });

  const titleOf = (ref: string) => itemsByRef.get(ref)?.draft.title ?? ref;

  // Thousands of checkboxes at once would freeze the review.
  const PAGE_SIZE = 100;
  let requestedPage = $state(0);
  let pageCount = $derived(Math.ceil(reveals.length / PAGE_SIZE));
  // Skipping entries shortens the list, so the page may no longer exist.
  let page = $derived(Math.max(0, Math.min(requestedPage, pageCount - 1)));
  let start = $derived(page * PAGE_SIZE);
  let visible = $derived(
    reveals.slice(start, start + PAGE_SIZE).map((index) => {
      const { fromRef, toRef, label, type } = relationships[index].draft;
      return {
        index,
        confirmed: session.confirmedReveals?.has(index) ?? false,
        text: `${titleOf(fromRef)} → ${titleOf(toRef)} (${label || type})`,
      };
    }),
  );
</script>

{#if hiddenCount > 0}
  <p class="text-xs text-theme-text">{hiddenCount} hidden from players.</p>
{/if}

{#if reveals.length > 0}
  <fieldset
    class="px-3 py-2 border border-amber-500/50 rounded text-xs text-theme-text"
  >
    <legend class="px-1 font-semibold">Show hidden links to players?</legend>
    {#each visible as reveal (reveal.index)}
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
    {#if pageCount > 1}
      <div class="my-1 flex flex-wrap items-center gap-3">
        <button
          type="button"
          class="underline disabled:no-underline"
          disabled={page === 0}
          onclick={() => (requestedPage = page - 1)}>Previous</button
        >
        <span role="status"
          >{start + 1}–{start + visible.length} of {reveals.length}</span
        >
        <button
          type="button"
          class="underline disabled:no-underline"
          disabled={page === pageCount - 1}
          onclick={() => (requestedPage = page + 1)}>Next</button
        >
      </div>
    {/if}
    <p class="text-theme-text">Links left unticked won't be shown.</p>
  </fieldset>
{/if}
