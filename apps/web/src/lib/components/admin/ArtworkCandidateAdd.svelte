<script lang="ts">
  /** Facet picker and copyable snippet for one candidate word (#5885). */
  import {
    CANDIDATE_FACETS,
    CANDIDATE_FACET_IDS,
    vocabularySnippet,
    type CandidateFacet,
  } from "#lib/services/admin/artwork-candidates.js";

  let {
    word,
    saving,
    onmark,
    onerror,
  }: {
    word: string;
    saving: boolean;
    onmark: () => void;
    onerror: (message: string) => void;
  } = $props();

  let facet = $state<CandidateFacet>("no-facet-yet");
  let synonymOf = $state("");
  let copied = $state(false);

  const snippet = $derived(vocabularySnippet(word, facet, synonymOf));

  async function copy() {
    if (!snippet) return;
    try {
      await navigator.clipboard.writeText(snippet.text);
      copied = true;
    } catch {
      onerror("Could not copy the snippet.");
    }
  }
</script>

<tr class="border-b border-theme-border">
  <td colspan="8" class="flex flex-col gap-2 bg-theme-surface p-2">
    <label class="flex items-center gap-1"
      >Facet
      <select
        bind:value={facet}
        class="rounded border border-theme-text bg-theme-surface px-1 py-1"
      >
        {#each CANDIDATE_FACET_IDS as id (id)}
          <option value={id}>{CANDIDATE_FACETS[id].label}</option>
        {/each}
      </select>
    </label>
    {#if facet === "synonym-of"}
      <label class="flex items-center gap-1"
        >Existing cue
        <input
          bind:value={synonymOf}
          class="rounded border border-theme-text bg-theme-surface px-1 py-1"
        />
      </label>
    {/if}
    {#if snippet}
      <pre
        class="overflow-x-auto rounded border border-theme-border p-2"
        data-testid="candidate-snippet">{snippet.text}</pre>
    {/if}
    <div class="flex gap-2">
      <button
        type="button"
        disabled={!snippet}
        class="flex items-center gap-1 rounded border border-theme-text px-2 py-1 disabled:opacity-50"
        onclick={copy}
        ><span class="icon-[lucide--copy] h-3 w-3"></span>{copied
          ? "Copied"
          : "Copy"}</button
      >
      <button
        type="button"
        disabled={saving}
        class="rounded border border-theme-text px-2 py-1"
        onclick={onmark}>Mark as added</button
      >
    </div>
  </td>
</tr>
