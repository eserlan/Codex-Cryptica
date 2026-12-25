<script lang="ts">
  /**
   * Tab 2: 2-Click Artwork Studio (#5977).
   */
  import type { ReviewedPortraitIdentity } from "@codex/adventure-artwork-engine";
  import type { NpcVisualIdentity } from "@codex/adventure-artwork-engine/curation";
  import {
    MAX_ASSET_CUES,
    MAX_CATEGORY_CUES,
    type ArtworkCatalogueGenre,
    type ArtworkGapType,
    type OpenCatalogueAsset,
  } from "@codex/adventure-artwork-engine/gaps-contract";
  import type {
    AdminArtworkPromptMeta,
    AdminNpcVisualIdentityMeta,
  } from "schema";
  import type { ArtworkCatalogueService } from "#lib/services/admin/artwork-catalogue.js";
  import type { ArtworkGapsService } from "#lib/services/admin/artwork-gaps.js";
  import {
    createObjectUrlTracker,
    housePrompt,
    nextFreeId,
    orientationFor,
    planNpcHousePrompt,
    suggestedAlt,
    type ArtworkQuality,
    type ArtworkStudioService,
    type StudioGeneratedMeta,
    type StudioGenerationOutcome,
    type StudioSeed,
  } from "#lib/services/admin/artwork-studio.js";
  import { createArtworkStudioActions } from "#lib/services/admin/artwork-studio-actions.js";
  import {
    EMPTY_CUE_INPUTS,
    cueInputsFromSeed,
    deriveSeedFromInputs,
    lockIdentityAxes,
    prepareBlankStudioSeed,
    resolveNpcVaryStep,
    resolveStudioSeedInitialState,
    runStudioIdentityEnrichment,
    studioIdProblem,
    type LockedIdentityAxes,
    type StudioCueInputs,
  } from "#lib/services/admin/artwork-studio-flow.js";
  import type { EncodedVariant } from "#lib/services/admin/webp-variants.js";
  import {
    browserSessionStorage,
    type StorageLike,
  } from "#lib/utils/runtime-deps.js";
  import ArtworkStudioFields from "./ArtworkStudioFields.svelte";
  import ArtworkStudioIdentityDrawer, {
    type StudioIdentityState,
  } from "./ArtworkStudioIdentityDrawer.svelte";
  import ArtworkStudioPromptCard from "./ArtworkStudioPromptCard.svelte";

  let {
    studioService,
    catalogueService,
    gapsService,
    token,
    seed,
    catalogue,
    reviewer,
    identityStorage = browserSessionStorage,
    onnewartwork,
    onpublished,
  }: {
    studioService: ArtworkStudioService;
    catalogueService: ArtworkCatalogueService;
    gapsService: ArtworkGapsService;
    token: string;
    seed: StudioSeed;
    catalogue: readonly OpenCatalogueAsset[];
    reviewer: string;
    identityStorage?: StorageLike | null;
    onnewartwork: (next: StudioSeed) => void;
    onpublished: (
      asset: OpenCatalogueAsset,
      gapResolved: boolean,
    ) => Promise<void>;
  } = $props();

  const existingIds = $derived(new Set(catalogue.map((a) => a.id)));
  let type = $state<ArtworkGapType>("npc");
  let genre = $state<ArtworkCatalogueGenre>("fantasy");
  let cueInputs = $state<StudioCueInputs>({ ...EMPTY_CUE_INPUTS });
  let id = $state("");
  let alt = $state("");
  let prompt = $state("");
  let quality = $state<ArtworkQuality>("medium");
  let cropX = $state("");
  let cropY = $state("");
  let variantIndex = $state(0);
  let promptDirty = $state(false);
  let identityState = $state<StudioIdentityState>("idle");
  let acceptedIdentity = $state<NpcVisualIdentity | null>(null);
  let identityMeta = $state<AdminNpcVisualIdentityMeta | null>(null);
  let lockedIdentityAxes = $state<LockedIdentityAxes | null>(null);
  let promptMeta = $state<AdminArtworkPromptMeta | null>(null);
  let promptEnhancing = $state(false);
  let generating = $state(false);
  let publishing = $state(false);
  let error = $state("");
  let notice = $state("");
  let sourceUrl = $state<string | null>(null);
  let variants = $state<Record<"preview" | "display", EncodedVariant> | null>(
    null,
  );
  let variantUrls = $state<Record<"preview" | "display", string> | null>(null);
  let generatedMeta = $state<StudioGeneratedMeta | null>(null);
  let identityReview = $state<ReviewedPortraitIdentity | null>(null);
  let publishedId = $state<string | null>(null);

  let identityController: AbortController | null = null;
  let disposed = false;
  const tracker = createObjectUrlTracker(() => disposed);

  const derivedSeed = $derived(
    deriveSeedFromInputs(seed, type, genre, cueInputs),
  );
  const cueErrors = $derived(derivedSeed.cueErrors);
  const culturalContextOverLimit = $derived(
    derivedSeed.culturalContextOverLimit,
  );
  const currentSeed = $derived(derivedSeed.seed);
  const npcPlan = $derived(
    type === "npc"
      ? planNpcHousePrompt(currentSeed, {
          catalogue,
          variantIndex,
          ...(lockedIdentityAxes ? { lockedAxes: lockedIdentityAxes } : {}),
        })
      : null,
  );
  const idProblem = $derived(studioIdProblem(id, existingIds));
  const primaryProblem = $derived(
    currentSeed.primaryCues.length === 0
      ? "Enter at least one primary cue before publishing."
      : "",
  );
  const totalCueCount = $derived(
    currentSeed.primaryCues.length +
      currentSeed.demographicCues.length +
      currentSeed.settingCues.length +
      currentSeed.moodCues.length +
      currentSeed.timeCues.length +
      currentSeed.featureCues.length +
      currentSeed.excludes.length,
  );
  const cueBudgetProblem = $derived(
    totalCueCount > MAX_ASSET_CUES
      ? `Too many cues (${totalCueCount}/${MAX_ASSET_CUES} max). Remove ${totalCueCount - MAX_ASSET_CUES} cue(s) before publishing.`
      : type === "npc" && currentSeed.featureCues.length > MAX_CATEGORY_CUES
        ? `Too many feature cues (${currentSeed.featureCues.length}/${MAX_CATEGORY_CUES} max). Remove ${currentSeed.featureCues.length - MAX_CATEGORY_CUES} feature cue(s) before publishing.`
        : "",
  );
  const studioBusy = $derived(generating || publishing || promptEnhancing);
  const canPublish = $derived(
    !studioBusy &&
      !idProblem &&
      !primaryProblem &&
      !cueBudgetProblem &&
      cueErrors.length === 0 &&
      !culturalContextOverLimit &&
      Boolean(alt.trim()) &&
      !publishedId,
  );

  function clearGenerated() {
    tracker.revokeAll();
    sourceUrl = null;
    variants = null;
    variantUrls = null;
    generatedMeta = null;
    identityReview = null;
    publishedId = null;
  }

  function abortAllControllers() {
    actions.abortAll();
    identityController?.abort();
  }

  function applySeed(next: StudioSeed) {
    abortAllControllers();
    clearGenerated();
    type = next.type;
    genre = next.genre;
    cueInputs = cueInputsFromSeed(next);
    id = nextFreeId(next, existingIds);
    alt = next.alt ?? suggestedAlt(next);
    variantIndex = 0;
    const init = resolveStudioSeedInitialState(
      identityStorage,
      next,
      catalogue,
    );
    acceptedIdentity = init.acceptedIdentity;
    identityMeta = init.identityMeta;
    lockedIdentityAxes = init.lockedIdentityAxes;
    identityState = init.identityState;
    promptMeta = null;
    promptDirty = init.promptDirty;
    prompt = init.prompt;
    error = "";
    notice = "";
  }

  let lastSeedKey = "";
  $effect(() => {
    if (seed.key !== lastSeedKey) {
      lastSeedKey = seed.key;
      applySeed(seed);
    }
  });
  $effect(() => () => {
    disposed = true;
    abortAllControllers();
    tracker.revokeAll();
  });

  function resetToBlank() {
    const next = prepareBlankStudioSeed(
      identityStorage,
      currentSeed,
      catalogue,
      npcPlan ? $state.snapshot(npcPlan.plan.composition) : null,
    );
    lockedIdentityAxes = null;
    onnewartwork(next);
    lastSeedKey = next.key;
    applySeed(next);
  }

  function resetIdentityState() {
    acceptedIdentity = null;
    identityMeta = null;
    lockedIdentityAxes = null;
    identityState = "idle";
  }

  function syncPromptFromFields() {
    actions.cancelPromptEnhance();
    promptMeta = null;
    resetIdentityState();
    if (!promptDirty) {
      prompt = housePrompt(currentSeed, { catalogue, variantIndex });
    }
    if (!seed.alt) alt = suggestedAlt(currentSeed);
    if (!publishedId) id = nextFreeId(currentSeed, existingIds);
  }

  type IdentityOutcome = {
    readonly identity: NpcVisualIdentity | null;
    readonly meta: AdminNpcVisualIdentityMeta | null;
    readonly status: StudioIdentityState;
    readonly prompt: string;
    readonly notice?: string;
    readonly lockedAxes?: LockedIdentityAxes | null;
  };

  async function runNpcIdentity(
    fn: (signal: AbortSignal) => Promise<IdentityOutcome | null>,
  ) {
    identityController?.abort();
    const req = new AbortController();
    identityController = req;
    identityState = "loading";
    notice = "";
    const res = await fn(req.signal);
    if (!res || disposed || req.signal.aborted) return;
    acceptedIdentity = res.identity;
    identityMeta = res.meta ?? identityMeta;
    identityState = res.status;
    if (res.lockedAxes !== undefined) lockedIdentityAxes = res.lockedAxes;
    promptDirty = false;
    prompt = res.prompt;
    if (res.notice !== undefined) notice = res.notice;
  }

  async function varyComposition() {
    if (generating || publishing || type !== "npc") return;
    variantIndex += 1;
    const lockedAxes = lockedIdentityAxes
      ? $state.snapshot(lockedIdentityAxes)
      : null;
    const preserved = acceptedIdentity
      ? $state.snapshot(acceptedIdentity)
      : null;
    if (!preserved) {
      promptDirty = false;
      prompt = planNpcHousePrompt(currentSeed, {
        catalogue,
        variantIndex,
        ...(lockedAxes ? { lockedAxes } : {}),
      }).prompt;
      return;
    }
    await runNpcIdentity((signal) =>
      resolveNpcVaryStep({
        service: studioService,
        storage: identityStorage,
        token,
        seed: currentSeed,
        catalogue,
        variantIndex,
        lockedAxes,
        preservedIdentity: preserved,
        reviewer,
        signal,
      }),
    );
  }

  async function enrichWithAi() {
    if (generating || publishing || type !== "npc") return;
    const previousIdentity = acceptedIdentity
      ? $state.snapshot(acceptedIdentity)
      : null;
    lockedIdentityAxes = null;
    await runNpcIdentity((signal) =>
      runStudioIdentityEnrichment({
        service: studioService,
        storage: identityStorage,
        token,
        seed: currentSeed,
        catalogue,
        variantIndex,
        previousIdentity,
        reviewer,
        signal,
      }),
    );
  }

  function applyGenerationOutcome(
    outcome: StudioGenerationOutcome,
    statusNotice: string,
  ) {
    if (outcome.resolvedIdentity) {
      acceptedIdentity = outcome.resolvedIdentity.identity;
      identityMeta = outcome.resolvedIdentity.meta;
      identityState = outcome.resolvedIdentity.status;
      if (
        outcome.resolvedIdentity.status === "ready" &&
        outcome.meta.composition
      ) {
        lockedIdentityAxes = lockIdentityAxes(outcome.meta.composition);
      }
    }
    if (outcome.resolvedPromptMeta) promptMeta = outcome.resolvedPromptMeta;
    if (outcome.updatedPrompt) {
      prompt = outcome.updatedPrompt;
      promptDirty = false;
    }
    sourceUrl = outcome.sourceUrl;
    variants = outcome.variants;
    variantUrls = outcome.variantUrls;
    generatedMeta = outcome.meta;
    identityReview = outcome.defaultReview;
    if (statusNotice) notice = statusNotice;
  }

  const actions = createArtworkStudioActions(
    () => ({
      studioService,
      catalogueService,
      gapsService,
      identityStorage,
      tracker,
      isDisposed: () => disposed,
    }),
    () => {
      const plan = npcPlan?.plan ?? null;
      return {
        token,
        seed: currentSeed,
        catalogue,
        quality,
        reviewer,
        prompt,
        promptDirty,
        promptMeta: promptMeta ? $state.snapshot(promptMeta) : null,
        plan: plan ? $state.snapshot(plan) : null,
        acceptedIdentity: acceptedIdentity
          ? $state.snapshot(acceptedIdentity)
          : null,
        identityMeta: identityMeta ? $state.snapshot(identityMeta) : null,
        id,
        alt,
        cropX,
        cropY,
        variants,
        meta: generatedMeta,
        identityReview,
        existingIds,
        busy: studioBusy,
        canPublish,
      };
    },
    {
      setBusy: (patch) => {
        if (patch.generating !== undefined) generating = patch.generating;
        if (patch.publishing !== undefined) publishing = patch.publishing;
        if (patch.promptEnhancing !== undefined)
          promptEnhancing = patch.promptEnhancing;
      },
      setFeedback: (nextError, nextNotice) => {
        error = nextError;
        notice = nextNotice;
      },
      clearGenerated,
      onPromptEnhanced: (res) => {
        promptMeta = res.meta;
        if (res.prompt) prompt = res.prompt;
        if (res.notice) notice = res.notice;
      },
      onGenerated: applyGenerationOutcome,
      onPublished: async (asset, gapResolved, publishNotice) => {
        publishedId = asset.id;
        notice = publishNotice;
        await onpublished(asset, gapResolved);
      },
    },
  );
</script>

<section class="mt-4 flex flex-col gap-3" data-testid="artwork-studio-view">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <p class="text-xs text-theme-text">
      {#if seed.gapKey}Originating gap: <code>{seed.gapKey.slice(0, 12)}…</code
        >{:else}Create new catalogue artwork ({orientationFor(type)}){/if}
    </p>
    <button
      type="button"
      disabled={studioBusy}
      onclick={resetToBlank}
      class="inline-flex items-center gap-1 rounded border border-theme-text px-2.5 py-1 text-xs font-bold text-theme-text hover:underline disabled:cursor-not-allowed"
    >
      <span class="icon-[lucide--plus] h-3.5 w-3.5" aria-hidden="true"></span>
      New Artwork
    </button>
  </div>

  <ArtworkStudioFields
    bind:type
    bind:genre
    bind:id
    bind:alt
    bind:cueInputs
    disabled={studioBusy}
    idLocked={Boolean(publishedId)}
    {idProblem}
    {primaryProblem}
    onsync={syncPromptFromFields}
  />

  {#if cueErrors.length > 0 || culturalContextOverLimit || cueBudgetProblem}<p
      class="text-xs font-medium text-theme-text"
      role="alert"
    >
      {#if cueErrors.length > 0}
        <span>Invalid cue token(s): {cueErrors.join(", ")}</span>
      {/if}
      {#if culturalContextOverLimit}
        <span>Enter no more than three cultural context values.</span>
      {/if}
      {#if cueBudgetProblem}
        <span>{cueBudgetProblem}</span>
      {/if}
    </p>{/if}
  {#if type === "npc" && npcPlan}
    <ArtworkStudioIdentityDrawer
      chips={npcPlan.plan.chips}
      {identityState}
      identity={acceptedIdentity}
      meta={identityMeta}
      identityContext={currentSeed.identityContext}
      disabled={studioBusy}
      onvary={() => void varyComposition()}
      onenrich={() => void enrichWithAi()}
    />
  {/if}

  <ArtworkStudioPromptCard
    bind:prompt
    bind:quality
    bind:cropX
    bind:cropY
    {alt}
    {generating}
    {publishing}
    canEnhancePrompt={type !== "npc"}
    enhancingPrompt={promptEnhancing}
    {promptMeta}
    hasVariants={Boolean(variants)}
    {canPublish}
    published={Boolean(publishedId)}
    {variants}
    {sourceUrl}
    {variantUrls}
    {error}
    {notice}
    onpromptinput={() => {
      promptDirty = true;
      promptMeta = null;
    }}
    onenhanceprompt={() => void actions.enhancePrompt()}
    oncancelenhance={() => actions.cancelPromptEnhance()}
    ongenerate={() => void actions.generate()}
    oncancel={() => actions.cancelGenerate()}
    onpublish={() => void actions.publish()}
  />
</section>
