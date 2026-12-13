<script lang="ts">
  /**
   * Generate → encode → publish for one approved proposal. The generated image
   * and its variants live only in this component until they are published;
   * closing it aborts generation and drops them.
   */
  import ArtworkReviewerName from "./ArtworkReviewerName.svelte";
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import type { ArtProposal } from "@codex/adventure-artwork-engine/curation";
  import {
    getBundledArtworkVocabulary,
    withArtworkVocabulary,
    type ArtworkVocabulary,
  } from "@codex/adventure-artwork-engine/vocabulary";
  import { ARTWORK_ID_PATTERN } from "schema";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import {
    base64ToBlob,
    checkSeedEntry,
    housePrompt,
    nextFreeId,
    orientationFor,
    seedEntry,
    suggestedAlt,
    type ArtworkCurationService,
    type ArtworkQuality,
    type PublishedVariant,
  } from "#lib/services/admin/artwork-curation.js";
  import { ArtworkVocabularyService } from "#lib/services/admin/artwork-vocabulary.js";
  import { isReviewerName } from "#lib/services/admin/artwork-vocabulary-labels.js";
  import {
    encodeVariants,
    type EncodedVariant,
  } from "#lib/services/admin/webp-variants.js";
  import type { StorageLike } from "#lib/utils/runtime-deps.js";

  let {
    service,
    token,
    proposal,
    catalogue,
    vocabulary = getBundledArtworkVocabulary(),
    vocabularyService = new ArtworkVocabularyService(),
    reviewer = $bindable(""),
    storage = null,
    onclose,
    onadded,
  }: {
    service: ArtworkCurationService;
    token: string;
    proposal: ArtProposal;
    catalogue: readonly ArtworkAsset[];
    vocabulary?: ArtworkVocabulary;
    vocabularyService?: ArtworkVocabularyService;
    reviewer?: string;
    storage?: StorageLike | null;
    onclose: () => void;
    onadded?: () => void | Promise<void>;
  } = $props();

  const orientation = $derived(orientationFor(proposal.type));
  const existingIds = $derived(new Set(catalogue.map((asset) => asset.id)));

  // Seeded once from the proposal; the operator edits these freely.
  // svelte-ignore state_referenced_locally
  let prompt = $state(housePrompt(proposal));
  // svelte-ignore state_referenced_locally
  let id = $state(nextFreeId(proposal, new Set(catalogue.map((a) => a.id))));
  // svelte-ignore state_referenced_locally
  let alt = $state(suggestedAlt(proposal));
  let quality = $state<ArtworkQuality>("high");

  let generating = $state(false);
  let publishing = $state(false);
  let adding = $state(false);
  let error = $state("");
  let addError = $state("");
  let warning = $state("");
  let sourceUrl = $state<string | null>(null);
  let variants = $state<Record<"preview" | "display", EncodedVariant> | null>(
    null,
  );
  let generatedPrompt = $state<string | null>(null);
  let variantUrls = $state<Record<"preview" | "display", string> | null>(null);
  let published = $state<Record<
    "preview" | "display",
    PublishedVariant
  > | null>(null);
  let publishedId = $state<string | null>(null);
  let draftEntry = $state<ArtworkAsset | null>(null);
  let added = $state(false);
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

  function discardGeneration() {
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
    objectUrls = [];
    sourceUrl = null;
    variantUrls = null;
    variants = null;
    generatedPrompt = null;
  }

  $effect(() => {
    return () => {
      disposed = true;
      controller?.abort();
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
      objectUrls = [];
    };
  });

  const failure = (cause: unknown, fallback: string) =>
    cause instanceof AdminConsoleError || cause instanceof Error
      ? cause.message
      : fallback;

  async function generateAndEncode(signal: AbortSignal): Promise<void> {
    const sentPrompt = prompt.trim();
    const result = await service.generate(
      token,
      {
        prompt: sentPrompt,
        orientation,
        quality,
        proposalKey: proposal.key,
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
    variants = encoded;
    generatedPrompt = sentPrompt;
    const previewUrl = track(encoded.preview.blob);
    const displayUrl = track(encoded.display.blob);
    if (previewUrl && displayUrl) {
      variantUrls = { preview: previewUrl, display: displayUrl };
    }
  }

  async function generate() {
    if (generating || publishing || published || !prompt.trim()) return;
    discardGeneration();
    generating = true;
    error = "";
    warning = "";
    controller = new AbortController();
    try {
      await generateAndEncode(controller.signal);
    } catch (cause) {
      if (!disposed && !controller.signal.aborted) {
        error = failure(cause, "Generation failed.");
      }
    } finally {
      if (!disposed) generating = false;
      controller = null;
    }
  }

  const hasReviewer = $derived(isReviewerName(reviewer));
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
    variants !== null &&
      !published &&
      !publishing &&
      !generating &&
      !idProblem &&
      hasReviewer &&
      alt.trim().length > 0,
  );

  const canAddToDraft = $derived(
    draftEntry !== null && !adding && !added && hasReviewer,
  );

  async function addToDraft() {
    if (!draftEntry || !canAddToDraft) return;
    adding = true;
    addError = "";
    try {
      const response = await vocabularyService.addAsset(token, draftEntry, {
        reviewer: reviewer.trim(),
      });
      if (disposed) return;
      if (response.auditFailed) {
        warning = "Added to draft, but the audit log could not record it.";
      }
      added = true;
      await onadded?.();
    } catch (cause) {
      if (!disposed) {
        addError = failure(cause, "Could not add the entry to the draft.");
      }
    } finally {
      if (!disposed) adding = false;
    }
  }

  async function stagePublishedEntry(
    publishId: string,
    publishAlt: string,
    publishPrompt: string,
    uploaded: { display: PublishedVariant; preview: PublishedVariant },
  ) {
    const built = withArtworkVocabulary(vocabulary, () =>
      seedEntry({
        proposal,
        id: publishId,
        alt: publishAlt,
        prompt: publishPrompt,
        date: new Date().toISOString().slice(0, 10),
        preview: uploaded.preview,
        display: uploaded.display,
      }),
    );
    const problem = withArtworkVocabulary(vocabulary, () =>
      checkSeedEntry(built, catalogue),
    );
    publishedId = publishId;
    published = uploaded;
    draftEntry = built;
    if (problem) {
      addError = `The catalogue would reject this entry: ${problem}`;
      return;
    }
    await addToDraft();
  }

  async function publish() {
    if (!canPublish || !variants || !generatedPrompt) return;
    const publishId = id;
    const publishAlt = alt;
    const publishPrompt = generatedPrompt;
    publishing = true;
    error = "";
    addError = "";
    try {
      const display = await service.upload(
        token,
        publishId,
        "display",
        variants.display.blob,
      );
      const preview = await service.upload(
        token,
        publishId,
        "preview",
        variants.preview.blob,
      );
      if (disposed) return;
      if (display.auditFailed || preview.auditFailed) {
        warning = "Published, but the audit log could not record it.";
      }
      await stagePublishedEntry(publishId, publishAlt, publishPrompt, {
        display,
        preview,
      });
    } catch (cause) {
      if (!disposed) error = failure(cause, "Publishing failed.");
    } finally {
      if (!disposed) publishing = false;
    }
  }

  const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
</script>

{#snippet promptForm()}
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
  {#if !published && !hasReviewer}
    <div class="mt-2">
      <ArtworkReviewerName bind:name={reviewer} {storage} />
    </div>
  {/if}
  <button
    type="button"
    disabled={!canPublish}
    class="mt-2 inline-flex items-center gap-1 rounded border border-theme-text px-3 py-1 text-xs font-bold hover:underline disabled:cursor-not-allowed disabled:border-dashed"
    onclick={() => void publish()}
  >
    <span class="icon-[lucide--upload] h-3 w-3" aria-hidden="true"></span>
    {publishing ? "Publishing…" : "Publish and add to draft"}
  </button>
{/snippet}

{#snippet result(done: Record<"preview" | "display", PublishedVariant>)}
  <ul class="mt-3 text-xs" data-testid="artwork-links">
    {#each ["display", "preview"] as const as name (name)}
      <li>
        <a
          href={done[name].url}
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 break-all underline"
        >
          <span class="icon-[lucide--external-link] h-3 w-3" aria-hidden="true"
          ></span>
          {done[name].url}
        </a>
        {done[name].existed ? " (already there)" : ""}
      </li>
    {/each}
  </ul>
  {#if adding}
    <p class="mt-2 text-xs" role="status">Adding {publishedId} to the draft…</p>
  {:else if added}
    <p class="mt-2 text-xs" role="status" data-testid="studio-draft-added">
      Added <code class="font-mono">{publishedId}</code> to the vocabulary
      draft. Publish a release under <strong>Vocabulary → Release</strong> to ship
      it to staging and production.
    </p>
  {:else if addError}
    <div class="mt-2 flex flex-wrap items-center gap-2 text-xs" role="alert">
      <span>{addError}</span>
      {#if !hasReviewer}
        <ArtworkReviewerName bind:name={reviewer} {storage} />
      {/if}
      <button
        type="button"
        disabled={adding || !hasReviewer}
        class="inline-flex items-center gap-1 rounded border border-theme-text px-2 py-0.5 font-semibold hover:underline disabled:cursor-not-allowed disabled:opacity-50"
        onclick={() => void addToDraft()}
      >
        <span class="icon-[lucide--refresh-cw] h-3 w-3" aria-hidden="true"
        ></span>
        Retry adding to draft
      </button>
    </div>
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
    {@render result(published)}
  {/if}
</section>
