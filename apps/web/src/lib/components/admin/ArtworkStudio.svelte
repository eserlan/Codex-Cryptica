<script lang="ts">
  /**
   * Generate → encode → publish for one approved proposal. The generated image
   * and its variants live only in this component until they are published;
   * closing it aborts generation and drops them. Publishing uploads both
   * variants and adds the catalogue entry to the vocabulary draft, so the next
   * release ships it with no code change.
   */
  import type {
    ArtworkAsset,
    IntendedPortraitComposition,
  } from "@codex/adventure-artwork-engine";
  import type {
    ArtProposal,
    PortraitCompositionChip,
  } from "@codex/adventure-artwork-engine/curation";
  import type { ArtworkVocabulary } from "@codex/adventure-artwork-engine/vocabulary";
  import { ARTWORK_ID_PATTERN } from "schema";
  import ArtworkPortraitComposition from "./ArtworkPortraitComposition.svelte";
  import ArtworkStudioResult from "./ArtworkStudioResult.svelte";
  import {
    base64ToBlob,
    catalogueEntry,
    checkCatalogueEntry,
    housePrompt,
    nextFreeId,
    orientationFor,
    planNpcHousePrompt,
    suggestedAlt,
    type ArtworkCurationService,
    type ArtworkQuality,
    type PublishedVariant,
  } from "#lib/services/admin/artwork-curation.js";
  import {
    formatAdminFailure,
    formatGenerationFailure,
  } from "#lib/services/admin/artwork-studio-errors.js";
  import type { ArtworkVocabularyService } from "#lib/services/admin/artwork-vocabulary.js";
  import {
    encodeVariants,
    type EncodedVariant,
  } from "#lib/services/admin/webp-variants.js";

  let {
    service,
    vocabularyService,
    token,
    proposal,
    catalogue,
    vocabulary,
    reviewer,
    onadded,
    onclose,
  }: {
    service: ArtworkCurationService;
    vocabularyService: ArtworkVocabularyService;
    token: string;
    proposal: ArtProposal;
    /** Every asset an id may clash with: the live catalogue and the draft's additions. */
    catalogue: readonly ArtworkAsset[];
    /** Active vocabulary release for feature/custom cue extraction and validation. */
    vocabulary?: ArtworkVocabulary;
    /** Recorded on the draft change; publishing waits until it is entered. */
    reviewer: string;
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

  // Seeded once from the proposal; the operator edits these freely.
  // svelte-ignore state_referenced_locally
  let prompt = $state(
    proposal.type === "npc"
      ? planNpcHousePrompt(proposal, { catalogue, variantIndex: 0 }).prompt
      : housePrompt(proposal),
  );
  // svelte-ignore state_referenced_locally
  let id = $state(nextFreeId(proposal, new Set(catalogue.map((a) => a.id))));
  // svelte-ignore state_referenced_locally
  let alt = $state(suggestedAlt(proposal));
  let quality = $state<ArtworkQuality>("high");

  let generating = $state(false);
  let publishing = $state(false);
  let error = $state("");
  let warning = $state("");
  let sourceUrl = $state<string | null>(null);
  let variants = $state<Record<"preview" | "display", EncodedVariant> | null>(
    null,
  );
  let generatedPrompt = $state<string | null>(null);
  let generatedModel = $state<string | null>(null);
  let generatedComposition = $state<IntendedPortraitComposition | null>(null);
  let generatedChips = $state<readonly PortraitCompositionChip[] | null>(null);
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
  let disposed = false;

  let objectUrls: string[] = [];
  function track(blob: Blob) {
    const url = URL.createObjectURL(blob);
    if (disposed) {
      URL.revokeObjectURL(url);
      return null;
    }
    objectUrls.push(url);
    return url;
  }

  function revokeAll() {
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
    objectUrls = [];
  }

  function discardGeneration() {
    revokeAll();
    sourceUrl = null;
    variantUrls = null;
    variants = null;
    generatedPrompt = null;
    generatedModel = null;
    generatedComposition = null;
    generatedChips = null;
  }

  function varyComposition() {
    if (generating || publishing || published || proposal.type !== "npc")
      return;
    variantIndex += 1;
    prompt = planNpcHousePrompt(proposal, { catalogue, variantIndex }).prompt;
  }

  $effect(() => () => {
    disposed = true;
    controller?.abort();
    revokeAll();
  });

  function recordEncodedGeneration(
    encoded: Record<"preview" | "display", EncodedVariant>,
    sentPrompt: string,
    sentComposition: IntendedPortraitComposition | null,
    sentChips: readonly PortraitCompositionChip[] | null,
    modelValue: string | undefined,
  ) {
    variants = encoded;
    generatedPrompt = sentPrompt;
    generatedComposition = sentComposition;
    generatedChips = sentChips;
    generatedModel =
      typeof modelValue === "string" ? modelValue.trim() || null : null;
    const previewUrl = track(encoded.preview.blob);
    const displayUrl = track(encoded.display.blob);
    if (previewUrl && displayUrl) {
      variantUrls = { preview: previewUrl, display: displayUrl };
    }
  }

  async function generateAndEncode(
    signal: AbortSignal,
    sentComposition: IntendedPortraitComposition | null,
    sentChips: readonly PortraitCompositionChip[] | null,
  ): Promise<void> {
    const sentPrompt = prompt.trim();
    const actor = reviewer.trim();
    const result = await service.generate(
      token,
      {
        prompt: sentPrompt,
        orientation,
        quality,
        proposalKey: proposal.key,
        ...(actor ? { reviewer: actor } : {}),
      },
      signal,
    );
    if (disposed) return;
    if (result.auditFailed) warning = "The audit log could not record it.";
    const source = base64ToBlob(result.image);
    sourceUrl = track(source);
    if (!sourceUrl) return;
    const encoded = await encodeVariants(source, orientation);
    if (disposed) return;
    recordEncodedGeneration(
      encoded,
      sentPrompt,
      sentComposition,
      sentChips,
      result.model,
    );
  }

  async function generate() {
    if (generating || publishing || published || !prompt.trim()) return;
    const sentComposition = npcPlan
      ? $state.snapshot(npcPlan.plan.composition)
      : null;
    const sentChips = npcPlan ? $state.snapshot(npcPlan.plan.chips) : null;
    discardGeneration();
    generating = true;
    error = "";
    warning = "";
    controller = new AbortController();
    try {
      await generateAndEncode(controller.signal, sentComposition, sentChips);
    } catch (cause) {
      if (!disposed && !controller.signal.aborted) {
        error = formatGenerationFailure(cause);
      }
    } finally {
      if (!disposed) generating = false;
      controller = null;
    }
  }

  // Once published, the id is this artwork's own, even when the catalogue lists it.
  const idProblem = $derived(
    published
      ? ""
      : !ARTWORK_ID_PATTERN.test(id)
        ? "Use <prefix>-<genre>-<name>-NN, lower case."
        : existingIds.has(id)
          ? "That id is already in the catalogue."
          : "",
  );
  const canPublish = $derived(
    reviewer.trim().length > 0 &&
      variants !== null &&
      !published &&
      !publishing &&
      !generating &&
      !idProblem &&
      alt.trim().length > 0,
  );

  async function publish() {
    if (!canPublish || !variants) return;
    const publishId = id;
    publishing = true;
    error = "";
    try {
      const actor = reviewer.trim() || undefined;
      const display = await service.upload(
        token,
        publishId,
        "display",
        variants.display.blob,
        actor,
      );
      const preview = await service.upload(
        token,
        publishId,
        "preview",
        variants.preview.blob,
        actor,
      );
      if (display.auditFailed || preview.auditFailed) {
        warning = "Published, but the audit log could not record it.";
      }
      publishedId = publishId;
      published = { display, preview };
    } catch (cause) {
      error = formatAdminFailure(cause, "Publishing failed.");
    } finally {
      publishing = false;
    }
    if (published) await addToCatalogue();
  }

  /** Adds the published entry to the draft. A retry sends the same entry again. */
  async function addToCatalogue() {
    if (!entry || adding || added) return;
    addError = "";
    if (entryProblem) {
      addError = `The catalogue would reject this entry: ${entryProblem}`;
      return;
    }
    const asset = entry;
    adding = true;
    try {
      const result = await vocabularyService.addAsset(token, asset, {
        reviewer: reviewer.trim(),
      });
      if (disposed) return;
      if (result.auditFailed)
        warning = "Added, but the audit log could not record it.";
      added = true;
      onadded?.(asset);
    } catch (cause) {
      if (!disposed)
        addError = formatAdminFailure(
          cause,
          "Could not add the artwork to the catalogue draft.",
        );
    } finally {
      if (!disposed) adding = false;
    }
  }

  const entry = $derived(
    published && generatedPrompt
      ? catalogueEntry({
          proposal,
          id: publishedId ?? id,
          alt,
          prompt: generatedPrompt,
          ...(generatedModel ? { model: generatedModel } : {}),
          ...(generatedComposition
            ? { intendedComposition: generatedComposition }
            : {}),
          date: new Date().toISOString().slice(0, 10),
          preview: published.preview,
          display: published.display,
          ...(vocabulary ? { vocabulary } : {}),
        })
      : null,
  );
  const entryProblem = $derived(
    entry ? checkCatalogueEntry(entry, catalogue, vocabulary) : null,
  );

  const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
</script>

{#snippet promptForm()}
  {#if npcPlan}
    <ArtworkPortraitComposition
      chips={published && generatedChips ? generatedChips : npcPlan.plan.chips}
      disabled={generating || publishing || !!published}
      onvary={varyComposition}
    />
  {/if}
  <label class="mt-3 flex flex-col gap-1 text-xs">
    Prompt
    <textarea
      bind:value={prompt}
      rows="5"
      maxlength="4000"
      disabled={generating}
      class="rounded border border-theme-text bg-theme-bg p-2 text-theme-text"
    ></textarea>
  </label>
  <div class="mt-2 flex flex-wrap items-center gap-3 text-xs">
    <label class="inline-flex items-center gap-1">
      Quality
      <select
        bind:value={quality}
        disabled={generating}
        class="rounded border border-theme-text bg-theme-bg px-2 py-0.5 text-theme-text"
      >
        <option value="high">high</option>
        <option value="medium">medium</option>
      </select>
    </label>
    <span
      >{orientation === "portrait"
        ? "1024×1536 → 3:4"
        : "1536×1024 → 16:9"}</span
    >
    <button
      type="button"
      disabled={generating || publishing || !!published || !prompt.trim()}
      class="inline-flex items-center gap-1 rounded bg-theme-primary px-3 py-1 font-bold text-theme-on-primary disabled:cursor-not-allowed"
      onclick={() => void generate()}
    >
      <span class="icon-[lucide--sparkles] h-3 w-3" aria-hidden="true"></span>
      {generating ? "Generating…" : variants ? "Generate again" : "Generate"}
    </button>
  </div>
{/snippet}

{#snippet images()}
  <div class="mt-3 flex flex-wrap items-start gap-3 text-xs">
    {#if sourceUrl}
      <figure>
        <img src={sourceUrl} alt="Generated source" class="max-h-64 rounded" />
        <figcaption>Source</figcaption>
      </figure>
    {/if}
    {#if variants && variantUrls}
      {#each ["display", "preview"] as const as name (name)}
        <figure>
          <img
            src={variantUrls[name]}
            alt="{name} variant"
            class="max-h-64 rounded"
          />
          <figcaption>
            {name}
            {variants[name].width}×{variants[name].height} · {kb(
              variants[name].bytes,
            )}
          </figcaption>
        </figure>
      {/each}
    {/if}
  </div>
{/snippet}

{#snippet publishForm()}
  <div class="mt-3 grid gap-2 text-xs sm:grid-cols-2">
    <label class="flex flex-col gap-1">
      Catalogue id
      <input
        bind:value={id}
        disabled={publishing || !!published}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
      {#if idProblem}<span>{idProblem}</span>{/if}
    </label>
    <label class="flex flex-col gap-1">
      Alt text
      <input
        bind:value={alt}
        maxlength="240"
        disabled={publishing || !!published}
        placeholder="What the picture shows"
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text placeholder-theme-muted"
      />
    </label>
  </div>
  <button
    type="button"
    disabled={!canPublish}
    class="mt-2 inline-flex items-center gap-1 rounded border border-theme-text px-3 py-1 text-xs font-bold hover:underline disabled:cursor-not-allowed disabled:border-dashed"
    onclick={() => void publish()}
  >
    <span class="icon-[lucide--upload] h-3 w-3" aria-hidden="true"></span>
    {publishing ? "Publishing…" : "Publish"}
  </button>
  {#if !reviewer.trim() && !published}
    <p class="mt-1 text-xs">Enter your reviewer name above to publish.</p>
  {/if}
{/snippet}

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
  {@render promptForm()}
  {#if error}
    <p class="mt-2 text-theme-text" role="alert">{error}</p>
  {/if}
  {#if warning}
    <p class="mt-2 text-xs" role="status">{warning}</p>
  {/if}
  {@render images()}
  {#if variants}
    {@render publishForm()}
  {/if}
  {#if published}
    <ArtworkStudioResult
      done={published}
      {added}
      {adding}
      {addError}
      onretry={() => void addToCatalogue()}
    />
  {/if}
</section>
