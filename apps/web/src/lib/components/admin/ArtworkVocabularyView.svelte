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
    syncVersion = 0,
    onreleased,
    ondraftloaded,
  }: {
    service: ArtworkVocabularyService;
    token: string;
    assets: readonly ArtworkAsset[];
    rows: readonly unknown[];
    reviewer: string;
    /** Incremented by the parent after an external publish so this tab reloads its draft. */
    syncVersion?: number;
    /** Called after a publish or rollback, so other views use the new live release. */
    onreleased?: () => void;
    /** Called whenever this view loads an updated draft, keeping parent banners in sync. */
    ondraftloaded?: (draft: VocabularyDraft) => void;
  } = $props();

  let tab = $state<"words" | "tags" | "artwork" | "release">("words");
  let draft = $state<VocabularyDraft | null>(null);
  let loading = $state(false);
  let error = $state("");
  let bulkWord = $state("");

  let latest = 0;
  async function load() {
    const request = ++latest;
    loading = true;
    error = "";
    try {
      const result = await service.draft(token);
      if (request === latest) {
        draft = result;
        ondraftloaded?.(result);
      }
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
    void syncVersion;
    void load();
  });

  const added = $derived(draft?.assets ?? []);
  // When seed_imported is active, draft.assets holds the entire editable D1 catalogue.
  const taggable = $derived(
    draft?.seedImported
      ? added.map((row) => row.asset)
      : [...assets, ...added.map((row) => row.asset)],
  );
  const sectionTabs = $derived([
    ["words", "Words"],
    ["tags", "Asset tags"],
    [
      "artwork",
      draft?.seedImported
        ? `Catalogue (${added.length})`
        : `New artwork (${added.length})`,
    ],
    ["release", "Release"],
  ] as const);
  const assetSummaryNoun = $derived(
    draft?.seedImported ? "catalogue assets" : "new artwork",
  );

  const released = async () => {
    await load();
    onreleased?.();
  };
</script>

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
    {#each sectionTabs as [value, label] (value)}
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
        .tags.length} retagged assets, {added.length}
      {assetSummaryNoun}.
    </p>
    {#if tab === "words"}
      <ArtworkVocabularyEditor
        {service}
        {token}
        {draft}
        {reviewer}
        onchanged={load}
        ontagword={(word) => {
          bulkWord = word;
          tab = "tags";
        }}
      />
    {:else if tab === "tags"}
      {#key bulkWord}
        <ArtworkTagEditor
          {service}
          {token}
          {draft}
          assets={taggable}
          {reviewer}
          onchanged={load}
          {bulkWord}
        />
      {/key}
    {:else if tab === "artwork"}
      <ArtworkDraftAssets
        {service}
        {token}
        {draft}
        {reviewer}
        onchanged={load}
      />
    {:else}
      <ArtworkVocabularyRelease
        {service}
        {token}
        {draft}
        {assets}
        {rows}
        {reviewer}
        onchanged={released}
      />
    {/if}
  {/if}
</div>
