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
  import { ARTWORK_ID_PATTERN, type AdminNpcVisualIdentityMeta } from "schema";
  import type { ArtworkCatalogueService } from "#lib/services/admin/artwork-catalogue.js";
  import type { ArtworkGapsService } from "#lib/services/admin/artwork-gaps.js";
  import {
    blankStudioSeed,
    createObjectUrlTracker,
    executeStudioGeneration,
    housePrompt,
    nextFreeId,
    orientationFor,
    parseCueInput,
    parseStudioCrop,
    planNpcHousePrompt,
    publishStudioToCatalogue,
    studioSeedToProposal,
    suggestedAlt,
    validateStudioDraftForPublish,
    type ArtworkQuality,
    type ArtworkStudioService,
    type StudioGeneratedMeta,
    type StudioSeed,
  } from "#lib/services/admin/artwork-studio.js";
  import {
    formatAdminFailure,
    formatGenerationFailure,
  } from "#lib/services/admin/artwork-studio-errors.js";
  import { resolveStudioIdentity } from "#lib/services/admin/artwork-studio-identity.js";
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
  let cueInputs = $state({
    primary: "",
    demographic: "",
    setting: "",
    mood: "",
    time: "",
    feature: "",
    excludes: "",
  });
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

  const parsed = $derived({
    primary: parseCueInput(cueInputs.primary),
    demographic: parseCueInput(cueInputs.demographic),
    setting: parseCueInput(cueInputs.setting),
    mood: parseCueInput(cueInputs.mood),
    time: parseCueInput(cueInputs.time),
    feature: parseCueInput(cueInputs.feature),
    excludes: parseCueInput(cueInputs.excludes),
  });
  const cueErrors = $derived(Object.values(parsed).flatMap((f) => f.invalid));
  const currentSeed = $derived<StudioSeed>({
    key: seed.key,
    ...(seed.gapKey ? { gapKey: seed.gapKey } : {}),
    type,
    genre,
    primaryCues: parsed.primary.cues,
    demographicCues: type === "npc" ? parsed.demographic.cues : [],
    settingCues: parsed.setting.cues,
    moodCues: parsed.mood.cues,
    timeCues: parsed.time.cues,
    featureCues: type === "npc" ? parsed.feature.cues : [],
    excludes: parsed.excludes.cues,
    ...(type === "npc" && seed.identityContext
      ? { identityContext: seed.identityContext }
      : {}),
  });
  const npcPlan = $derived(
    type === "npc"
      ? planNpcHousePrompt(currentSeed, {
          catalogue,
          variantIndex,
          identity: acceptedIdentity,
        })
      : null,
  );
  const idProblem = $derived.by(() => {
    const trimmed = id.trim();
    if (!ARTWORK_ID_PATTERN.test(trimmed))
      return "ID must match <prefix>-<genre>-<name>-NN.";
    if (existingIds.has(trimmed))
      return `"${trimmed}" already exists in catalogue.`;
    return "";
  });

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
    cueInputs = {
      primary: next.primaryCues.join(", "),
      demographic: next.demographicCues.join(", "),
      setting: next.settingCues.join(", "),
      mood: next.moodCues.join(", "),
      time: next.timeCues.join(", "),
      feature: next.featureCues.join(", "),
      excludes: next.excludes.join(", "),
    };
    id = nextFreeId(next, existingIds);
    alt = next.alt ?? suggestedAlt(next);
    variantIndex = 0;
    acceptedIdentity = null;
    identityMeta = null;
    identityState = "idle";
    promptDirty = Boolean(next.prompt);
    prompt = next.prompt ?? housePrompt(next, { catalogue, variantIndex: 0 });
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
    const next = blankStudioSeed("npc", "fantasy");
    onnewartwork(next);
    lastSeedKey = next.key;
    applySeed(next);
  }

  function syncPromptFromFields() {
    if (!promptDirty) {
      prompt = housePrompt(currentSeed, {
        catalogue,
        variantIndex,
        identity: acceptedIdentity,
      });
    }
    if (!seed.alt) alt = suggestedAlt(currentSeed);
    if (!publishedId) id = nextFreeId(currentSeed, existingIds);
  }

  function varyComposition() {
    if (generating || publishing || type !== "npc") return;
    variantIndex += 1;
    promptDirty = false;
    prompt = housePrompt(currentSeed, {
      catalogue,
      variantIndex,
      identity: acceptedIdentity,
    });
  }

  async function enrichWithAi() {
    if (generating || publishing || type !== "npc" || !npcPlan) return;
    identityController?.abort();
    const req = new AbortController();
    identityController = req;
    identityState = "loading";
    const resolved = await resolveStudioIdentity({
      service: studioService,
      storage: identityStorage,
      token,
      proposal: studioSeedToProposal(currentSeed),
      composition: $state.snapshot(npcPlan.plan.composition),
      reviewer,
      forceRoll: true,
      signal: req.signal,
    });
    if (disposed || req.signal.aborted || !resolved) return;
    acceptedIdentity = resolved.identity;
    identityMeta = resolved.meta;
    identityState = resolved.status;
    promptDirty = false;
    prompt = housePrompt(currentSeed, {
      catalogue,
      variantIndex,
      identity: resolved.identity,
      composition: $state.snapshot(npcPlan.plan.composition),
    });
  }

  function applyGenerationOutcome(
    outcome: NonNullable<Awaited<ReturnType<typeof executeStudioGeneration>>>,
  ) {
    if (outcome.resolvedIdentity) {
      acceptedIdentity = outcome.resolvedIdentity.identity;
      identityMeta = outcome.resolvedIdentity.meta;
      identityState = outcome.resolvedIdentity.status;
    }
    if (outcome.updatedPrompt) prompt = outcome.updatedPrompt;
    ({
      sourceUrl,
      variants,
      variantUrls,
      meta: generatedMeta,
      defaultReview: identityReview,
    } = outcome);
    if (outcome.auditFailed)
      notice = "Generated, but the audit log could not record it.";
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

  function validatePublishInputs() {
    if (!variants || !generatedMeta || publishing || generating) return null;
    if (idProblem || cueErrors.length) return null;
    const crop = parseStudioCrop(cropX, cropY);
    const problem = validateStudioDraftForPublish({
      seed: currentSeed,
      id: id.trim(),
      alt: alt.trim(),
      variants,
      meta: generatedMeta,
      identityReview,
      crop,
      reviewer,
      existingIds,
    });
    if (problem) {
      error = problem;
      return null;
    }
    return { variants, meta: generatedMeta, crop };
  }

  async function publish() {
    const draft = validatePublishInputs();
    if (!draft) return;
    publishing = true;
    error = "";
    notice = "";
    try {
      const result = await publishStudioToCatalogue({
        studioService,
        catalogueService,
        gapsService,
        identityStorage,
        token,
        seed: currentSeed,
        id: id.trim(),
        alt: alt.trim(),
        variants: draft.variants,
        meta: draft.meta,
        identityReview,
        crop: draft.crop,
        reviewer,
      });
      publishedId = result.asset.id;
      notice = result.gapResolved
        ? `Published ${result.asset.id} to D1 catalogue and resolved gap.`
        : `Published ${result.asset.id} to D1 catalogue.`;
      await onpublished(result.asset, result.gapResolved);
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
      onvary={varyComposition}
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
    canPublish={!publishing &&
      !generating &&
      !idProblem &&
      cueErrors.length === 0 &&
      Boolean(alt.trim()) &&
      !publishedId}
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
