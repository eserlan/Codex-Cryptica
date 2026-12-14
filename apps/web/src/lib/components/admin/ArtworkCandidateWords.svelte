<script lang="ts">
  /**
   * Candidate words (#5885): unknown single words that models reported as
   * visual cues, shown only after the Worker's threshold. "Add to vocabulary"
   * puts the word into the vocabulary draft and marks it added in one step. It
   * is not live until a release is published.
   */
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import type {
    ArtworkCurationService,
    CandidateDecision,
    CandidateEnvironment,
    CandidateView,
    CandidateWord,
    CandidateWordsResponse,
  } from "#lib/services/admin/artwork-curation.js";
  import { candidateCanBeAdded } from "#lib/services/admin/artwork-candidates.js";
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import ArtworkCandidateAdd from "./ArtworkCandidateAdd.svelte";

  let {
    service,
    vocabularyService,
    token,
    assets,
    reviewer,
    onchanged,
  }: {
    service: ArtworkCurationService;
    vocabularyService: ArtworkVocabularyService;
    token: string;
    assets: readonly ArtworkAsset[];
    reviewer: string;
    onchanged?: () => void | Promise<void>;
  } = $props();

  let view = $state<CandidateView>("open");
  let environment = $state<CandidateEnvironment>("all");
  let sort = $state<"runs" | "art">("runs");
  let data = $state<CandidateWordsResponse | null>(null);
  let loading = $state(false);
  let saving = $state(false);
  let error = $state("");
  let adding = $state<string | null>(null);
  let draft = $state<VocabularyDraft | null>(null);

  const failure = (cause: unknown, fallback: string) =>
    cause instanceof AdminConsoleError ? cause.message : fallback;

  // Only the newest request may update the table, so a slow answer for an
  // earlier filter never shows under the current one.
  let latestRequest = 0;

  async function load() {
    const request = ++latestRequest;
    loading = true;
    error = "";
    try {
      const result = await service.candidates(token, { view, environment });
      if (request === latestRequest) data = result;
    } catch (cause) {
      if (request === latestRequest)
        error = failure(cause, "Could not load candidate words.");
    } finally {
      if (request === latestRequest) loading = false;
    }
  }

  async function loadDraft() {
    try {
      draft = await vocabularyService.draft(token);
    } catch {
      // The add form says the draft is missing; the list itself still works.
      draft = null;
    }
  }

  $effect(() => {
    void loadDraft();
  });

  $effect(() => {
    void view;
    void environment;
    adding = null;
    void load();
  });

  /** Public catalogue art for the word's busiest type and genre. */
  function artIn(item: CandidateWord) {
    const top = item.slices[0];
    if (!top) return 0;
    return assets.filter(
      (asset) =>
        asset.type === top.type && asset.genres.includes(top.genre as never),
    ).length;
  }

  const items = $derived.by(() => {
    const list = [...(data?.items ?? [])];
    return sort === "art"
      ? list.sort((a, b) => artIn(b) - artIn(a) || b.runs - a.runs)
      : list;
  });
  async function decide(word: string, decision: CandidateDecision) {
    saving = true;
    error = "";
    try {
      await service.decideCandidate(token, word, decision);
      adding = null;
      await load();
    } catch (cause) {
      error = failure(cause, "Could not save the decision.");
    } finally {
      saving = false;
    }
  }

  function startAdd(word: string) {
    adding = adding === word ? null : word;
  }

  async function added() {
    adding = null;
    await Promise.all([load(), loadDraft()]);
    await onchanged?.();
  }

  const environmentsOf = (item: CandidateWord) =>
    [...new Set(item.slices.map((slice) => slice.environment))].join(", ");
</script>

{#snippet toolbar()}
  <div class="flex flex-wrap items-center gap-2">
    <div role="group" aria-label="Candidate view" class="flex gap-2">
      {#each [["open", "Open"], ["ignored", "Ignored"], ["added", "Added"]] as [value, label] (value)}
        <button
          type="button"
          aria-pressed={view === value}
          class="rounded border border-theme-text px-2 py-1 {view === value
            ? 'bg-theme-primary text-theme-on-primary'
            : 'hover:underline'}"
          onclick={() => (view = value as CandidateView)}>{label}</button
        >
      {/each}
    </div>
    <label class="flex items-center gap-1"
      >Environment
      <select
        bind:value={environment}
        class="rounded border border-theme-text bg-theme-surface px-1 py-1"
      >
        <option value="all">All</option>
        <option value="production">Production</option>
        <option value="staging">Staging</option>
      </select>
    </label>
    <label class="flex items-center gap-1"
      >Sort by
      <select
        bind:value={sort}
        class="rounded border border-theme-text bg-theme-surface px-1 py-1"
      >
        <option value="runs">Runs</option>
        <option value="art">Art in genre</option>
      </select>
    </label>
  </div>
{/snippet}

{#snippet row(item: CandidateWord)}
  <tr
    class="border-b border-theme-border align-top"
    data-testid="candidate-row"
  >
    <td class="py-1 font-semibold">{item.word}</td>
    <td>{item.runs}</td>
    <td>{item.days}</td>
    <td>{item.lastSeenDay}</td>
    <td>{environmentsOf(item)}</td>
    <td
      >{item.slices
        .slice(0, 3)
        .map((slice) => `${slice.type} · ${slice.genre} · ${slice.environment}`)
        .join("; ")}</td
    >
    <td>{artIn(item)}</td>
    <td class="flex flex-wrap gap-1 py-1">
      {#if item.decision === null}
        {#if candidateCanBeAdded(item.word)}
          <button
            type="button"
            disabled={saving}
            class="flex items-center gap-1 rounded border border-theme-text px-2 py-1"
            onclick={() => startAdd(item.word)}
            ><span class="icon-[lucide--plus] h-3 w-3"></span>{adding ===
            item.word
              ? "Cancel adding"
              : "Add to vocabulary"}</button
          >
        {:else}
          <span data-testid="candidate-shape-note"
            >Cannot be added: use letters and hyphens only.</span
          >
        {/if}
        <button
          type="button"
          disabled={saving}
          class="flex items-center gap-1 rounded border border-theme-text px-2 py-1"
          onclick={() => decide(item.word, "ignored")}
          ><span class="icon-[lucide--eye-off] h-3 w-3"></span>Ignore</button
        >
      {:else}
        {#if item.decision === "added"}
          <span data-testid="candidate-added-note"
            >In the vocabulary draft; live once published.</span
          >
        {/if}
        <button
          type="button"
          disabled={saving}
          class="flex items-center gap-1 rounded border border-theme-text px-2 py-1"
          onclick={() => decide(item.word, null)}
          ><span class="icon-[lucide--rotate-ccw] h-3 w-3"
          ></span>Restore</button
        >
      {/if}
    </td>
  </tr>
  {#if adding === item.word}
    <ArtworkCandidateAdd
      word={item.word}
      service={vocabularyService}
      {token}
      {draft}
      {reviewer}
      onadded={added}
    />
  {/if}
{/snippet}

<div
  data-testid="artwork-candidates"
  class="flex flex-col gap-3 text-xs text-theme-text"
>
  {@render toolbar()}

  {#if error}
    <p role="alert">{error}</p>
  {/if}
  {#if loading && !data}
    <p>Loading…</p>
  {:else if data && items.length === 0}
    <p>
      {#if view === "open"}
        No word has reached {data.threshold.minRuns} runs on {data.threshold
          .minDays}
        days yet.
      {:else}
        Nothing here yet.
      {/if}
    </p>
  {:else if data}
    <table class="w-full border-collapse text-left">
      <thead>
        <tr class="border-b border-theme-border">
          <th class="py-1">Word</th>
          <th>Runs</th>
          <th>Days</th>
          <th>Last seen</th>
          <th>Environment</th>
          <th>Top slices</th>
          <th>Art in genre</th>
          <th><span class="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody>
        {#each items as item (item.word)}
          {@render row(item)}
        {/each}
      </tbody>
    </table>
    {#if data.truncated}
      <p>Only the top 200 words are shown.</p>
    {/if}
    <p>
      Shown after {data.threshold.minRuns} runs on {data.threshold.minDays} days.
      Rows are deleted after {data.retentionDays} days.
    </p>
  {/if}
</div>
