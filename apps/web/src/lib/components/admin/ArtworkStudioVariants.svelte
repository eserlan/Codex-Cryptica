<script lang="ts">
  /** Variant source and encoded preview/display thumbnails for ArtworkStudio. */
  import type { EncodedVariant } from "#lib/services/admin/webp-variants.js";

  let {
    sourceUrl,
    variants,
    variantUrls,
  }: {
    sourceUrl: string | null;
    variants: Record<"preview" | "display", EncodedVariant> | null;
    variantUrls: Record<"preview" | "display", string> | null;
  } = $props();

  const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
</script>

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
