<script lang="ts">
  import type { PublicShareGalleryItem } from "schema";
  import ShareGalleryCard from "#lib/components/sharing/ShareGalleryCard.svelte";
  import { generatorShareService } from "#lib/services/sharing/GeneratorShareService.js";
  import { basePath } from "#lib/utils/base-path.js";

  let {
    shareId,
    generatorId,
  }: {
    shareId: string;
    generatorId: string;
  } = $props();

  const cleanBase = basePath();
  let relatedItems = $state<PublicShareGalleryItem[]>([]);

  $effect(() => {
    const currentShareId = shareId;
    const currentGeneratorId = generatorId;
    let active = true;
    relatedItems = [];

    if (!currentGeneratorId) {
      return () => {
        active = false;
      };
    }

    void generatorShareService
      .listPublic({ generatorId: currentGeneratorId, limit: 4 })
      .then((result) => {
        if (!active) return;
        relatedItems = result.items
          .filter((item) => item.shareId !== currentShareId)
          .slice(0, 3);
      })
      .catch(() => {
        if (active) relatedItems = [];
      });

    return () => {
      active = false;
    };
  });

  const galleryHref = $derived(
    `${cleanBase}/shares?generator=${encodeURIComponent(generatorId)}`,
  );
</script>

{#if relatedItems.length > 0}
  <section aria-labelledby="related-shares-heading" class="mt-10 space-y-4">
    <h2
      id="related-shares-heading"
      class="font-header text-xl font-bold text-theme-text"
    >
      More like this
    </h2>
    <div class="grid gap-4 sm:grid-cols-3">
      {#each relatedItems as item (item.shareId)}
        <ShareGalleryCard {item} />
      {/each}
    </div>
    <div class="flex justify-end">
      <a
        href={galleryHref}
        class="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-theme-text transition hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-accent"
      >
        <span>Browse the gallery</span>
        <span class="icon-[lucide--arrow-right] h-3.5 w-3.5" aria-hidden="true"
        ></span>
      </a>
    </div>
  </section>
{/if}
