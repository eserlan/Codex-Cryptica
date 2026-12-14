<script lang="ts">
  /**
   * Variant preview figures, catalogue ID/alt inputs, and Publish action
   * for ArtworkStudio.
   */
  import type { ReviewedPortraitIdentity } from "@codex/adventure-artwork-engine";
  import type {
    ArtProposal,
    NpcVisualIdentity,
  } from "@codex/adventure-artwork-engine/curation";
  import type { PublishedVariant } from "#lib/services/admin/artwork-curation.js";
  import type { StudioGeneratedMeta } from "#lib/services/admin/artwork-studio-actions.js";
  import type { EncodedVariant } from "#lib/services/admin/webp-variants.js";
  import ArtworkPortraitMetadataReview from "./ArtworkPortraitMetadataReview.svelte";
  import ArtworkStudioResult from "./ArtworkStudioResult.svelte";
  import ArtworkStudioVariants from "./ArtworkStudioVariants.svelte";

  let {
    sourceUrl,
    variants,
    variantUrls,
    id = $bindable(),
    alt = $bindable(),
    identityReview = $bindable<ReviewedPortraitIdentity | null>(null),
    proposal = null,
    generatedMeta = null,
    visualIdentity = null,
    idProblem,
    publishing,
    published,
    canPublish,
    reviewer,
    added,
    adding,
    addError,
    onpublish,
    onretryadd,
  }: {
    sourceUrl: string | null;
    variants: Record<"preview" | "display", EncodedVariant> | null;
    variantUrls: Record<"preview" | "display", string> | null;
    id: string;
    alt: string;
    identityReview?: ReviewedPortraitIdentity | null;
    proposal?: ArtProposal | null;
    generatedMeta?: StudioGeneratedMeta | null;
    visualIdentity?: NpcVisualIdentity | null;
    idProblem: string;
    publishing: boolean;
    published: Record<"preview" | "display", PublishedVariant> | null;
    canPublish: boolean;
    reviewer: string;
    added: boolean;
    adding: boolean;
    addError: string;
    onpublish: () => void;
    onretryadd: () => void;
  } = $props();

  const isPublished = $derived(published !== null);
</script>

<ArtworkStudioVariants {sourceUrl} {variants} {variantUrls} />

{#if variants}
  {#if proposal?.type === "npc" && generatedMeta}
    <ArtworkPortraitMetadataReview
      {proposal}
      {generatedMeta}
      {visualIdentity}
      bind:identityReview
      disabled={publishing || isPublished}
    />
  {/if}
  <div class="mt-3 grid gap-2 text-xs sm:grid-cols-2">
    <label class="flex flex-col gap-1">
      Catalogue id
      <input
        bind:value={id}
        disabled={publishing || isPublished}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
      {#if idProblem}<span>{idProblem}</span>{/if}
    </label>
    <label class="flex flex-col gap-1">
      Alt text
      <input
        bind:value={alt}
        maxlength="240"
        disabled={publishing || isPublished}
        placeholder="What the picture shows"
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text placeholder-theme-muted"
      />
    </label>
  </div>
  <button
    type="button"
    disabled={!canPublish}
    class="mt-2 inline-flex items-center gap-1 rounded border border-theme-text px-3 py-1 text-xs font-bold hover:underline disabled:cursor-not-allowed disabled:border-dashed"
    onclick={onpublish}
  >
    <span class="icon-[lucide--upload] h-3 w-3" aria-hidden="true"></span>
    {publishing ? "Publishing…" : "Publish"}
  </button>
  {#if !reviewer.trim() && !isPublished}
    <p class="mt-1 text-xs">Enter your reviewer name above to publish.</p>
  {/if}
{/if}

{#if published}
  <ArtworkStudioResult
    done={published}
    {added}
    {adding}
    {addError}
    onretry={onretryadd}
  />
{/if}
