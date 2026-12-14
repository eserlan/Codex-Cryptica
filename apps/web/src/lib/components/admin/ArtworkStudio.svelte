<script lang="ts">
  /**
   * Generate → encode → publish for one approved proposal. The generated image
   * and its variants live only in this component until they are published;
   * closing it aborts generation and drops them.
   */
  import { untrack } from "svelte";
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import {
    summarizeNpcVisualIdentity,
    type ArtProposal,
    type NpcVisualIdentity,
  } from "@codex/adventure-artwork-engine/curation";
  import type { ArtworkVocabulary } from "@codex/adventure-artwork-engine/vocabulary";
  import type { AdminNpcVisualIdentityMeta } from "schema";
  import ArtworkPortraitControls from "./ArtworkPortraitControls.svelte";
  import type {
    StudioIdentityState,
    StudioPromptMode,
  } from "./ArtworkPortraitIdentity.svelte";
  import ArtworkStudioPromptControls from "./ArtworkStudioPromptControls.svelte";
  import ArtworkStudioPublish from "./ArtworkStudioPublish.svelte";
  import {
    checkCatalogueEntry,
    nextFreeId,
    orientationFor,
    planNpcHousePrompt,
    suggestedAlt,
    type ArtworkCurationService,
    type ArtworkQuality,
    type PublishedVariant,
  } from "#lib/services/admin/artwork-curation.js";
  import {
    buildStudioCatalogueEntry,
    buildStudioGenerateContext,
    canPublishStudioAsset,
    commitStudioCatalogueAsset,
    computeStudioIdProblem,
    createObjectUrlTracker,
    executeStudioGeneration,
    initialStudioPrompt,
    resolveStudioNpcPrompt,
    uploadStudioVariants,
    type StudioGeneratedMeta,
    type StudioGenerationOutcome,
  } from "#lib/services/admin/artwork-studio-actions.js";
  import {
    formatAdminFailure,
    formatGenerationFailure,
  } from "#lib/services/admin/artwork-studio-errors.js";
  import {
    readStoredStudioIdentity,
    resolveStudioIdentity,
    type StoredStudioIdentity,
  } from "#lib/services/admin/artwork-studio-identity.js";
  import type { ArtworkVocabularyService } from "#lib/services/admin/artwork-vocabulary.js";
  import type { EncodedVariant } from "#lib/services/admin/webp-variants.js";
  import {
    browserSessionStorage,
    type StorageLike,
  } from "#lib/utils/runtime-deps.js";

  let {
    service,
    vocabularyService,
    token,
    proposal,
    catalogue,
    vocabulary,
    reviewer,
    identityStorage = browserSessionStorage,
    onadded,
    onclose,
  }: {
    service: ArtworkCurationService;
    vocabularyService: ArtworkVocabularyService;
    token: string;
    proposal: ArtProposal;
    catalogue: readonly ArtworkAsset[];
    vocabulary?: ArtworkVocabulary;
    reviewer: string;
    identityStorage?: StorageLike | null;
    onadded?: (asset: ArtworkAsset) => void;
    onclose: () => void;
  } = $props();

  const orientation = $derived(orientationFor(proposal.type));
  const existingIds = $derived(new Set(catalogue.map((asset) => asset.id)));

  let variantIndex = $state(0);
  const npcPlan = $derived(
    proposal.type === "npc"
      ? planNpcHousePrompt(proposal, { catalogue, variantIndex })
      : null,
  );

  // svelte-ignore state_referenced_locally
  let prompt = $state(initialStudioPrompt(proposal, catalogue));
  // svelte-ignore state_referenced_locally
  let id = $state(nextFreeId(proposal, new Set(catalogue.map((a) => a.id))));
  // svelte-ignore state_referenced_locally
  let alt = $state(suggestedAlt(proposal));
  let quality = $state<ArtworkQuality>("high");

  let identityState = $state<StudioIdentityState>("idle");
  let acceptedIdentity = $state<NpcVisualIdentity | null>(null);
  let identityMeta = $state<AdminNpcVisualIdentityMeta | null>(null);
  let promptMode = $state<StudioPromptMode>("enriched");
  let promptDirty = $state(false);
  let showPromptCompare = $state(false);

  const proceduralPrompt = $derived(npcPlan?.prompt ?? prompt);
  const npcPromptFor = (
    identity: NpcVisualIdentity | null,
    mode: StudioPromptMode,
  ) =>
    npcPlan
      ? resolveStudioNpcPrompt({
          proposal,
          catalogue,
          variantIndex,
          composition: npcPlan.plan.composition,
          identity,
          proceduralPrompt: npcPlan.prompt,
          mode,
        })
      : prompt;
  const enrichedPrompt = $derived(npcPromptFor(acceptedIdentity, "enriched"));

  let generating = $state(false);
  let publishing = $state(false);
  let error = $state("");
  let warning = $state("");
  let sourceUrl = $state<string | null>(null);
  let variants = $state<Record<"preview" | "display", EncodedVariant> | null>(
    null,
  );
  let generatedMeta = $state<StudioGeneratedMeta | null>(null);
  let variantUrls = $state<Record<"preview" | "display", string> | null>(null);
  let published = $state<Record<
    "preview" | "display",
    PublishedVariant
  > | null>(null);
  let publishedId = $state<string | null>(null);
  let adding = $state(false);
  let added = $state(false);
  let addError = $state("");
  let controller: AbortController | null = null;
  let identityController: AbortController | null = null;
  let activeIdentityRoll = 0;
  let disposed = false;
  const tracker = createObjectUrlTracker(() => disposed);

  function discardGeneration() {
    tracker.revokeAll();
    sourceUrl = null;
    variantUrls = null;
    variants = null;
    generatedMeta = null;
  }

  function syncPromptForIdentity(nextIdentity: NpcVisualIdentity | null) {
    if (!promptDirty && npcPlan)
      prompt = npcPromptFor(nextIdentity, promptMode);
  }

  function applyPromptMode(mode: StudioPromptMode) {
    promptMode = mode;
    promptDirty = false;
    syncPromptForIdentity(acceptedIdentity);
  }

  function applyIdentitySnapshot(resolved: StoredStudioIdentity) {
    acceptedIdentity = resolved.identity;
    identityMeta = resolved.meta;
    identityState = resolved.status === "ready" ? "ready" : "fallback";
  }

  async function loadOrRollIdentity(
    options: { forceRoll?: boolean; previousSummary?: string } = {},
  ) {
    if (proposal.type !== "npc" || !npcPlan) return;
    const rollId = ++activeIdentityRoll;
    identityController?.abort();
    const composition = $state.snapshot(npcPlan.plan.composition);
    const cached = options.forceRoll
      ? null
      : readStoredStudioIdentity(identityStorage, proposal.key, composition);
    if (cached) {
      applyIdentitySnapshot(cached);
      syncPromptForIdentity(cached.identity);
      return;
    }
    const reqController = new AbortController();
    identityController = reqController;
    acceptedIdentity = null;
    identityMeta = null;
    identityState = "loading";
    const resolved = await resolveStudioIdentity({
      service,
      storage: identityStorage,
      token,
      proposal,
      composition,
      reviewer,
      forceRoll: true,
      previousSummary: options.previousSummary,
      signal: reqController.signal,
    });
    if (identityController === reqController) identityController = null;
    const stale =
      disposed || reqController.signal.aborted || rollId !== activeIdentityRoll;
    if (!resolved || stale) return;
    applyIdentitySnapshot(resolved);
    syncPromptForIdentity(resolved.identity);
  }

  function rollNewIdentity() {
    if (generating || publishing || published || proposal.type !== "npc")
      return;
    const previousSummary = acceptedIdentity
      ? summarizeNpcVisualIdentity(acceptedIdentity)
      : undefined;
    void loadOrRollIdentity({ forceRoll: true, previousSummary });
  }

  function varyComposition() {
    if (generating || publishing || published || proposal.type !== "npc")
      return;
    variantIndex += 1;
    if (!promptDirty) {
      prompt = planNpcHousePrompt(proposal, { catalogue, variantIndex }).prompt;
    }
  }

  $effect(() => {
    if (proposal.type !== "npc") return;
    void variantIndex;
    untrack(() => void loadOrRollIdentity());
  });

  $effect(() => () => {
    disposed = true;
    controller?.abort();
    identityController?.abort();
    tracker.revokeAll();
  });

  function captureGenerateContext() {
    const composition = npcPlan
      ? $state.snapshot(npcPlan.plan.composition)
      : null;
    const identityLoading = Boolean(composition && identityState === "loading");
    if (identityLoading) {
      identityController?.abort();
      identityController = null;
      activeIdentityRoll += 1;
    }
    const ctx = buildStudioGenerateContext({
      proposal,
      composition,
      chips: npcPlan ? $state.snapshot(npcPlan.plan.chips) : null,
      identityLoading,
      promptDirty,
      promptMode,
      identity: acceptedIdentity ? $state.snapshot(acceptedIdentity) : null,
      identityMeta: identityMeta ? $state.snapshot(identityMeta) : null,
    });
    if (identityLoading && !ctx.inlineCandidate) {
      identityState = acceptedIdentity ? "ready" : "idle";
    }
    return ctx;
  }

  function applyGenerationOutcome(outcome: StudioGenerationOutcome) {
    if (outcome.auditFailed) warning = "The audit log could not record it.";
    if (outcome.resolvedIdentity)
      applyIdentitySnapshot(outcome.resolvedIdentity);
    if (outcome.updatedPrompt) prompt = outcome.updatedPrompt;
    sourceUrl = outcome.sourceUrl;
    variants = outcome.variants;
    variantUrls = outcome.variantUrls;
    generatedMeta = outcome.meta;
  }

  async function runGenerationAttempt(
    ctx: ReturnType<typeof captureGenerateContext>,
    signal: AbortSignal,
  ) {
    try {
      const outcome = await executeStudioGeneration({
        service,
        storage: identityStorage,
        tracker,
        isDisposed: () => disposed,
        token,
        proposal,
        orientation,
        quality,
        reviewer,
        prompt,
        promptDirty,
        ...ctx,
        signal,
      });
      if (outcome) applyGenerationOutcome(outcome);
    } catch (cause) {
      if (!disposed && !signal.aborted) {
        error = formatGenerationFailure(cause);
      }
    } finally {
      if (!disposed) {
        generating = false;
        if (identityState === "loading")
          identityState = acceptedIdentity ? "ready" : "idle";
      }
      controller = null;
    }
  }

  async function generate() {
    if (generating || publishing || published || !prompt.trim()) return;
    const ctx = captureGenerateContext();
    discardGeneration();
    generating = true;
    error = "";
    warning = "";
    controller = new AbortController();
    await runGenerationAttempt(ctx, controller.signal);
  }

  const idProblem = $derived(
    computeStudioIdProblem(id, !!published, existingIds),
  );
  const canPublish = $derived(
    canPublishStudioAsset({
      reviewer,
      hasVariants: variants !== null,
      published: !!published,
      publishing,
      generating,
      idProblem,
      alt,
    }),
  );

  async function publish() {
    if (!canPublish || !variants) return;
    const publishId = id;
    publishing = true;
    error = "";
    try {
      const uploaded = await uploadStudioVariants(
        service,
        token,
        publishId,
        variants,
        reviewer.trim() || undefined,
      );
      if (uploaded.auditFailed)
        warning = "Published, but the audit log could not record it.";
      publishedId = publishId;
      published = uploaded.published;
    } catch (cause) {
      error = formatAdminFailure(cause, "Publishing failed.");
    } finally {
      publishing = false;
    }
    if (published) await addToCatalogue();
  }

  async function commitAssetToDraft(asset: ArtworkAsset) {
    adding = true;
    try {
      const result = await commitStudioCatalogueAsset({
        vocabularyService,
        identityStorage,
        token,
        proposal,
        asset,
        reviewer,
        generatedComposition: generatedMeta?.composition ?? null,
      });
      if (disposed) return;
      if (result.auditFailed) {
        warning = "Added, but the audit log could not record it.";
      }
      added = true;
      onadded?.(asset);
    } catch (cause) {
      if (!disposed) {
        addError = formatAdminFailure(
          cause,
          "Could not add the artwork to the catalogue draft.",
        );
      }
    } finally {
      if (!disposed) adding = false;
    }
  }

  async function addToCatalogue() {
    if (!entry || adding || added) return;
    addError = "";
    if (entryProblem) {
      addError = `The catalogue would reject this entry: ${entryProblem}`;
      return;
    }
    await commitAssetToDraft(entry);
  }

  const entry = $derived(
    published && generatedMeta
      ? buildStudioCatalogueEntry({
          proposal,
          id: publishedId ?? id,
          alt,
          meta: generatedMeta,
          published,
          vocabulary,
        })
      : null,
  );
  const entryProblem = $derived(
    entry ? checkCatalogueEntry(entry, catalogue, vocabulary) : null,
  );
  const studioClosed = $derived(generating || publishing || !!published);
</script>

<section
  class="mt-3 rounded border border-theme-text p-3"
  aria-label="Artwork studio"
  data-testid="artwork-studio"
>
  <div class="flex items-center gap-2">
    <h2 class="font-bold">
      {proposal.type} · {proposal.genre} · {proposal.archetype}
    </h2>
    <button
      type="button"
      aria-label="Close studio"
      title="Close"
      class="ml-auto hover:underline"
      onclick={onclose}
    >
      <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
    </button>
  </div>
  {#if npcPlan}
    <ArtworkPortraitControls
      chips={published && generatedMeta?.chips
        ? generatedMeta.chips
        : npcPlan.plan.chips}
      {identityState}
      identity={acceptedIdentity}
      meta={identityMeta}
      {promptMode}
      {promptDirty}
      showCompare={showPromptCompare}
      {enrichedPrompt}
      {proceduralPrompt}
      disabled={studioClosed}
      onvary={varyComposition}
      onnewidentity={rollNewIdentity}
      ontogglecompare={() => (showPromptCompare = !showPromptCompare)}
      onapplymode={applyPromptMode}
    />
  {/if}
  <ArtworkStudioPromptControls
    bind:prompt
    bind:quality
    {orientation}
    {generating}
    {publishing}
    published={!!published}
    hasVariants={!!variants}
    onpromptinput={() => (promptDirty = true)}
    ongenerate={() => void generate()}
  />
  {#if error}<p class="mt-2 text-theme-text" role="alert">{error}</p>{/if}
  {#if warning}<p class="mt-2 text-xs" role="status">{warning}</p>{/if}
  <ArtworkStudioPublish
    {sourceUrl}
    {variants}
    {variantUrls}
    bind:id
    bind:alt
    {idProblem}
    {publishing}
    {published}
    {canPublish}
    {reviewer}
    {added}
    {adding}
    {addError}
    onpublish={() => void publish()}
    onretryadd={() => void addToCatalogue()}
  />
</section>
