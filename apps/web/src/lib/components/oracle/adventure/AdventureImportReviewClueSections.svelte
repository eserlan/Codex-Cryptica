<script lang="ts">
  import {
    isRecordFieldGmOnly,
    type AdventureJsonClue,
    type AdventureJsonItem,
    type AdventureJsonRumour,
    type AdventureJsonV1,
  } from "@codex/adventure-engine";
  import AdventureImportReviewCollectionSection, {
    type ReviewCollectionItem,
  } from "./AdventureImportReviewCollectionSection.svelte";
  import {
    countUnresolvedByEntityId,
    snippetTitle,
  } from "./adventure-review-collection-helpers.js";
  import AdventureReviewVisibilityControl from "./AdventureReviewVisibilityControl.svelte";
  import AdventureReviewExtraGmFields from "./AdventureReviewExtraGmFields.svelte";
  import AdventureReviewRecordBadges from "./AdventureReviewRecordBadges.svelte";
  import AdventureReviewFieldRow from "./AdventureReviewFieldRow.svelte";

  let {
    draft,
    isLocked,
    onToggleVisibility,
  }: {
    draft: AdventureJsonV1;
    isLocked: boolean;
    onToggleVisibility: (
      collection: "clues" | "rumours" | "items",
      index: number,
    ) => void;
  } = $props();

  const unresolvedByEntityId = $derived(
    countUnresolvedByEntityId(draft.unresolved),
  );

  const clueEntries = $derived<ReviewCollectionItem<AdventureJsonClue>[]>(
    draft.clues.map((clue, index) => ({
      item: clue,
      index,
      id: clue.id,
      title:
        clue.visibility === "gm-only"
          ? "GM-only clue"
          : isRecordFieldGmOnly(clue, "text")
            ? "Clue (GM-only text)"
            : snippetTitle(clue.text, clue.id),
      searchText: `${clue.text} ${clue.reveals ?? ""}`,
    })),
  );

  const rumourEntries = $derived<ReviewCollectionItem<AdventureJsonRumour>[]>(
    draft.rumours.map((rumour, index) => ({
      item: rumour,
      index,
      id: rumour.id,
      title:
        rumour.visibility === "gm-only"
          ? "GM-only rumour"
          : isRecordFieldGmOnly(rumour, "text")
            ? "Rumour (GM-only text)"
            : snippetTitle(rumour.text, rumour.id),
      subtitle: rumour.truth,
      searchText: rumour.text,
    })),
  );

  const itemEntries = $derived<ReviewCollectionItem<AdventureJsonItem>[]>(
    draft.items.map((item, index) => ({
      item,
      index,
      id: item.id,
      title: item.name,
      searchText: `${item.summary} ${item.description ?? ""}`,
    })),
  );
</script>

<AdventureImportReviewCollectionSection
  collectionKey="clues"
  title="Clues"
  emptyMessage="No clues in this module."
  entries={clueEntries}
>
  {#snippet recordHeaderBadges(entry)}
    {@const clue = entry.item as AdventureJsonClue}
    <AdventureReviewRecordBadges
      collection="clues"
      index={entry.index}
      record={clue}
      unresolvedCount={unresolvedByEntityId.get(clue.id) ?? 0}
    />
  {/snippet}
  {#snippet recordBody(entry)}
    {@const clue = entry.item as AdventureJsonClue}
    <AdventureReviewFieldRow
      record={clue}
      field="text"
      text={clue.text}
      textClass="text-sm text-theme-text"
    />
    {#if clue.reveals}
      <AdventureReviewFieldRow
        record={clue}
        field="reveals"
        text={clue.reveals}
        prefix="Reveals: "
        alwaysGmWhenPlayerVisible
      />
    {/if}
    <AdventureReviewExtraGmFields
      record={clue}
      displayedFields={["text", "reveals"]}
    />
    <AdventureReviewVisibilityControl
      collection="clues"
      index={entry.index}
      visibility={clue.visibility}
      label={`clue ${entry.index + 1}`}
      disabled={isLocked}
      onToggle={() => onToggleVisibility("clues", entry.index)}
    />
  {/snippet}
</AdventureImportReviewCollectionSection>

{#if draft.rumours.length > 0}
  <AdventureImportReviewCollectionSection
    collectionKey="rumours"
    title="Rumours"
    emptyMessage="No rumours in this module."
    entries={rumourEntries}
  >
    {#snippet recordHeaderBadges(entry)}
      {@const rumour = entry.item as AdventureJsonRumour}
      <AdventureReviewRecordBadges
        collection="rumours"
        index={entry.index}
        record={rumour}
        unresolvedCount={unresolvedByEntityId.get(rumour.id) ?? 0}
      />
    {/snippet}
    {#snippet recordBody(entry)}
      {@const rumour = entry.item as AdventureJsonRumour}
      <AdventureReviewFieldRow
        record={rumour}
        field="text"
        text={rumour.text}
        textClass="text-sm text-theme-text"
      />
      <AdventureReviewFieldRow
        record={rumour}
        field="truth"
        text={rumour.truth}
        prefix="Truth: "
        alwaysGmWhenPlayerVisible
      />
      <AdventureReviewExtraGmFields
        record={rumour}
        displayedFields={["text", "truth"]}
      />
      <AdventureReviewVisibilityControl
        collection="rumours"
        index={entry.index}
        visibility={rumour.visibility}
        label={`rumour ${entry.index + 1}`}
        disabled={isLocked}
        onToggle={() => onToggleVisibility("rumours", entry.index)}
      />
    {/snippet}
  </AdventureImportReviewCollectionSection>
{/if}

{#if draft.items.length > 0}
  <AdventureImportReviewCollectionSection
    collectionKey="items"
    title="Items"
    emptyMessage="No items in this module."
    entries={itemEntries}
  >
    {#snippet recordHeaderBadges(entry)}
      {@const item = entry.item as AdventureJsonItem}
      <AdventureReviewRecordBadges
        collection="items"
        index={entry.index}
        record={item}
        unresolvedCount={unresolvedByEntityId.get(item.id) ?? 0}
      />
    {/snippet}
    {#snippet recordBody(entry)}
      {@const item = entry.item as AdventureJsonItem}
      <AdventureReviewFieldRow
        record={item}
        field="summary"
        text={item.summary}
        textClass="text-sm text-theme-text"
      />
      {#if item.description}
        <AdventureReviewFieldRow
          record={item}
          field="description"
          text={item.description}
        />
      {/if}
      <AdventureReviewExtraGmFields
        record={item}
        displayedFields={["summary", "description"]}
      />
      <AdventureReviewVisibilityControl
        collection="items"
        index={entry.index}
        visibility={item.visibility}
        label={`item ${item.name}`}
        disabled={isLocked}
        onToggle={() => onToggleVisibility("items", entry.index)}
      />
    {/snippet}
  </AdventureImportReviewCollectionSection>
{/if}
