<script lang="ts">
  /**
   * Artwork tab (docs/plans/admin-artwork-curation.mini-spec.md): proposals
   * built in the browser from live demand rows and the bundled catalogue,
   * review decisions kept in R2, and a studio for approved briefs.
   */
  import ArtworkCandidateWords from "./ArtworkCandidateWords.svelte";
  import ArtworkCurationHeader, {
    type ArtworkCurationView,
  } from "./ArtworkCurationHeader.svelte";
  import ArtworkDemandPriority from "./ArtworkDemandPriority.svelte";
  import ArtworkDemandStatusNotice from "./ArtworkDemandStatusNotice.svelte";
  import ArtworkProposalResults from "./ArtworkProposalResults.svelte";
  import ArtworkPublishBanner from "./ArtworkPublishBanner.svelte";
  import ArtworkReviewerName from "./ArtworkReviewerName.svelte";
  import ArtworkStudio from "./ArtworkStudio.svelte";
  import ArtworkVocabularyView from "./ArtworkVocabularyView.svelte";
  import { parseCatalogue } from "@codex/adventure-artwork-engine";
  import {
    buildArtworkBacklog,
    readyArtworkCatalogue,
    type ArtProposal,
    type ArtworkBacklogReport,
    type CurationReviewState,
  } from "@codex/adventure-artwork-engine/curation";
  import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
  import {
    effectiveArtworkAssets,
    getBundledArtworkVocabulary,
    withArtworkVocabulary,
    type ArtworkVocabulary,
  } from "@codex/adventure-artwork-engine/vocabulary";
  import type {
    ArtworkDemandType,
    ArtworkDemandGenre,
  } from "@codex/adventure-artwork-engine/demand";
  import type { IdentityDemandExport } from "@codex/adventure-artwork-engine/demand-identity";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import {
    loadVocabularyTarget,
    resolveVocabularyTarget,
    type ArtworkCurationService,
    type ArtworkDemandTotals,
  } from "#lib/services/admin/artwork-curation.js";
  import {
    ArtworkVocabularyService,
    rowVocabularyVersions,
    type EnvironmentState,
    type VocabularyDraft,
    type VocabularyEnvironment,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import {
    hasUnpublishedDraftChanges,
    isReviewerName,
    readReviewerName,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";
  import { browserStorage, type StorageLike } from "#lib/utils/runtime-deps.js";

  let {
    service,
    token,
    vocabularyService = new ArtworkVocabularyService(),
    storage = browserStorage,
  }: {
    service: ArtworkCurationService;
    token: string;
    vocabularyService?: ArtworkVocabularyService;
    /** Where the reviewer's typed name is remembered on this device. */
    storage?: StorageLike | null;
  } = $props();

  // svelte-ignore state_referenced_locally
  let reviewer = $state(readReviewerName(storage));

  const assets = parseCatalogue(seedArtwork);

  let rows = $state<unknown[]>([]);
  let identityDemand = $state<IdentityDemandExport | undefined>(undefined);
  let truncated = $state(false);
  let unmetTruncated = $state<boolean | undefined>(undefined);
  let totals = $state<ArtworkDemandTotals | undefined>();
  let view = $state<ArtworkCurationView>("proposals");
  // The selected release's tags, or the built-in ones when there is none.
  let draft = $state<VocabularyDraft | null>(null);
  let environments = $state<EnvironmentState[]>([]);
  let vocabularySyncVersion = $state(0);
  let preferredEnvironment = $state<VocabularyEnvironment | null>(null);
  let activeEnvironment = $state<VocabularyEnvironment>("prod");
  let switchingVocabulary = $state(false);
  let latestVocabularyRequest = 0;
  let latestSwitchToken = 0;
  let latestRebuildRequest = 0;
  let latestLoadRequest = 0;
  let live = $state<ArtworkVocabulary>(getBundledArtworkVocabulary());
  let named = $state<ReadonlyMap<string, ArtworkVocabulary>>(new Map());
  let liveNote = $state("");
  const liveAssets = $derived(effectiveArtworkAssets(assets, live));
  // Studio artwork waiting in the draft for the next release.
  let draftAssets = $state<readonly ArtworkAsset[]>([]);
  // What a new id must not clash with: the live catalogue and the draft.
  const takenAssets = $derived([
    ...liveAssets,
    ...draftAssets.filter((a) => !liveAssets.some((l) => l.id === a.id)),
  ]);
  const hasStagingRelease = $derived(
    environments.some(
      (env) => env.environment === "staging" && Boolean(env.fingerprint),
    ),
  );
  const hasUnpublishedChanges = $derived(hasUnpublishedDraftChanges(draft));
  const reviewerValid = $derived(isReviewerName(reviewer));
  let readyCatalogue = $state<Extract<
    Awaited<ReturnType<typeof readyArtworkCatalogue>>,
    { status: "ready" }
  > | null>(null);
  let reviews = $state<Record<string, CurationReviewState>>({});
  let reviewsDamaged = $state(false);
  let report = $state<ArtworkBacklogReport | null>(null);
  let loading = $state(false);
  let error = $state("");
  let savingKey = $state<string | null>(null);
  let minObservations = $state(5);
  let typeFilter = $state("");
  let genreFilter = $state("");
  let page = $state(0);
  let studio = $state<ArtProposal | null>(null);
  const isDemandView = $derived(view === "proposals" || view === "priority");
  const showReviewerName = $derived(
    view === "candidates" ||
      view === "vocabulary" ||
      (isDemandView && Boolean(studio)) ||
      (hasUnpublishedChanges && !reviewerValid),
  );

  const failure = (cause: unknown, fallback: string) =>
    cause instanceof AdminConsoleError ? cause.message : fallback;

  /** Prod when healthy; staging automatically if prod is absent; else bundled. */
  async function loadLive(): Promise<boolean> {
    const request = ++latestVocabularyRequest;
    liveNote = "";
    try {
      const loadedDraft = await vocabularyService.draft(token);
      if (request !== latestVocabularyRequest) return false;
      draft = loadedDraft;
      draftAssets = (loadedDraft.assets ?? []).map((row) => row.asset);
      environments = loadedDraft.environments;
      const target = resolveVocabularyTarget(
        environments,
        preferredEnvironment,
      );
      const loaded = await loadVocabularyTarget(
        vocabularyService,
        token,
        target,
      );
      if (request !== latestVocabularyRequest) return false;
      activeEnvironment = target.environment;
      live = loaded.vocabulary;
      liveNote = loaded.note;
    } catch {
      if (request !== latestVocabularyRequest) return false;
      draft = null;
      environments = [];
      activeEnvironment = "prod";
      live = getBundledArtworkVocabulary();
      liveNote =
        "Could not read the production release, so the built-in tags are used here.";
    }
    if (request !== latestVocabularyRequest) return false;
    const loadedNamed = await vocabularyService.vocabulariesFor(
      token,
      rowVocabularyVersions(rows),
    );
    if (request !== latestVocabularyRequest) return false;
    named = loadedNamed;
    return true;
  }

  async function switchVocabulary(next: VocabularyEnvironment) {
    if (next === activeEnvironment) return;
    preferredEnvironment = next;
    const request = ++latestVocabularyRequest;
    const switchToken = ++latestSwitchToken;
    switchingVocabulary = true;
    error = "";
    try {
      const target = resolveVocabularyTarget(environments, next);
      const loaded = await loadVocabularyTarget(
        vocabularyService,
        token,
        target,
      );
      if (request !== latestVocabularyRequest) return;
      activeEnvironment = target.environment;
      live = loaded.vocabulary;
      liveNote = loaded.note;
      page = 0;
      await rebuild();
    } catch (cause) {
      if (request === latestVocabularyRequest) {
        error = failure(cause, "Could not switch the vocabulary release.");
      }
    } finally {
      if (switchToken === latestSwitchToken) switchingVocabulary = false;
    }
  }

  async function rebuild() {
    const request = ++latestRebuildRequest;
    // The engine rejects anything but a positive whole number.
    if (!Number.isSafeInteger(minObservations) || minObservations < 1) {
      minObservations = 5;
    }
    const snapshotVocabulary = live;
    const snapshotLiveAssets = liveAssets;
    const snapshotRows = rows;
    const snapshotIdentityDemand = identityDemand;
    const snapshotReviews = reviews;
    const snapshotNamed = named;
    const snapshotMinObservations = minObservations;
    const snapshotPage = page;
    const snapshotTypeFilter = typeFilter;
    const snapshotGenreFilter = genreFilter;

    const catalogue = await readyArtworkCatalogue(
      snapshotLiveAssets,
      snapshotVocabulary.bundled ? null : snapshotVocabulary.fingerprint,
      assets,
      snapshotVocabulary.catalogue !== null
        ? snapshotVocabulary.fingerprint
        : undefined,
    );
    if (request !== latestRebuildRequest) return;
    if (catalogue.status !== "ready") {
      error = "The bundled catalogue is not usable.";
      return;
    }
    readyCatalogue = catalogue;
    report = withArtworkVocabulary(snapshotVocabulary, () =>
      buildArtworkBacklog(snapshotRows, snapshotLiveAssets, catalogue, {
        minObservations: snapshotMinObservations,
        limit: 100,
        offset: snapshotPage * 100,
        ...(snapshotTypeFilter
          ? { type: snapshotTypeFilter as ArtworkDemandType }
          : {}),
        ...(snapshotGenreFilter
          ? { genre: snapshotGenreFilter as ArtworkDemandGenre }
          : {}),
        reviews: snapshotReviews,
        vocabularies: snapshotNamed,
        identityDemand: snapshotIdentityDemand,
      }),
    );
  }

  async function load() {
    const loadRequest = ++latestLoadRequest;
    loading = true;
    page = 0;
    error = "";
    try {
      const [demand, saved] = await Promise.all([
        service.demand(token),
        service.reviews(token),
      ]);
      if (loadRequest !== latestLoadRequest) return;
      rows = demand.items;
      identityDemand = demand.identityDemand;
      truncated = demand.truncated;
      unmetTruncated =
        typeof demand.unmetTruncated === "boolean"
          ? demand.unmetTruncated
          : undefined;
      totals = demand.totals;
      reviews = saved.reviews;
      reviewsDamaged = saved.damaged === true;
      if (!(await loadLive()) || loadRequest !== latestLoadRequest) return;
      await rebuild();
    } catch (cause) {
      if (loadRequest === latestLoadRequest) {
        error = failure(cause, "Could not load artwork demand.");
      }
    } finally {
      if (loadRequest === latestLoadRequest) loading = false;
    }
  }

  async function refreshAfterStudioAdd(asset: ArtworkAsset) {
    if (!draftAssets.some((a) => a.id === asset.id)) {
      draftAssets = [...draftAssets, asset];
    }
    const loadRequest = ++latestLoadRequest;
    try {
      const saved = await service.reviews(token);
      if (loadRequest !== latestLoadRequest) return;
      reviews = saved.reviews;
      reviewsDamaged = saved.damaged === true;
      if (!(await loadLive()) || loadRequest !== latestLoadRequest) return;
      if (!draftAssets.some((a) => a.id === asset.id)) {
        draftAssets = [...draftAssets, asset];
      }
      await rebuild();
    } catch {
      // Keep the locally added draft asset even if background refresh fails.
    }
  }

  function syncDraftFromVocabulary(nextDraft: VocabularyDraft) {
    draft = nextDraft;
    draftAssets = (nextDraft.assets ?? []).map((row) => row.asset);
    environments = nextDraft.environments;
  }

  async function handleBannerPublished() {
    vocabularySyncVersion += 1;
    await load();
  }

  $effect(() => {
    void load();
  });

  async function setReview(
    key: string,
    state: CurationReviewState,
  ): Promise<boolean> {
    // One whole-map save at a time, so a failed save cannot roll back another.
    if (savingKey) return false;
    const previous = reviews;
    const next = { ...reviews };
    if (state === "pending") delete next[key];
    else next[key] = state;
    savingKey = key;
    page = 0;
    error = "";
    reviews = next;
    try {
      reviews = (await service.saveReviews(token, next, previous)).reviews;
      reviewsDamaged = false;
      await rebuild();
      return true;
    } catch (cause) {
      reviews = previous;
      error = failure(cause, "Could not save the review.");
      return false;
    } finally {
      savingKey = null;
    }
  }

  const proposals = $derived(report?.proposals ?? []);
  const types = $derived([
    ...new Set((report?.byTypeGenre ?? []).map((item) => item.type)),
  ]);
  const genres = $derived([
    ...new Set([
      ...(report?.byTypeGenre ?? []).map((item) => item.genre),
      ...(report?.identitySummary?.genres ?? []),
    ]),
  ]);
</script>

{#snippet filters()}
  <div class="flex flex-wrap items-end gap-3 text-xs">
    <label class="flex flex-col gap-1">
      Type
      <select
        bind:value={typeFilter}
        onchange={() => {
          page = 0;
          void rebuild();
        }}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        <option value="">All</option>
        {#each types as type (type)}
          <option value={type}>{type}</option>
        {/each}
      </select>
    </label>
    <label class="flex flex-col gap-1">
      Genre
      <select
        bind:value={genreFilter}
        onchange={() => {
          page = 0;
          void rebuild();
        }}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        <option value="">All</option>
        {#each genres as genre (genre)}
          <option value={genre}>{genre}</option>
        {/each}
      </select>
    </label>
    <label class="flex flex-col gap-1">
      Min. observations
      <input
        type="number"
        min="1"
        max="1000"
        bind:value={minObservations}
        onchange={() => {
          page = 0;
          void rebuild();
        }}
        class="w-20 rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>
    <button
      type="button"
      disabled={loading}
      class="inline-flex items-center gap-1 rounded border border-theme-text px-2 py-1 hover:underline disabled:cursor-not-allowed disabled:border-dashed"
      onclick={() => void load()}
    >
      <span class="icon-[lucide--refresh-cw] h-3 w-3" aria-hidden="true"></span>
      Reload
    </button>
  </div>
{/snippet}

{#snippet summary(current: ArtworkBacklogReport)}
  <p class="mt-3 text-xs text-theme-text" data-testid="artwork-summary">
    {rows.length} demand rows · {current.summary.unmetObservations} unmet of
    {current.summary.eligibleObservations} observations ·
    {current.totalProposals} proposals · catalogue
    {current.catalogueVersion.slice(0, 12)} · matcher {current.matcherVersion}
  </p>
  <ArtworkDemandStatusNotice
    mode="proposals"
    {truncated}
    {unmetTruncated}
    matcherVersion={current.matcherVersion}
    matcherExclusion={current.summary.matcherExclusion}
  />
  {#if reviewsDamaged}
    <p class="text-xs text-theme-text" role="status">
      The saved review file could not be read; reviews start empty and the next
      change replaces it.
    </p>
  {/if}
{/snippet}

{#snippet proposalsView()}
  {@render filters()}
  {#if report}
    {@render summary(report)}
  {/if}
  {@render proposalResults()}
{/snippet}

{#snippet proposalResults()}
  <ArtworkProposalResults
    {loading}
    {report}
    {proposals}
    {minObservations}
    {page}
    saving={savingKey !== null}
    activeKey={studio?.key ?? null}
    onreview={(key, state) => setReview(key, state)}
    onstudio={(proposal) => (studio = proposal)}
    onpage={(nextPage) => {
      page = nextPage;
      void rebuild();
    }}
  />
{/snippet}

{#snippet curationView()}
  {#if view === "candidates"}
    <ArtworkCandidateWords
      {service}
      {vocabularyService}
      {token}
      {assets}
      {reviewer}
      onchanged={() => void load()}
    />
  {:else if view === "vocabulary"}
    <ArtworkVocabularyView
      service={vocabularyService}
      {token}
      {assets}
      {rows}
      {reviewer}
      syncVersion={vocabularySyncVersion}
      ondraftloaded={syncDraftFromVocabulary}
      onreleased={() => void load()}
    />
  {:else if view === "priority"}
    <ArtworkDemandPriority
      {rows}
      assets={liveAssets}
      catalogue={readyCatalogue}
      {totals}
      {truncated}
      {unmetTruncated}
      vocabulary={live}
      vocabularies={named}
      {identityDemand}
      onopenstudio={(proposal) => (studio = proposal)}
    />
  {:else}
    {@render proposalsView()}
  {/if}
{/snippet}

<div class="mt-3" data-testid="artwork-curation">
  <ArtworkCurationHeader
    bind:view
    {hasStagingRelease}
    {activeEnvironment}
    switchingDisabled={loading || switchingVocabulary}
    onswitchvocabulary={(env) => void switchVocabulary(env)}
  />
  <ArtworkPublishBanner
    service={vocabularyService}
    {token}
    {draft}
    {reviewer}
    onpublished={handleBannerPublished}
  />
  {#if error}
    <p class="mt-3 text-theme-text" role="alert">{error}</p>
  {/if}
  {#if liveNote && isDemandView}
    <p class="mb-2 text-xs text-theme-text" role="status">{liveNote}</p>
  {/if}
  {#if studio && isDemandView}
    {#key studio.key}
      <ArtworkStudio
        {service}
        {vocabularyService}
        {token}
        proposal={studio}
        catalogue={takenAssets}
        vocabulary={live}
        {reviewer}
        onadded={(asset) => void refreshAfterStudioAdd(asset)}
        onclose={() => (studio = null)}
      />
    {/key}
  {/if}
  {#if showReviewerName}
    <ArtworkReviewerName bind:name={reviewer} {storage} />
  {/if}
  {@render curationView()}
</div>
