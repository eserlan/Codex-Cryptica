<script lang="ts">
  import type {
    AdventureJsonEncounter,
    AdventureJsonV1,
  } from "@codex/adventure-engine";
  import AdventureImportReviewCollectionSection, {
    type ReviewCollectionItem,
  } from "./AdventureImportReviewCollectionSection.svelte";
  import AdventureReviewVisibilityControl from "./AdventureReviewVisibilityControl.svelte";
  import {
    countUnresolvedByEntityId,
    hasFieldGmBadge,
  } from "./adventure-review-collection-helpers.js";
  import AdventureReviewFieldGmBadge from "./AdventureReviewFieldGmBadge.svelte";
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
    onToggleVisibility: (collection: "encounters", index: number) => void;
  } = $props();

  const unresolvedByEntityId = $derived(
    countUnresolvedByEntityId(draft.unresolved),
  );

  const encounterEntries = $derived<
    ReviewCollectionItem<AdventureJsonEncounter>[]
  >(
    draft.encounters.map((encounter, index) => ({
      item: encounter,
      index,
      id: encounter.id,
      title: encounter.title ?? encounter.id,
      searchText: encounter.description,
    })),
  );
</script>

<AdventureImportReviewCollectionSection
  collectionKey="encounters"
  title="Encounters"
  emptyMessage="No encounters in this module."
  entries={encounterEntries}
>
  {#snippet recordHeaderBadges(entry)}
    {@const encounter = entry.item as AdventureJsonEncounter}
    <AdventureReviewRecordBadges
      collection="encounters"
      index={entry.index}
      record={encounter}
      unresolvedCount={unresolvedByEntityId.get(encounter.id) ?? 0}
    />
  {/snippet}
  {#snippet recordBody(entry)}
    {@const encounter = entry.item as AdventureJsonEncounter}
    <AdventureReviewFieldRow
      record={encounter}
      field="description"
      text={encounter.description}
      textClass="text-sm text-theme-text"
    />
    {#if encounter.conditions && encounter.conditions.length > 0}
      <AdventureReviewFieldRow
        record={encounter}
        field="conditions"
        text={encounter.conditions.join("; ")}
        prefix="Conditions: "
      />
    {/if}
    {#if encounter.alternativeSolutions.length > 0}
      <div class="space-y-1">
        {#if hasFieldGmBadge(encounter, "alternativeSolutions")}
          <AdventureReviewFieldGmBadge />
        {/if}
        <ul class="space-y-1 pl-4 text-xs text-theme-text">
          {#each encounter.alternativeSolutions as alt}
            <li><strong>{alt.method}:</strong> {alt.description}</li>
          {/each}
        </ul>
      </div>
    {/if}
    <AdventureReviewExtraGmFields
      record={encounter}
      displayedFields={["description", "conditions", "alternativeSolutions"]}
    />
    <AdventureReviewVisibilityControl
      collection="encounters"
      index={entry.index}
      visibility={encounter.visibility}
      label={`encounter ${encounter.title ?? encounter.id}`}
      disabled={isLocked}
      onToggle={() => onToggleVisibility("encounters", entry.index)}
    />
  {/snippet}
</AdventureImportReviewCollectionSection>
