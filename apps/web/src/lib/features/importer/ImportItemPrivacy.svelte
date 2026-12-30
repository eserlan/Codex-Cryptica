<script lang="ts">
  import type { PreviewItem, PrivacyChange } from "@codex/importer";

  interface Props {
    item: PreviewItem;
    onConfirm?: (
      sourceRef: string,
      change: PrivacyChange,
      confirmed: boolean,
    ) => void;
  }

  let { item, onConfirm }: Props = $props();

  const CONFIRMATIONS: Record<PrivacyChange, string> = {
    reveal: "Show this entry to players",
    "replace-gm-notes": "Replace your GM Notes",
    "clear-gm-notes": "Clear your GM Notes",
  };

  const hasHiddenMarker = (values?: readonly string[]) =>
    Boolean(values?.some((value) => value.trim().toLowerCase() === "hidden"));
  const isConfirmed = (change: PrivacyChange) =>
    item.confirmedPrivacyChanges?.includes(change) ?? false;

  // A change that isn't ticked is left out of the update.
  const isWithheld = (change: PrivacyChange) =>
    (item.privacyChanges?.includes(change) ?? false) && !isConfirmed(change);

  type PrivateContent = Partial<
    Pick<PreviewItem["draft"], "visibility" | "labels" | "tags" | "lore">
  >;
  /** The entry's private content once the chosen action is done. */
  let result: PrivateContent = $derived.by(() => {
    const { draft, existing } = item;
    // A second copy, or a new entry, has only what the file says.
    if (!item.match || !existing || item.matchDecision === "create") {
      return draft;
    }
    if (item.matchDecision !== "update") return existing;
    const isRevealed =
      item.privacyChanges?.includes("reveal") && isConfirmed("reveal");
    // An update keeps what the file doesn't mention.
    return {
      visibility:
        (isWithheld("reveal") ? undefined : draft.visibility) ??
        existing.visibility,
      // Showing the entry also takes away its "hidden" label.
      labels: [
        ...(existing.labels ?? []).filter(
          (label) => !(isRevealed && hasHiddenMarker([label])),
        ),
        ...draft.labels,
      ],
      tags: [...(draft.tags ?? []), ...(existing.tags ?? [])],
      lore:
        (isWithheld("clear-gm-notes") ? undefined : draft.lore) ??
        existing.lore,
    };
  });
  let isHidden = $derived(
    result.visibility === "hidden" ||
      hasHiddenMarker(result.labels) ||
      hasHiddenMarker(result.tags),
  );
  let hasGmNotes = $derived(Boolean(result.lore?.trim()));
  let changes = $derived(
    item.decision === "include" && item.matchDecision === "update"
      ? (item.privacyChanges ?? [])
      : [],
  );
</script>

{#if isHidden || hasGmNotes}
  <div
    class="flex flex-wrap gap-2 px-4 pb-3 pl-11 -mt-1 text-micro font-bold uppercase font-header tracking-wider text-theme-text"
  >
    {#if isHidden}
      <span class="inline-flex items-center gap-1">
        <span aria-hidden="true" class="icon-[lucide--eye-off] h-3.5 w-3.5"
        ></span>
        Hidden from players
      </span>
    {/if}
    {#if hasGmNotes}
      <span class="inline-flex items-center gap-1">
        <span aria-hidden="true" class="icon-[lucide--lock] h-3.5 w-3.5"></span>
        Has GM Notes
      </span>
    {/if}
  </div>
{/if}

{#if changes.length > 0}
  <fieldset
    class="mx-4 mb-3 px-3 py-2 border border-amber-500/50 rounded text-xs text-theme-text"
  >
    <legend class="px-1 font-semibold">
      Confirm changes to private content
    </legend>
    {#each changes as change (change)}
      <label class="flex items-center gap-2 py-1">
        <input
          type="checkbox"
          class="h-4 w-4 accent-[var(--color-theme-primary)]"
          checked={item.confirmedPrivacyChanges?.includes(change) ?? false}
          onchange={(event) =>
            onConfirm?.(item.sourceRef, change, event.currentTarget.checked)}
          aria-label={`${CONFIRMATIONS[change]}: ${item.draft.title}`}
        />
        {CONFIRMATIONS[change]}
      </label>
    {/each}
    <p class="text-theme-text">
      Anything left unticked stays as it is. The rest of the entry is updated.
    </p>
  </fieldset>
{/if}
