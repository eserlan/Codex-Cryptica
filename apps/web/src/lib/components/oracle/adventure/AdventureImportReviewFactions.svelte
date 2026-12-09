<script lang="ts">
  import type {
    AdventureJsonFaction,
    AdventureJsonV1,
  } from "@codex/adventure-engine";
  import AdventureImportReviewCollectionSection, {
    type ReviewCollectionItem,
  } from "./AdventureImportReviewCollectionSection.svelte";
  import AdventureReviewVisibilityControl from "./AdventureReviewVisibilityControl.svelte";
  import { countUnresolvedByEntityId } from "./adventure-review-collection-helpers.js";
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
    onToggleVisibility: (collection: "factions", index: number) => void;
  } = $props();

  const unresolvedByEntityId = $derived(
    countUnresolvedByEntityId(draft.unresolved),
  );

  const factionEntries = $derived<ReviewCollectionItem<AdventureJsonFaction>[]>(
    draft.factions.map((faction, index) => ({
      item: faction,
      index,
      id: faction.id,
      title: faction.name,
      searchText: `${faction.summary} ${faction.description ?? ""}`,
    })),
  );
</script>

{#if draft.factions.length > 0}
  <AdventureImportReviewCollectionSection
    collectionKey="factions"
    title="Factions"
    emptyMessage="No factions in this module."
    entries={factionEntries}
  >
    {#snippet recordHeaderBadges(entry)}
      {@const faction = entry.item as AdventureJsonFaction}
      <AdventureReviewRecordBadges
        collection="factions"
        index={entry.index}
        record={faction}
        unresolvedCount={unresolvedByEntityId.get(faction.id) ?? 0}
      />
    {/snippet}
    {#snippet recordBody(entry)}
      {@const faction = entry.item as AdventureJsonFaction}
      <AdventureReviewFieldRow
        record={faction}
        field="summary"
        text={faction.summary}
        textClass="text-sm text-theme-text"
      />
      {#if faction.description}
        <AdventureReviewFieldRow
          record={faction}
          field="description"
          text={faction.description}
        />
      {/if}
      {#if faction.goals && faction.goals.length > 0}
        <AdventureReviewFieldRow
          record={faction}
          field="goals"
          text={faction.goals.join("; ")}
          prefix="Goals: "
        />
      {/if}
      {#if faction.dispositionTowardsParty}
        <AdventureReviewFieldRow
          record={faction}
          field="dispositionTowardsParty"
          text={faction.dispositionTowardsParty}
          prefix="Disposition: "
        />
      {/if}
      <AdventureReviewExtraGmFields
        record={faction}
        displayedFields={[
          "summary",
          "description",
          "goals",
          "dispositionTowardsParty",
        ]}
      />
      <AdventureReviewVisibilityControl
        collection="factions"
        index={entry.index}
        visibility={faction.visibility}
        label={`faction ${faction.name}`}
        disabled={isLocked}
        onToggle={() => onToggleVisibility("factions", entry.index)}
      />
    {/snippet}
  </AdventureImportReviewCollectionSection>
{/if}
