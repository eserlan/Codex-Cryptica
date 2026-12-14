<script lang="ts">
  /**
   * Candidate words (#5885, #5949): unknown structured generator concepts
   * (roles, ancestries) and AI visual cues, shown after the Worker's threshold.
   * Structured origins are prioritised ahead of visual-cue noise, with
   * one-click promotion and pre-filled facet/synonym suggestions. Nothing is
   * live until a release is published.
   */
  import {
    MIN_STRUCTURED_CANDIDATE_DAYS,
    MIN_STRUCTURED_CANDIDATE_RUNS,
  } from "@codex/adventure-artwork-engine/candidate-words";
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import type {
    ArtworkCurationService,
    CandidateDecision,
    CandidateEnvironment,
    CandidateSourceFilter,
    CandidateView,
    CandidateWord,
    CandidateWordsResponse,
  } from "#lib/services/admin/artwork-curation.js";
  import {
    CANDIDATE_SOURCE_LABELS,
    candidateCanBeAdded,
    candidateSourceOf,
    defaultCandidateFacet,
    isStructuredCandidateSource,
    quickPromoteCandidateRequest,
    sortCandidateWords,
  } from "#lib/services/admin/artwork-candidates.js";
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import {
    FACET_LABELS,
    failureOf,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";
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
  let source = $state<CandidateSourceFilter>("all");
  let sort = $state<"runs" | "art">("runs");
  let data = $state<CandidateWordsResponse | null>(null);
  let loading = $state(false);
  let saving = $state(false);
  let quickAddingWord = $state<string | null>(null);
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
      const options =
        source === "all"
          ? { view, environment }
          : { view, environment, source };
      const result = await service.candidates(token, options);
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
    void source;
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

  const items = $derived(sortCandidateWords(data?.items ?? [], sort, artIn));
  const countLabel = (count: number, singular: string, plural: string) =>
    `${count} ${count === 1 ? singular : plural}`;
  const structuredThresholdText = $derived.by(() => {
    const t = data?.structuredThreshold ?? {
      minRuns: MIN_STRUCTURED_CANDIDATE_RUNS,
      minDays: MIN_STRUCTURED_CANDIDATE_DAYS,
    };
    return `${countLabel(t.minRuns, "run", "runs")} on ${countLabel(t.minDays, "day", "days")}`;
  });
  const defaultThresholdText = $derived.by(() => {
    if (!data) return "";
    return `${countLabel(data.threshold.minRuns, "run", "runs")} on ${countLabel(data.threshold.minDays, "distinct UTC day", "distinct UTC days")}`;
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

  async function quickAdd(item: CandidateWord) {
    if (saving || quickAddingWord || !draft || !reviewer) return;
    const plan = quickPromoteCandidateRequest(item, draft);
    if (!plan.ok) {
      error = plan.issues.join("; ");
      return;
    }
    saving = true;
    quickAddingWord = item.word;
    error = "";
    try {
      await vocabularyService.saveWord(token, plan.request.word, {
        ...plan.request.input,
        reviewer,
      });
      adding = null;
      await Promise.all([load(), loadDraft()]);
      await onchanged?.();
    } catch (cause) {
      error = failureOf(cause, "Could not add the word.").message;
    } finally {
      saving = false;
      quickAddingWord = null;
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

  const sliceSummary = (item: CandidateWord) =>
    item.slices
      .slice(0, 3)
      .map((slice) => `${slice.type} · ${slice.genre} · ${slice.environment}`)
      .join("; ");

  const quickAddTitle = (defaultFacet: keyof typeof FACET_LABELS) => {
    if (!reviewer) return "Enter your name above to promote words.";
    if (!draft) return "Vocabulary draft is loading or unavailable.";
    return `Promote immediately as ${FACET_LABELS[defaultFacet]}`;
  };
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
      >Origin
      <select
        bind:value={source}
        class="rounded border border-theme-text bg-theme-surface px-1 py-1"
      >
        <option value="all">All</option>
        <option value="structured">Roles & ancestries</option>
        <option value="role">Roles</option>
        <option value="ancestry">Ancestries</option>
        <option value="visual-cue">Visual cues</option>
        <option value="unknown">Legacy</option>
      </select>
    </label>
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

{#snippet originBadge(origin: ReturnType<typeof candidateSourceOf>)}
  <span
    data-testid="candidate-source-badge"
    class="inline-block rounded border px-1.5 py-0.5 text-xs {isStructuredCandidateSource(
      origin,
    )
      ? 'border-theme-text bg-theme-primary font-medium text-theme-on-primary'
      : 'border-theme-border bg-theme-surface text-theme-text'}"
  >
    {CANDIDATE_SOURCE_LABELS[origin]}
  </span>
{/snippet}

{#snippet openRowActions(
  item: CandidateWord,
  defaultFacet: ReturnType<typeof defaultCandidateFacet>,
  quickDisabled: boolean,
)}
  {#if candidateCanBeAdded(item.word)}
    <button
      type="button"
      disabled={quickDisabled}
      title={quickAddTitle(defaultFacet)}
      class="flex items-center gap-1 rounded border border-theme-text px-2 py-1 {quickDisabled
        ? 'cursor-not-allowed bg-theme-surface text-theme-text'
        : 'bg-theme-primary text-theme-on-primary'}"
      onclick={() => quickAdd(item)}
      ><span class="icon-[lucide--zap] h-3 w-3" aria-hidden="true"
      ></span>{quickAddingWord === item.word
        ? "Adding…"
        : `Quick add: ${FACET_LABELS[defaultFacet]}`}</button
    >
    <button
      type="button"
      disabled={saving}
      class="flex items-center gap-1 rounded border border-theme-text px-2 py-1"
      onclick={() => startAdd(item.word)}
      ><span class="icon-[lucide--plus] h-3 w-3" aria-hidden="true"
      ></span>{adding === item.word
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
    ><span class="icon-[lucide--eye-off] h-3 w-3" aria-hidden="true"
    ></span>Ignore</button
  >
{/snippet}

{#snippet decidedRowActions(item: CandidateWord)}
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
    ><span class="icon-[lucide--rotate-ccw] h-3 w-3" aria-hidden="true"
    ></span>Restore</button
  >
{/snippet}

{#snippet row(item: CandidateWord)}
  {@const origin = candidateSourceOf(item)}
  {@const defaultFacet = defaultCandidateFacet(item)}
  {@const quickDisabled =
    saving || !draft || !reviewer || quickAddingWord !== null}
  <tr
    class="border-b border-theme-border align-top"
    data-testid="candidate-row"
  >
    <td class="py-1 font-semibold">{item.word}</td>
    <td class="py-1">{@render originBadge(origin)}</td>
    <td>{item.runs}</td>
    <td>{item.days}</td>
    <td>{item.lastSeenDay}</td>
    <td>{environmentsOf(item)}</td>
    <td>{sliceSummary(item)}</td>
    <td>{artIn(item)}</td>
    <td class="flex flex-wrap gap-1 py-1">
      {#if item.decision === null}
        {@render openRowActions(item, defaultFacet, quickDisabled)}
      {:else}
        {@render decidedRowActions(item)}
      {/if}
    </td>
  </tr>
  {#if adding === item.word}
    <ArtworkCandidateAdd
      word={item.word}
      {defaultFacet}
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
        No word has reached {structuredThresholdText} (roles and ancestries) or {defaultThresholdText}
        (visual cues and legacy) yet.
      {:else}
        Nothing here yet.
      {/if}
    </p>
  {:else if data}
    <table class="w-full border-collapse text-left">
      <thead>
        <tr class="border-b border-theme-border">
          <th class="py-1">Word</th>
          <th>Origin</th>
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
      Roles and ancestries surface after {structuredThresholdText}; visual cues
      and legacy words after {defaultThresholdText}. Rows are deleted after {data.retentionDays}
      days.
    </p>
  {/if}
</div>
