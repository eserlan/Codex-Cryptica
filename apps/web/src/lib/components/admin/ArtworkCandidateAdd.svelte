<script lang="ts">
  /**
   * One-step "Add to vocabulary" for a candidate word (#5884, #5949): a new
   * word with a pre-filled suggested facet, or a synonym of an existing word
   * with facet-prioritised and searchable targets. One request adds it to the
   * draft and marks the candidate as added. It is not live until published.
   */
  import type { ArtworkVocabularyFacet } from "@codex/adventure-artwork-engine/vocabulary";
  import {
    candidateAddRequest,
    rankSynonymTargets,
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
    defaultFacet = "feature",
    service,
    token,
    draft,
    reviewer,
    onadded,
  }: {
    word: string;
    defaultFacet?: ArtworkVocabularyFacet;
    service: ArtworkVocabularyService;
    token: string;
    draft: VocabularyDraft | null;
    reviewer: string;
    onadded: () => void | Promise<void>;
  } = $props();

  let selectedKind = $state<ArtworkVocabularyFacet | "synonym-of" | null>(null);
  let base = $state("");
  let synonymQuery = $state("");
  let synonymText = $state("");
  let saving = $state(false);
  let error = $state("");

  const kind = $derived(selectedKind ?? defaultFacet);
  const synonyms = $derived(parseSynonyms(synonymText));
  const synonymGroups = $derived(
    rankSynonymTargets(draft?.entries ?? [], defaultFacet, synonymQuery),
  );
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

  const suggestedGroupLabel = $derived(
    `Suggested (${FACET_LABELS[defaultFacet]})`,
  );
  const otherGroupLabel = $derived(
    synonymGroups.suggested.length > 0 ? "All other words" : "Existing words",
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

{#snippet synonymPicker()}
  <label class="flex items-center gap-1"
    >Filter existing words
    <input
      type="search"
      bind:value={synonymQuery}
      placeholder="Search words or synonyms…"
      class="rounded border border-theme-text bg-theme-surface px-1 py-1"
    />
  </label>
  <label class="flex items-center gap-1"
    >Existing word
    <select
      bind:value={base}
      class="rounded border border-theme-text bg-theme-surface px-1 py-1"
    >
      <option value="">Choose a word…</option>
      {#if synonymGroups.suggested.length > 0}
        <optgroup label={suggestedGroupLabel}>
          {#each synonymGroups.suggested as entry (entry.word)}
            <option value={entry.word}>{entry.word}</option>
          {/each}
        </optgroup>
      {/if}
      {#if synonymGroups.others.length > 0}
        <optgroup label={otherGroupLabel}>
          {#each synonymGroups.others as entry (entry.word)}
            <option value={entry.word}>{entry.word}</option>
          {/each}
        </optgroup>
      {/if}
    </select>
  </label>
{/snippet}

<tr class="border-b border-theme-border">
  <td colspan="9" class="flex flex-col gap-2 bg-theme-surface p-2">
    {#if !draft}
      <p role="alert">
        The vocabulary draft is not available. Reload this tab and try again.
      </p>
    {/if}
    <label class="flex items-center gap-1"
      >Kind of word
      <select
        value={kind}
        onchange={(event) =>
          (selectedKind = event.currentTarget.value as
            ArtworkVocabularyFacet | "synonym-of")}
        class="rounded border border-theme-text bg-theme-surface px-1 py-1"
      >
        {#each FACET_IDS as id (id)}
          <option value={id}>{FACET_LABELS[id]}</option>
        {/each}
        <option value="synonym-of">Synonym of an existing word</option>
      </select>
    </label>
    {#if kind === "synonym-of"}
      {@render synonymPicker()}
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
