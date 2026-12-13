<script lang="ts">
  import type {
    AdventureJsonScene,
    AdventureJsonV1,
  } from "@codex/adventure-engine";
  import AdventureImportReviewCollectionSection, {
    type ReviewCollectionItem,
  } from "./AdventureImportReviewCollectionSection.svelte";
  import {
    countUnresolvedByEntityId,
    hasFieldGmBadge,
  } from "./adventure-review-collection-helpers.js";
  import AdventureReviewVisibilityControl from "./AdventureReviewVisibilityControl.svelte";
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
    onToggleVisibility: (
      collection: "scenes" | "encounters",
      index: number,
    ) => void;
  } = $props();

  function formatReadAloud(readAloud: string | string[] | undefined): string[] {
    if (!readAloud) return [];
    return Array.isArray(readAloud) ? readAloud : [readAloud];
  }

  const unresolvedByEntityId = $derived(
    countUnresolvedByEntityId(draft.unresolved),
  );

  const sceneEntries = $derived<ReviewCollectionItem<AdventureJsonScene>[]>(
    draft.scenes.map((scene, index) => ({
      item: scene,
      index,
      id: scene.id,
      title: scene.title,
      searchText: `${scene.summary} ${scene.body ?? ""}`,
    })),
  );
</script>

<AdventureImportReviewCollectionSection
  collectionKey="scenes"
  title="Scenes"
  emptyMessage="No scenes in this module."
  entries={sceneEntries}
>
  {#snippet recordHeaderBadges(entry)}
    {@const scene = entry.item as AdventureJsonScene}
    <AdventureReviewRecordBadges
      collection="scenes"
      index={entry.index}
      record={scene}
      unresolvedCount={unresolvedByEntityId.get(scene.id) ?? 0}
    />
  {/snippet}
  {#snippet recordBody(entry)}
    {@const scene = entry.item as AdventureJsonScene}
    <AdventureReviewFieldRow
      record={scene}
      field="summary"
      text={scene.summary}
      textClass="text-sm text-theme-text"
    />
    {#each formatReadAloud(scene.readAloud) as excerpt}
      <div class="flex flex-wrap items-start gap-2">
        <blockquote
          class="border-l-2 border-theme-primary/50 pl-3 text-sm italic text-theme-text"
        >
          {excerpt}
        </blockquote>
        {#if hasFieldGmBadge(scene, "readAloud")}
          <AdventureReviewFieldGmBadge />
        {/if}
      </div>
    {/each}
    {#if scene.body}
      <AdventureReviewFieldRow record={scene} field="body" text={scene.body} />
    {/if}
    {#if scene.conditions && scene.conditions.length > 0}
      <AdventureReviewFieldRow
        record={scene}
        field="conditions"
        text={scene.conditions.join("; ")}
        prefix="Conditions: "
      />
    {/if}
    <AdventureReviewExtraGmFields
      record={scene}
      displayedFields={["summary", "readAloud", "body", "conditions"]}
    />
    <AdventureReviewVisibilityControl
      collection="scenes"
      index={entry.index}
      visibility={scene.visibility}
      label={`scene ${scene.title}`}
      disabled={isLocked}
      onToggle={() => onToggleVisibility("scenes", entry.index)}
    />
  {/snippet}
</AdventureImportReviewCollectionSection>
