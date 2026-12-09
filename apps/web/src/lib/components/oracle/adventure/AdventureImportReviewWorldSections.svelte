<script lang="ts">
  import {
    isRecordFieldGmOnly,
    type AdventureJsonActor,
    type AdventureJsonLocation,
    type AdventureJsonV1,
  } from "@codex/adventure-engine";
  import AdventureImportReviewCollectionSection, {
    type ReviewCollectionItem,
  } from "./AdventureImportReviewCollectionSection.svelte";
  import { countUnresolvedByEntityId } from "./adventure-review-collection-helpers.js";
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
      collection: "locations" | "actors" | "factions",
      index: number,
    ) => void;
  } = $props();

  const unresolvedByEntityId = $derived(
    countUnresolvedByEntityId(draft.unresolved),
  );

  const locationEntries = $derived<
    ReviewCollectionItem<AdventureJsonLocation>[]
  >(
    draft.locations.map((loc, index) => ({
      item: loc,
      index,
      id: loc.id,
      title: loc.name,
      searchText: `${loc.summary} ${loc.description ?? ""}`,
    })),
  );

  const actorEntries = $derived<ReviewCollectionItem<AdventureJsonActor>[]>(
    draft.actors.map((actor, index) => ({
      item: actor,
      index,
      id: actor.id,
      title: actor.name,
      subtitle: isRecordFieldGmOnly(actor, "role") ? undefined : actor.role,
      searchText: `${actor.summary} ${actor.motivation ?? ""} ${actor.description ?? ""}`,
    })),
  );
</script>

<AdventureImportReviewCollectionSection
  collectionKey="locations"
  title="Locations"
  emptyMessage="No locations in this module."
  entries={locationEntries}
>
  {#snippet recordHeaderBadges(entry)}
    {@const loc = entry.item as AdventureJsonLocation}
    <AdventureReviewRecordBadges
      collection="locations"
      index={entry.index}
      record={loc}
      unresolvedCount={unresolvedByEntityId.get(loc.id) ?? 0}
    />
  {/snippet}
  {#snippet recordBody(entry)}
    {@const loc = entry.item as AdventureJsonLocation}
    <AdventureReviewFieldRow
      record={loc}
      field="summary"
      text={loc.summary}
      textClass="text-sm text-theme-text"
    />
    {#if loc.description}
      <AdventureReviewFieldRow
        record={loc}
        field="description"
        text={loc.description}
      />
    {/if}
    <AdventureReviewExtraGmFields
      record={loc}
      displayedFields={["summary", "description"]}
    />
    <AdventureReviewVisibilityControl
      collection="locations"
      index={entry.index}
      visibility={loc.visibility}
      label={`location ${loc.name}`}
      disabled={isLocked}
      onToggle={() => onToggleVisibility("locations", entry.index)}
    />
  {/snippet}
</AdventureImportReviewCollectionSection>

<AdventureImportReviewCollectionSection
  collectionKey="actors"
  title="Actors"
  emptyMessage="No actors in this module."
  entries={actorEntries}
>
  {#snippet recordHeaderBadges(entry)}
    {@const actor = entry.item as AdventureJsonActor}
    <AdventureReviewRecordBadges
      collection="actors"
      index={entry.index}
      record={actor}
      unresolvedCount={unresolvedByEntityId.get(actor.id) ?? 0}
    />
  {/snippet}
  {#snippet recordBody(entry)}
    {@const actor = entry.item as AdventureJsonActor}
    <AdventureReviewFieldRow
      record={actor}
      field="summary"
      text={actor.summary}
      textClass="text-sm text-theme-text"
    />
    {#if actor.description}
      <AdventureReviewFieldRow
        record={actor}
        field="description"
        text={actor.description}
      />
    {/if}
    {#if actor.role}
      <AdventureReviewFieldRow
        record={actor}
        field="role"
        text={actor.role}
        prefix="Role: "
      />
    {/if}
    {#if actor.motivation}
      <AdventureReviewFieldRow
        record={actor}
        field="motivation"
        text={actor.motivation}
        prefix="Motivation: "
      />
    {/if}
    {#if actor.disposition}
      <AdventureReviewFieldRow
        record={actor}
        field="disposition"
        text={actor.disposition}
        prefix="Disposition: "
      />
    {/if}
    <AdventureReviewExtraGmFields
      record={actor}
      displayedFields={[
        "summary",
        "description",
        "role",
        "motivation",
        "disposition",
      ]}
    />
    <AdventureReviewVisibilityControl
      collection="actors"
      index={entry.index}
      visibility={actor.visibility}
      label={`actor ${actor.name}`}
      disabled={isLocked}
      onToggle={() => onToggleVisibility("actors", entry.index)}
    />
  {/snippet}
</AdventureImportReviewCollectionSection>
