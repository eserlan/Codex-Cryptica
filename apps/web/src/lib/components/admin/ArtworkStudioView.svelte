<script lang="ts">
  /**
   * Tab 2: 2-Click Artwork Studio (#5977).
   */
  import type { ReviewedPortraitIdentity } from "@codex/adventure-artwork-engine";
  import type { NpcVisualIdentity } from "@codex/adventure-artwork-engine/curation";
  import type {
    ArtworkCatalogueGenre,
    ArtworkGapType,
    OpenCatalogueAsset,
  } from "@codex/adventure-artwork-engine/gaps-contract";
  import type { AdminNpcVisualIdentityMeta } from "schema";
  import type { ArtworkCatalogueService } from "#lib/services/admin/artwork-catalogue.js";
  import type { ArtworkGapsService } from "#lib/services/admin/artwork-gaps.js";
  import {
    blankStudioSeed,
    createObjectUrlTracker,
    executeStudioGeneration,
    housePrompt,
    nextFreeId,
    orientationFor,
    planNpcHousePrompt,
    suggestedAlt,
    type ArtworkQuality,
    type ArtworkStudioService,
    type StudioGeneratedMeta,
    type StudioSeed,
  } from "#lib/services/admin/artwork-studio.js";
  import {
    formatAdminFailure,
    formatGenerationFailure,
  } from "#lib/services/admin/artwork-studio-errors.js";
  import {
    EMPTY_CUE_INPUTS,
    clearStudioSeedIdentityCache,
    cueInputsFromSeed,
    deriveSeedFromInputs,
    executeStudioPublish,
    lockIdentityAxes,
    resolveStudioSeedInitialState,
    runStudioCompositionVariation,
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
  let quality = $state<ArtworkQuality>("high");
  let cropX = $state("");
  let cropY = $state("");
  let variantIndex = $state(0);
  let promptDirty = $state(false);
  let identityState = $state<StudioIdentityState>("idle");
  let acceptedIdentity = $state<NpcVisualIdentity | null>(null);
  let identityMeta = $state<AdminNpcVisualIdentityMeta | null>(null);
  let lockedIdentityAxes = $state<LockedIdentityAxes | null>(null);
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

  let controller: AbortController | null = null;
  let identityController: AbortController | null = null;
  let disposed = false;
  const tracker = createObjectUrlTracker(() => disposed);

  const derivedSeed = $derived(
    deriveSeedFromInputs(seed, type, genre, cueInputs),
  );
  const cueErrors = $derived(derivedSeed.cueErrors);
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
  const canPublish = $derived(
    !publishing &&
      !generating &&
      !idProblem &&
      cueErrors.length === 0 &&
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

  function applySeed(next: StudioSeed) {
    controller?.abort();
    identityController?.abort();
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
    controller?.abort();
    identityController?.abort();
    tracker.revokeAll();
  });

  function resetToBlank() {
    clearStudioSeedIdentityCache(
      identityStorage,
      currentSeed,
      catalogue,
      npcPlan ? $state.snapshot(npcPlan.plan.composition) : null,
    );
    const next = blankStudioSeed("npc", "fantasy");
    clearStudioSeedIdentityCache(identityStorage, next, catalogue);
    lockedIdentityAxes = null;
    onnewartwork(next);
    lastSeedKey = next.key;
    applySeed(next);
  }

  function syncPromptFromFields() {
    if (
      acceptedIdentity ||
      identityMeta ||
      lockedIdentityAxes ||
      identityState !== "idle"
    ) {
      acceptedIdentity = null;
      identityMeta = null;
      lockedIdentityAxes = null;
      identityState = "idle";
    }
    if (!promptDirty) {
      prompt = housePrompt(currentSeed, {
        catalogue,
        variantIndex,
      });
    }
    if (!seed.alt) alt = suggestedAlt(currentSeed);
    if (!publishedId) id = nextFreeId(currentSeed, existingIds);
  }

  function startNpcIdentityAbort(): AbortController {
    identityController?.abort();
    const req = new AbortController();
    identityController = req;
    identityState = "loading";
    notice = "";
    return req;
  }

  function applyIdentityOutcome(res: {
    readonly identity: NpcVisualIdentity | null;
    readonly meta: AdminNpcVisualIdentityMeta | null;
    readonly status: "ready" | "fallback";
    readonly prompt: string;
    readonly notice?: string;
    readonly lockedAxes?: LockedIdentityAxes | null;
  }) {
    acceptedIdentity = res.identity;
    identityMeta = res.meta ?? identityMeta;
    identityState = res.status;
    if (res.lockedAxes !== undefined) lockedIdentityAxes = res.lockedAxes;
    promptDirty = false;
    prompt = res.prompt;
    if (res.notice !== undefined) notice = res.notice;
  }

  function isNpcIdentityActionBlocked(): boolean {
    return generating || publishing || type !== "npc";
  }

  async function varyComposition() {
    if (isNpcIdentityActionBlocked()) return;
    variantIndex += 1;
    const lockedAxes = lockedIdentityAxes
      ? $state.snapshot(lockedIdentityAxes)
      : null;
    if (!acceptedIdentity) {
      promptDirty = false;
      prompt = planNpcHousePrompt(currentSeed, {
        catalogue,
        variantIndex,
        ...(lockedAxes ? { lockedAxes } : {}),
      }).prompt;
      return;
    }
    const preserved = $state.snapshot(acceptedIdentity);
    const req = startNpcIdentityAbort();
    const outcome = await runStudioCompositionVariation({
      service: studioService,
      storage: identityStorage,
      token,
      seed: currentSeed,
      catalogue,
      variantIndex,
      lockedAxes,
      preservedIdentity: preserved,
      reviewer,
      signal: req.signal,
    });
    if (outcome && !disposed && !req.signal.aborted) {
      applyIdentityOutcome({ ...outcome, status: "ready" });
    }
  }

  async function enrichWithAi() {
    if (isNpcIdentityActionBlocked()) return;
    const previousIdentity = acceptedIdentity
      ? $state.snapshot(acceptedIdentity)
      : null;
    const req = startNpcIdentityAbort();
    lockedIdentityAxes = null;
    const outcome = await runStudioIdentityEnrichment({
      service: studioService,
      storage: identityStorage,
      token,
      seed: currentSeed,
      catalogue,
      variantIndex,
      previousIdentity,
      reviewer,
      signal: req.signal,
    });
    if (outcome && !disposed && !req.signal.aborted) {
      applyIdentityOutcome(outcome);
    }
  }

  function applyGenerationOutcome(
    outcome: NonNullable<Awaited<ReturnType<typeof executeStudioGeneration>>>,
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
    if (outcome.updatedPrompt) {
      prompt = outcome.updatedPrompt;
      promptDirty = false;
    }
    sourceUrl = outcome.sourceUrl;
    variants = outcome.variants;
    variantUrls = outcome.variantUrls;
    generatedMeta = outcome.meta;
    identityReview = outcome.defaultReview;
    if (outcome.auditFailed) {
      notice = "Generated, but the audit log could not record it.";
    }
  }

  function buildGenerationArgs(signal: AbortSignal) {
    const plan = npcPlan?.plan;
    return {
      service: studioService,
      storage: identityStorage,
      tracker,
      isDisposed: () => disposed,
      token,
      seed: currentSeed,
      catalogue,
      quality,
      reviewer,
      prompt,
      promptDirty,
      composition: plan ? $state.snapshot(plan.composition) : null,
      chips: plan ? $state.snapshot(plan.chips) : null,
      identity: acceptedIdentity ? $state.snapshot(acceptedIdentity) : null,
      identityMeta: identityMeta ? $state.snapshot(identityMeta) : null,
      planClauses: plan ? $state.snapshot(plan.clauses) : null,
      signal,
    };
  }

  async function generateImage() {
    if (generating || publishing || !prompt.trim()) return;
    clearGenerated();
    generating = true;
    error = "";
    notice = "";
    controller = new AbortController();
    try {
      const outcome = await executeStudioGeneration(
        buildGenerationArgs(controller.signal),
      );
      if (outcome) applyGenerationOutcome(outcome);
    } catch (cause) {
      error = formatGenerationFailure(cause);
    } finally {
      generating = false;
      controller = null;
    }
  }

  async function publish() {
    if (!canPublish || !variants || !generatedMeta) return;
    publishing = true;
    error = "";
    notice = "";
    try {
      const res = await executeStudioPublish({
        studioService,
        catalogueService,
        gapsService,
        identityStorage,
        token,
        seed: currentSeed,
        id,
        alt,
        cropX,
        cropY,
        variants,
        meta: generatedMeta,
        identityReview,
        reviewer,
        existingIds,
      });
      if (!res.ok) {
        if (res.error) error = res.error;
        return;
      }
      publishedId = res.asset.id;
      notice = res.notice;
      await onpublished(res.asset, res.gapResolved);
    } catch (cause) {
      error = formatAdminFailure(
        cause,
        "Could not publish artwork to catalogue.",
      );
    } finally {
      publishing = false;
    }
  }
</script>

<section class="mt-4 flex flex-col gap-3" data-testid="artwork-studio-view">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <p class="text-xs text-theme-text">
      {#if seed.gapKey}Originating gap: <code>{seed.gapKey.slice(0, 12)}…</code
        >{:else}Create new catalogue artwork ({orientationFor(type)}){/if}
    </p>
    <button
      type="button"
      disabled={generating || publishing}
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
    disabled={generating || publishing}
    idLocked={Boolean(publishedId)}
    {idProblem}
    onsync={syncPromptFromFields}
  />

  {#if cueErrors.length > 0}<p
      class="text-xs font-medium text-theme-text"
      role="alert"
    >
      Invalid cue token(s): {cueErrors.join(", ")}
    </p>{/if}
  {#if type === "npc" && npcPlan}
    <ArtworkStudioIdentityDrawer
      chips={npcPlan.plan.chips}
      {identityState}
      identity={acceptedIdentity}
      meta={identityMeta}
      identityContext={seed.identityContext}
      disabled={generating || publishing}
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
    hasVariants={Boolean(variants)}
    {canPublish}
    published={Boolean(publishedId)}
    {variants}
    {sourceUrl}
    {variantUrls}
    {error}
    {notice}
    onpromptinput={() => (promptDirty = true)}
    ongenerate={() => void generateImage()}
    oncancel={() => controller?.abort()}
    onpublish={() => void publish()}
  />
</section>
