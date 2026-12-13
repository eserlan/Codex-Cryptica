<script lang="ts">
  /**
   * The words in the draft vocabulary (#5884): search, add, change synonyms,
   * rename, retire and reinstate. Nothing here is live until it is published.
   */
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
    VocabularyWordRow,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import {
    failureOf,
    type WordLine,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";
  import ArtworkAddWord from "./ArtworkAddWord.svelte";
  import ArtworkWordActions from "./ArtworkWordActions.svelte";
  import ArtworkWordRow from "./ArtworkWordRow.svelte";

  let {
    service,
    token,
    draft,
    reviewer,
    onchanged,
    ontagword,
  }: {
    service: ArtworkVocabularyService;
    token: string;
    draft: VocabularyDraft;
    reviewer: string;
    onchanged: () => void | Promise<void>;
    /** Opens the tag editor to tag assets with a word. */
    ontagword?: (word: string) => void;
  } = $props();

  let search = $state("");
  let saving = $state(false);
  let error = $state("");
  let panel = $state<{
    word: string;
    kind: "synonyms" | "rename" | "retire";
  } | null>(null);

  const rowOf = (name: string): VocabularyWordRow | undefined =>
    draft.words.find((row) => row.word === name);

  const lines = $derived.by(() => {
    const active: WordLine[] = draft.entries.map((entry) => ({
      entry,
      status: "active",
      row: rowOf(entry.word),
    }));
    const gone: WordLine[] = draft.words
      .filter((row) => row.status !== "active")
      .map((row) => ({
        entry: {
          word: row.word,
          facets: row.facets,
          synonyms: row.synonyms,
          origin: row.origin,
          usage: 0,
        },
        status: row.status,
        row,
      }));
    const needle = search.trim().toLowerCase();
    return [...active, ...gone].filter(
      ({ entry }) =>
        !needle ||
        entry.word.includes(needle) ||
        entry.synonyms.some((s) => s.includes(needle)),
    );
  });

  async function reinstate(line: WordLine) {
    saving = true;
    error = "";
    try {
      await service.reinstateWord(token, line.entry.word, {
        reviewer,
        expectedRevision: line.row?.revision,
      });
      await onchanged();
    } catch (cause) {
      error = failureOf(cause, "Could not reinstate the word.").message;
    } finally {
      saving = false;
    }
  }

  const inputClass =
    "rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text";
</script>

<div data-testid="vocabulary-editor" class="flex flex-col gap-3 text-xs">
  <ArtworkAddWord {service} {token} {draft} {reviewer} {onchanged} />
  {#if error}
    <p role="alert">{error}</p>
  {/if}
  {#if !reviewer}
    <p>Enter your name above to make changes.</p>
  {/if}

  <label class="flex items-center gap-1"
    >Search words
    <input bind:value={search} class={inputClass} />
  </label>

  <table class="w-full border-collapse text-left">
    <thead>
      <tr class="border-b border-theme-border">
        <th class="py-1">Word</th>
        <th>Kind</th>
        <th>Synonyms</th>
        <th>Origin</th>
        <th>Status</th>
        <th>Used by</th>
        <th><span class="sr-only">Actions</span></th>
      </tr>
    </thead>
    <tbody>
      {#each lines as line (line.entry.word + line.status)}
        <ArtworkWordRow
          {line}
          disabled={saving || !reviewer}
          canTag={ontagword !== undefined}
          onaction={(action) =>
            action === "reinstate"
              ? void reinstate(line)
              : action === "tag"
                ? ontagword?.(line.entry.word)
                : (panel = { word: line.entry.word, kind: action })}
        />
        {#if panel && panel.word === line.entry.word && line.status === "active"}
          {#key panel.kind}
            <ArtworkWordActions
              {service}
              {token}
              {draft}
              entry={line.entry}
              kind={panel.kind}
              {reviewer}
              {onchanged}
              onclose={() => (panel = null)}
            />
          {/key}
        {/if}
      {/each}
    </tbody>
  </table>
</div>
