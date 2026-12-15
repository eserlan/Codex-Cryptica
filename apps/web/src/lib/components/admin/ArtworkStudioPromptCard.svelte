<script lang="ts">
  /**
   * Prompt editor, quality/crop options, generate/publish action bar, and
   * variant preview cards for ArtworkStudioView (#5977).
   */
  import type { AdminArtworkPromptMeta } from "schema";
  import type { ArtworkQuality } from "#lib/services/admin/artwork-studio.js";
  import type { EncodedVariant } from "#lib/services/admin/webp-variants.js";

  let {
    prompt = $bindable(),
    quality = $bindable(),
    cropX = $bindable(),
    cropY = $bindable(),
    alt,
    generating = false,
    publishing = false,
    canEnhancePrompt = false,
    enhancingPrompt = false,
    promptMeta = null,
    hasVariants = false,
    canPublish = false,
    published = false,
    variants = null,
    sourceUrl = null,
    variantUrls = null,
    error = "",
    notice = "",
    onpromptinput,
    onenhanceprompt,
    oncancelenhance,
    ongenerate,
    oncancel,
    onpublish,
  }: {
    prompt: string;
    quality: ArtworkQuality;
    cropX: string;
    cropY: string;
    alt: string;
    generating?: boolean;
    publishing?: boolean;
    canEnhancePrompt?: boolean;
    enhancingPrompt?: boolean;
    promptMeta?: AdminArtworkPromptMeta | null;
    hasVariants?: boolean;
    canPublish?: boolean;
    published?: boolean;
    variants?: Record<"preview" | "display", EncodedVariant> | null;
    sourceUrl?: string | null;
    variantUrls?: Record<"preview" | "display", string> | null;
    error?: string;
    notice?: string;
    onpromptinput: () => void;
    onenhanceprompt?: () => void;
    oncancelenhance?: () => void;
    ongenerate: () => void;
    oncancel: () => void;
    onpublish: () => void;
  } = $props();

  const busy = $derived(generating || publishing || enhancingPrompt);
  const generateLabel = $derived(
    generating
      ? "Generating…"
      : hasVariants
        ? "Regenerate Image"
        : "Generate Image",
  );
  const publishLabel = $derived(
    publishing
      ? "Publishing…"
      : published
        ? "Published"
        : "Publish to Catalogue",
  );
  const previewCardVisible = $derived(
    Boolean(sourceUrl && variantUrls && variants),
  );
  const previewAlt = $derived(alt || "Preview variant");
  const displayAlt = $derived(alt || "Display variant");
</script>

<div
  class="flex flex-col gap-2 rounded border border-theme-border bg-theme-surface p-3 text-xs"
>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-2">
      <label class="font-bold text-theme-text" for="studio-prompt-input"
        >Image prompt</label
      >
      {#if canEnhancePrompt && promptMeta?.source === "llm" && promptMeta.model}
        <span
          class="rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-theme-text"
        >
          {promptMeta.model}
        </span>
      {/if}
    </div>
    <label class="inline-flex items-center gap-1">
      <span>Quality</span>
      <select
        bind:value={quality}
        disabled={busy}
        class="rounded border border-theme-text bg-theme-bg px-2 py-0.5 text-theme-text"
      >
        <option value="high">high</option>
        <option value="medium">medium</option>
      </select>
    </label>
  </div>
  <textarea
    id="studio-prompt-input"
    rows="3"
    bind:value={prompt}
    oninput={onpromptinput}
    disabled={busy}
    class="w-full rounded border border-theme-text bg-theme-bg p-2 text-theme-text"
  ></textarea>
  <details class="rounded border border-theme-border bg-theme-bg p-2">
    <summary class="cursor-pointer font-bold text-theme-text"
      >Optional Review & Focal Crop</summary
    >
    <div class="mt-2 grid gap-2 sm:grid-cols-2">
      <label class="flex flex-col gap-1">
        <span>Focal crop X (0–1)</span>
        <input
          bind:value={cropX}
          placeholder="0.5"
          class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
        />
      </label>
      <label class="flex flex-col gap-1">
        <span>Focal crop Y (0–1)</span>
        <input
          bind:value={cropY}
          placeholder="0.25"
          class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
        />
      </label>
    </div>
  </details>
  <div class="flex flex-wrap items-center gap-2 pt-1">
    <button
      type="button"
      disabled={busy || !prompt.trim()}
      onclick={ongenerate}
      class="inline-flex items-center gap-1 rounded bg-theme-primary px-3 py-1.5 font-bold text-theme-on-primary hover:underline disabled:cursor-not-allowed"
    >
      <span class="icon-[lucide--sparkles] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      {generateLabel}
    </button>
    {#if canEnhancePrompt}
      <button
        type="button"
        disabled={busy}
        onclick={onenhanceprompt}
        class="inline-flex items-center gap-1 rounded border border-theme-text bg-theme-bg px-3 py-1.5 font-bold text-theme-text hover:underline disabled:cursor-not-allowed"
      >
        <span
          class="icon-[lucide--wand-sparkles] h-3.5 w-3.5"
          aria-hidden="true"
        ></span>
        {enhancingPrompt ? "Enhancing…" : "Enhance with AI"}
      </button>
    {/if}
    {#if generating || enhancingPrompt}
      <button
        type="button"
        onclick={enhancingPrompt ? oncancelenhance : oncancel}
        class="rounded border border-theme-text px-2.5 py-1 text-theme-text hover:underline"
      >
        Cancel
      </button>
    {/if}
    {#if hasVariants}
      <button
        type="button"
        disabled={!canPublish}
        onclick={onpublish}
        class="inline-flex items-center gap-1 rounded border border-theme-text bg-theme-bg px-3 py-1.5 font-bold text-theme-text hover:underline disabled:cursor-not-allowed"
      >
        <span class="icon-[lucide--upload] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        {publishLabel}
      </button>
    {/if}
  </div>
</div>

{#if error}
  <p
    class="rounded border border-theme-danger bg-theme-bg px-3 py-2 text-xs font-medium text-theme-text"
    role="alert"
  >
    {error}
  </p>
{/if}
{#if notice}
  <p
    class="rounded border border-theme-border bg-theme-surface px-3 py-2 text-xs text-theme-text"
    role="status"
  >
    {notice}
  </p>
{/if}
{#if previewCardVisible && variantUrls && variants}
  <div
    class="grid gap-3 rounded border border-theme-border bg-theme-surface p-3 text-xs sm:grid-cols-2"
    data-testid="studio-preview"
  >
    <figure class="flex flex-col gap-1">
      <figcaption class="font-bold text-theme-text">
        Preview ({variants.preview.width}×{variants.preview.height}, {Math.round(
          variants.preview.bytes / 1024,
        )} KB)
      </figcaption>
      <img
        src={variantUrls.preview}
        alt={previewAlt}
        class="max-h-48 w-auto rounded border border-theme-border object-contain"
      />
    </figure>
    <figure class="flex flex-col gap-1">
      <figcaption class="font-bold text-theme-text">
        Display ({variants.display.width}×{variants.display.height}, {Math.round(
          variants.display.bytes / 1024,
        )} KB)
      </figcaption>
      <img
        src={variantUrls.display}
        alt={displayAlt}
        class="max-h-64 w-auto rounded border border-theme-border object-contain"
      />
    </figure>
  </div>
{/if}
