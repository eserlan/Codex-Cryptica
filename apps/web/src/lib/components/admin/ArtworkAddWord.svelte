<script lang="ts">
  /** Adds one word to the vocabulary draft: a kind and optional synonyms. */
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import {
    parseSynonyms,
    FACET_IDS,
    FACET_LABELS,
    failureOf,
    wordEditIssues,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";

  let {
    service,
    token,
    draft,
    reviewer,
    onchanged,
  }: {
    service: ArtworkVocabularyService;
    token: string;
    draft: VocabularyDraft;
    reviewer: string;
    onchanged: () => void | Promise<void>;
  } = $props();

  let word = $state("");
  let facet = $state<(typeof FACET_IDS)[number]>("feature");
  let synonymText = $state("");
  let saving = $state(false);
  let error = $state("");

  const synonyms = $derived(parseSynonyms(synonymText));
  const problems = $derived(
    word
      ? wordEditIssues(draft, { word, facets: [facet], synonyms }).map(
          (i) => i.message,
        )
      : [],
  );
  const blocked = $derived(saving || !word || problems.length > 0 || !reviewer);

  async function add() {
    if (blocked) return;
    saving = true;
    error = "";
    try {
      await service.saveWord(token, word, {
        facets: [facet],
        synonyms,
        reviewer,
      });
      word = "";
      synonymText = "";
      await onchanged();
    } catch (cause) {
      error = failureOf(cause, "Could not add the word.").message;
    } finally {
      saving = false;
    }
  }

  const inputClass =
    "rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text";
</script>

<form
  class="flex flex-wrap items-end gap-2"
  onsubmit={(event) => {
    event.preventDefault();
    void add();
  }}
>
  <label class="flex flex-col gap-1"
    >New word
    <input bind:value={word} class={inputClass} />
  </label>
  <label class="flex flex-col gap-1"
    >Kind of word
    <select bind:value={facet} class={inputClass}>
      {#each FACET_IDS as id (id)}
        <option value={id}>{FACET_LABELS[id]}</option>
      {/each}
    </select>
  </label>
  <label class="flex flex-col gap-1"
    >Synonyms (separate with commas)
    <input bind:value={synonymText} class={inputClass} />
  </label>
  <button
    type="submit"
    class="rounded border border-theme-text px-2 py-1 hover:underline disabled:opacity-50"
    disabled={blocked}>Add word</button
  >
</form>
{#each problems as message (message)}
  <p role="alert">{message}</p>
{/each}
{#if error}
  <p role="alert">{error}</p>
{/if}
