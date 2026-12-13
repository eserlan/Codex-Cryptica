<script lang="ts">
  /**
   * One hand-made subject under the live release and the draft. A new word has
   * no demand rows yet, so this is how its effect is seen before publishing.
   */
  import {
    partitionVisualCues,
    type ArtworkAsset,
  } from "@codex/adventure-artwork-engine";
  import {
    compareTestSubject,
    withArtworkVocabulary,
    type ArtworkVocabulary,
    type ImpactSide,
  } from "@codex/adventure-artwork-engine/vocabulary";
  import { assetTypesAndGenres } from "#lib/services/admin/artwork-vocabulary-labels.js";
  import LabeledSelect from "./LabeledSelect.svelte";

  let {
    assets,
    from,
    to,
  }: {
    assets: readonly ArtworkAsset[];
    from: ArtworkVocabulary | null;
    to: ArtworkVocabulary | null;
  } = $props();

  let type = $state("npc");
  let genre = $state("");
  let cues = $state("");
  let result = $state<{ before: ImpactSide; after: ImpactSide } | null>(null);

  const facets = $derived(assetTypesAndGenres(assets));
  const describe = (side: ImpactSide) =>
    side.candidateId ? `${side.candidateId} (${side.quality})` : "no match";

  function run() {
    if (!from || !to) return;
    const words = cues
      .split(",")
      .map((cue) => cue.trim().toLowerCase())
      .filter(Boolean);
    // Cues are sorted into fields by the new draft, so a brand-new word lands
    // in the right place; the old release simply does not know it.
    const typed = withArtworkVocabulary(to, () =>
      partitionVisualCues(type as ArtworkAsset["type"], words),
    );
    result = compareTestSubject(
      {
        type: type as ArtworkAsset["type"],
        ...(genre ? { genre: genre as never } : {}),
        ...typed,
      },
      assets,
      from,
      to,
    );
  }
</script>

<section class="flex flex-col gap-2 border-t border-theme-border pt-3 text-xs">
  <h3 class="font-semibold">Try a test subject</h3>
  <p>
    A new word has no demand yet. Describe a subject to see which portrait it
    gets before and after.
  </p>
  <div class="flex flex-wrap items-end gap-2">
    <LabeledSelect
      label="Subject type"
      bind:value={type}
      options={facets.types}
    />
    <LabeledSelect
      label="Subject genre"
      bind:value={genre}
      options={facets.genres}
      placeholder="Any"
    />
    <label class="flex flex-col gap-1"
      >Subject cues (separate with commas)
      <input
        bind:value={cues}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>
    <button
      type="button"
      class="rounded border border-theme-text px-2 py-1 disabled:opacity-50"
      disabled={!from || !to || !cues.trim()}
      onclick={run}>Run subject</button
    >
  </div>
  {#if result}
    <p data-testid="subject-result">
      Before: {describe(result.before)}. After: {describe(result.after)}.
    </p>
  {/if}
</section>
