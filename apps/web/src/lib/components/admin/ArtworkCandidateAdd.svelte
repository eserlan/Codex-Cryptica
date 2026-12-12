<script lang="ts">
  /**
   * One-step "Add to vocabulary" for a candidate word (#5884): a new word with
   * one facet, or a synonym of an existing word. One request adds it to the
   * draft and marks the candidate as added. It is not live until published.
   */
  import type { ArtworkVocabularyFacet } from "@codex/adventure-artwork-engine/vocabulary";
  import {
    candidateAddRequest,
    type CandidateChoice,
  } from "#lib/services/admin/artwork-candidates.js";
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import {
    FACET_IDS,
    FACET_LABELS,
    failureOf,
    parseSynonyms,
    wordEditIssues,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";

  let {
    word,
    service,
    token,
    draft,
    reviewer,
    onadded,
  }: {
    word: string;
    service: ArtworkVocabularyService;
    token: string;
    draft: VocabularyDraft | null;
    reviewer: string;
    onadded: () => void | Promise<void>;
  } = $props();

  let kind = $state<ArtworkVocabularyFacet | "synonym-of">("feature");
  let base = $state("");
  let synonymText = $state("");
  let saving = $state(false);
  let error = $state("");

  const synonyms = $derived(parseSynonyms(synonymText));
  const choice = $derived<CandidateChoice>(
    kind === "synonym-of"
      ? { kind: "synonym", base }
      : { kind: "facet", facet: kind, synonyms },
  );
  const problems = $derived(
    draft && kind !== "synonym-of"
      ? wordEditIssues(draft, { word, facets: [kind], synonyms }).map(
          (i) => i.message,
        )
      : [],
  );
  const request = $derived(
    draft ? candidateAddRequest(word, choice, draft) : null,
  );

  async function add() {
    if (!request) return;
    saving = true;
    error = "";
    try {
      await service.saveWord(token, request.word, {
        ...request.input,
        reviewer,
      });
      await onadded();
    } catch (cause) {
      // The row stays where it is, so the reviewer can fix it and try again.
      error = failureOf(cause, "Could not add the word.").message;
    } finally {
      saving = false;
    }
  }
</script>

<tr class="border-b border-theme-border">
  <td colspan="8" class="flex flex-col gap-2 bg-theme-surface p-2">
    {#if !draft}
      <p role="alert">
        The vocabulary draft is not available. Reload this tab and try again.
      </p>
    {/if}
    <label class="flex items-center gap-1"
      >Kind of word
      <select
        bind:value={kind}
        class="rounded border border-theme-text bg-theme-surface px-1 py-1"
      >
        {#each FACET_IDS as id (id)}
          <option value={id}>{FACET_LABELS[id]}</option>
        {/each}
        <option value="synonym-of">Synonym of an existing word</option>
      </select>
    </label>
    {#if kind === "synonym-of"}
      <label class="flex items-center gap-1"
        >Existing word
        <select
          bind:value={base}
          class="rounded border border-theme-text bg-theme-surface px-1 py-1"
        >
          <option value="">Choose a word…</option>
          {#each draft?.entries ?? [] as entry (entry.word)}
            <option value={entry.word}>{entry.word}</option>
          {/each}
        </select>
      </label>
    {:else}
      <label class="flex items-center gap-1"
        >Synonyms (optional, separate with commas)
        <input
          bind:value={synonymText}
          class="rounded border border-theme-text bg-theme-surface px-1 py-1"
        />
      </label>
    {/if}
    {#each problems as message (message)}
      <p role="alert">{message}</p>
    {/each}
    {#if error}
      <p role="alert">{error}</p>
    {/if}
    {#if !reviewer}
      <p>Enter your name above to add words.</p>
    {/if}
    <div>
      <button
        type="button"
        disabled={saving || !request || !reviewer || problems.length > 0}
        class="flex items-center gap-1 rounded border border-theme-text px-2 py-1 disabled:opacity-50"
        onclick={add}>Add to vocabulary</button
      >
    </div>
  </td>
</tr>
