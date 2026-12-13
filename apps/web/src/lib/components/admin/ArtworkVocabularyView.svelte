<script lang="ts">
  /**
   * The Vocabulary view (#5884): words, tags and releases of the artwork
   * vocabulary. Edits go to a draft on the Worker. Nothing reaches players
   * until a release is published.
   */
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import ArtworkDraftAssets from "./ArtworkDraftAssets.svelte";
  import ArtworkTagEditor from "./ArtworkTagEditor.svelte";
  import ArtworkVocabularyEditor from "./ArtworkVocabularyEditor.svelte";
  import ArtworkVocabularyRelease from "./ArtworkVocabularyRelease.svelte";

  let {
    service,
    token,
    assets,
    rows,
    reviewer,
    onreleased,
  }: {
    service: ArtworkVocabularyService;
    token: string;
    assets: readonly ArtworkAsset[];
    rows: readonly unknown[];
    reviewer: string;
    /** Called after a publish or rollback, so other views use the new live release. */
    onreleased?: () => void;
  } = $props();

  let tab = $state<"words" | "assets" | "tags" | "release">("words");
  let draft = $state<VocabularyDraft | null>(null);
  let loading = $state(false);
  let error = $state("");
  let bulkWord = $state("");

  const taggableAssets = $derived.by(() => {
    const ids = new Set(assets.map((asset) => asset.id));
    const added = (draft?.assets ?? [])
      .map((row) => row.asset)
      .filter((asset) => !ids.has(asset.id));
    return [...assets, ...added];
  });

  let latest = 0;
  async function load() {
    const request = ++latest;
    loading = true;
    error = "";
    try {
      const result = await service.draft(token);
      if (request === latest) draft = result;
    } catch (cause) {
      if (request === latest)
        error =
          cause instanceof AdminConsoleError
            ? cause.message
            : "Could not load the vocabulary draft.";
    } finally {
      if (request === latest) loading = false;
    }
  }

  $effect(() => {
    void load();
  });

  const released = async () => {
    await load();
    onreleased?.();
  };
</script>

{#snippet tabPanel(current: VocabularyDraft)}
  {#if tab === "words"}
    <ArtworkVocabularyEditor
      {service}
      {token}
      draft={current}
      {reviewer}
      onchanged={load}
      ontagword={(word) => {
        bulkWord = word;
        tab = "tags";
      }}
    />
  {:else if tab === "assets"}
    <ArtworkDraftAssets
      {service}
      {token}
      draft={current}
      {reviewer}
      onchanged={load}
    />
  {:else if tab === "tags"}
    {#key bulkWord}
      <ArtworkTagEditor
        {service}
        {token}
        draft={current}
        assets={taggableAssets}
        {reviewer}
        onchanged={load}
        {bulkWord}
      />
    {/key}
  {:else}
    <ArtworkVocabularyRelease
      {service}
      {token}
      draft={current}
      {assets}
      {rows}
      {reviewer}
      onchanged={released}
    />
  {/if}
{/snippet}

<div
  class="flex flex-col gap-3 text-xs text-theme-text"
  data-testid="artwork-vocabulary"
>
  <p>
    Changes here go into a draft. Players only see them after you publish a
    release to staging, and then to production.
  </p>
  <div
    class="flex items-center gap-2"
    role="group"
    aria-label="Vocabulary section"
  >
    {#each [["words", "Words"], ["assets", "Added artwork"], ["tags", "Asset tags"], ["release", "Release"]] as [value, label] (value)}
      <button
        type="button"
        aria-pressed={tab === value}
        class="rounded border px-2 py-1 {tab === value
          ? 'border-theme-primary bg-theme-primary/10 font-semibold underline'
          : 'border-theme-text hover:underline'}"
        onclick={() => (tab = value as typeof tab)}>{label}</button
      >
    {/each}
    <button
      type="button"
      class="ml-auto inline-flex items-center gap-1 rounded border border-theme-text px-2 py-1 hover:underline disabled:opacity-50"
      disabled={loading}
      onclick={() => void load()}
      ><span class="icon-[lucide--refresh-cw] h-3 w-3" aria-hidden="true"
      ></span>
      Reload draft</button
    >
  </div>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if loading && !draft}
    <p>Loading…</p>
  {:else if draft}
    <p>
      Draft revision {draft.draftRevision}. {draft.entries.length} words, {draft
        .tags.length} retagged assets, {draft.assets?.length ?? 0} added.
    </p>
    {@render tabPanel(draft)}
  {/if}
</div>
