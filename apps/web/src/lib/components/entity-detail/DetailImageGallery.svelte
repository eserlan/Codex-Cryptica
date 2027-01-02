<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type { Entity, ResolvedEntityImage } from "schema";
  import { SvelteMap } from "svelte/reactivity";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import DetailImageGalleryCard from "./DetailImageGalleryCard.svelte";
  import DetailImageGalleryAddForm from "./DetailImageGalleryAddForm.svelte";
  import {
    addEntityGalleryImage,
    detachEntityImage,
    getVisibleGalleryImages,
    isVaultLocalImagePath,
    setPrimaryEntityImage,
    shouldAutoExpandGallery,
    toggleEntityImageVisibility,
    type AddGalleryImageOptions,
  } from "./entity-image-gallery.js";

  let {
    entity,
    isEditing = false,
    initialExpanded = false,
    onPrimaryImageChange,
  }: {
    entity: Entity;
    isEditing?: boolean;
    initialExpanded?: boolean;
    onPrimaryImageChange?: (nextImage: string, entityId: string) => void;
  } = $props();

  let manualExpandedForEntityId = $state<string | null>(null);
  let showAddFormForEntityId = $state<string | null>(null);
  let isBusy = $state(false);
  let errorMessage = $state("");

  const previewUrls = new SvelteMap<string, string>();

  const visibleImages = $derived(
    getVisibleGalleryImages(entity, {
      isGuest: vault.isGuest,
      defaultVisibility: vault.defaultVisibility,
    }),
  );
  const autoExpanded = $derived(shouldAutoExpandGallery(entity, visibleImages));
  const isExpanded = $derived(
    initialExpanded ||
      autoExpanded ||
      isEditing ||
      manualExpandedForEntityId === entity.id,
  );
  const canCollapse = $derived(
    !autoExpanded &&
      !initialExpanded &&
      !isEditing &&
      manualExpandedForEntityId === entity.id,
  );
  const isAddFormOpen = $derived(showAddFormForEntityId === entity.id);
  const showGallerySection = $derived(
    !vault.isGuest || (autoExpanded && visibleImages.length > 0),
  );
  const expandButtonLabel = $derived(
    visibleImages.length > 0
      ? `Image gallery (${visibleImages.length})`
      : "Add gallery image",
  );
  const showAddForm = $derived(isAddFormOpen && !vault.isGuest);
  const isFantasyTheme = $derived(themeStore.activeTheme.id === "fantasy");

  type ResolvedPreviewRef = {
    path: string;
    kind: "thumbnail" | "image";
  };

  let isAlive = true;
  let lightboxRequestToken = 0;
  const explicitExternalRefs = new Map<string, ResolvedPreviewRef>();

  onDestroy(() => {
    isAlive = false;
    releaseExplicitExternalRefs();
  });

  function previewCacheKey(item: {
    id: string;
    image: string;
    thumbnail?: string;
  }): string {
    return `${item.id}:${item.thumbnail ?? item.image}`;
  }

  function releasePreviewRef(ref: ResolvedPreviewRef) {
    if (ref.kind === "thumbnail") {
      vault.releaseThumbnailUrl?.(ref.path);
    } else {
      vault.releaseImageUrl?.(ref.path);
    }
  }

  function releaseExplicitExternalRefs() {
    for (const [key, ref] of explicitExternalRefs) {
      untrack(() => previewUrls.delete(key));
      releasePreviewRef(ref);
    }
    explicitExternalRefs.clear();
  }

  async function resolvePreviewItem(
    item: {
      image: string;
      thumbnail?: string;
    },
    allowExternal = false,
  ): Promise<{ url: string; ref: ResolvedPreviewRef | null }> {
    if (
      item.thumbnail &&
      (allowExternal || isVaultLocalImagePath(item.thumbnail))
    ) {
      const useThumbnailResolver =
        typeof vault.resolveThumbnailUrl === "function";
      const thumbUrl = useThumbnailResolver
        ? await vault.resolveThumbnailUrl(item.thumbnail)
        : await vault.resolveImageUrl(item.thumbnail);
      if (thumbUrl) {
        return {
          url: thumbUrl,
          ref: {
            path: item.thumbnail,
            kind: useThumbnailResolver ? "thumbnail" : "image",
          },
        };
      }
    }
    if (!item.image || (!allowExternal && !isVaultLocalImagePath(item.image))) {
      return { url: "", ref: null };
    }
    const imageUrl = await vault.resolveImageUrl(item.image);
    return {
      url: imageUrl,
      ref: imageUrl ? { path: item.image, kind: "image" } : null,
    };
  }

  $effect(() => {
    const _entityId = entity.id;
    return () => {
      releaseExplicitExternalRefs();
    };
  });

  $effect(() => {
    const items = visibleImages.map((img) => ({
      id: img.id,
      image: img.image,
      thumbnail: img.thumbnail,
    }));
    const validKeys = new Set(items.map(previewCacheKey));
    for (const [key, ref] of [...explicitExternalRefs.entries()]) {
      if (!validKeys.has(key)) {
        explicitExternalRefs.delete(key);
        untrack(() => previewUrls.delete(key));
        releasePreviewRef(ref);
      }
    }

    let stale = false;
    const resolvedInRun: Array<{ key: string; ref: ResolvedPreviewRef }> = [];
    void (async () => {
      for (const item of items) {
        if (stale) break;
        const cacheKey = previewCacheKey(item);
        const { url, ref } = await resolvePreviewItem(item, false);
        if (stale) {
          if (ref) releasePreviewRef(ref);
          break;
        }
        if (url && ref) {
          resolvedInRun.push({ key: cacheKey, ref });
          previewUrls.set(cacheKey, url);
        }
      }
    })();

    return () => {
      stale = true;
      for (const { key, ref } of resolvedInRun) {
        previewUrls.delete(key);
        releasePreviewRef(ref);
      }
      resolvedInRun.length = 0;
    };
  });

  function getPreviewUrl(attachment: ResolvedEntityImage): string {
    return previewUrls.get(previewCacheKey(attachment)) ?? "";
  }

  async function handleLoadExternal(attachment: ResolvedEntityImage) {
    const originatingEntityId = entity.id;
    const cacheKey = previewCacheKey(attachment);
    const { url, ref } = await resolvePreviewItem(attachment, true);
    // It may have been removed, replaced or hidden while it loaded.
    const isStillShown =
      isAlive &&
      entity.id === originatingEntityId &&
      visibleImages.some(
        (item) =>
          previewCacheKey(item) === cacheKey && item.image === attachment.image,
      );
    if (!isStillShown || !url || !ref) {
      if (ref) releasePreviewRef(ref);
      return;
    }
    const previousRef = explicitExternalRefs.get(cacheKey);
    if (previousRef) releasePreviewRef(previousRef);
    explicitExternalRefs.set(cacheKey, ref);
    previewUrls.set(cacheKey, url);
  }

  async function handleOpenLightbox(
    attachment: ResolvedEntityImage,
    rect: DOMRect,
  ) {
    const originatingEntityId = entity.id;
    const originatingTitle = entity.title;
    const requestToken = ++lightboxRequestToken;
    const resolvedFullUrl = attachment.image
      ? await vault.resolveImageUrl(attachment.image)
      : "";
    const acquiredFullRef = Boolean(resolvedFullUrl && attachment.image);
    if (
      !isAlive ||
      entity.id !== originatingEntityId ||
      requestToken !== lightboxRequestToken
    ) {
      if (acquiredFullRef) {
        vault.releaseImageUrl?.(attachment.image);
      }
      return;
    }
    const fullUrl = resolvedFullUrl || getPreviewUrl(attachment);
    if (!fullUrl) return;
    const displayTitle = attachment.label
      ? `${originatingTitle} — ${attachment.label}`
      : originatingTitle;
    modalUIStore.openLightbox(
      fullUrl,
      displayTitle,
      {
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
      },
      attachment.image,
      acquiredFullRef
        ? () => vault.releaseImageUrl?.(attachment.image)
        : undefined,
    );
  }

  async function runBusyMutation(fn: () => Promise<void>) {
    if (vault.isGuest || isBusy) return;
    isBusy = true;
    errorMessage = "";
    try {
      await fn();
    } finally {
      isBusy = false;
    }
  }

  function handleAddFile(file: File, options: AddGalleryImageOptions) {
    const targetEntity = entity;
    return runBusyMutation(async () => {
      const result = await addEntityGalleryImage(targetEntity, file, options);
      if (!result.ok) {
        errorMessage = result.error;
        return;
      }
      showAddFormForEntityId = null;
      manualExpandedForEntityId = targetEntity.id;
      if (result.isPrimary) {
        onPrimaryImageChange?.(result.attachment.image, targetEntity.id);
      }
    });
  }

  function handleToggleVisibility(imageId: string) {
    const targetEntity = entity;
    return runBusyMutation(async () => {
      const result = await toggleEntityImageVisibility(targetEntity, imageId);
      if (!result.ok) errorMessage = result.error;
    });
  }

  function handleSetPrimary(imageId: string) {
    const targetEntity = entity;
    return runBusyMutation(async () => {
      const result = await setPrimaryEntityImage(targetEntity, imageId);
      if (!result.ok) {
        errorMessage = result.error;
        return;
      }
      onPrimaryImageChange?.(result.image, targetEntity.id);
    });
  }

  function handleDetach(imageId: string) {
    const targetEntity = entity;
    return runBusyMutation(async () => {
      const result = await detachEntityImage(targetEntity, imageId);
      if (!result.ok) {
        errorMessage = result.error;
        return;
      }
      if (result.clearedPrimary) {
        onPrimaryImageChange?.("", targetEntity.id);
      }
    });
  }
</script>

{#snippet galleryHeader()}
  <div
    class="flex items-center justify-between border-b border-theme-border pb-1"
    style:border-color={isFantasyTheme
      ? "var(--theme-selected-border)"
      : undefined}
  >
    <h3
      class="font-header text-lg text-theme-text {isFantasyTheme
        ? 'text-sm font-bold'
        : 'italic'}"
    >
      Images ({visibleImages.length})
    </h3>
    <div class="flex items-center gap-2">
      {#if !vault.isGuest}
        <button
          type="button"
          onclick={() =>
            (showAddFormForEntityId = isAddFormOpen ? null : entity.id)}
          data-testid="gallery-add-toggle-button"
          class="inline-flex items-center gap-1 rounded border border-theme-text/75 bg-theme-surface px-2 py-1 text-xs font-semibold text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        >
          <span
            aria-hidden="true"
            class="{isAddFormOpen
              ? 'icon-[lucide--x]'
              : 'icon-[lucide--plus]'} h-3.5 w-3.5"
          ></span>
          {isAddFormOpen ? "Close" : "Add image"}
        </button>
      {/if}
      {#if canCollapse}
        <button
          type="button"
          onclick={() => {
            manualExpandedForEntityId = null;
            showAddFormForEntityId = null;
          }}
          data-testid="gallery-collapse-button"
          class="inline-flex items-center gap-1 rounded border border-theme-text/75 bg-theme-bg px-2 py-1 text-xs font-semibold text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        >
          Hide
        </button>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet galleryBody()}
  {@render galleryHeader()}

  {#if showAddForm}
    <DetailImageGalleryAddForm
      entityType={entity.type}
      isSaving={isBusy}
      onSubmitFile={handleAddFile}
      onCancel={() => (showAddFormForEntityId = null)}
    />
  {/if}

  {#if errorMessage}
    <p
      role="alert"
      class="rounded border border-theme-border bg-theme-bg px-3 py-2 text-xs font-semibold text-theme-text"
      data-testid="gallery-error-message"
    >
      {errorMessage}
    </p>
  {/if}

  {#if visibleImages.length === 0}
    <p class="text-xs text-theme-text" data-testid="gallery-empty-state">
      No gallery images attached yet.
    </p>
  {:else}
    <div class="space-y-2.5" data-testid="gallery-list">
      {#each visibleImages as attachment (attachment.id)}
        <DetailImageGalleryCard
          {attachment}
          entityTitle={entity.title}
          previewUrl={getPreviewUrl(attachment)}
          isGuest={vault.isGuest}
          {isBusy}
          onOpenLightbox={handleOpenLightbox}
          onLoadExternal={handleLoadExternal}
          onToggleVisibility={handleToggleVisibility}
          onSetPrimary={handleSetPrimary}
          onDetach={handleDetach}
        />
      {/each}
    </div>
  {/if}
{/snippet}

{#if showGallerySection}
  <section
    aria-label="Image gallery"
    data-testid="entity-image-gallery"
    class="space-y-3"
  >
    {#if isExpanded}
      {@render galleryBody()}
    {:else}
      <button
        type="button"
        onclick={() => (manualExpandedForEntityId = entity.id)}
        data-testid="gallery-expand-button"
        class="inline-flex items-center gap-1.5 rounded border border-theme-text/75 bg-theme-surface px-2.5 py-1 text-xs font-semibold text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      >
        <span aria-hidden="true" class="icon-[lucide--images] h-3.5 w-3.5"
        ></span>
        {expandButtonLabel}
      </button>
    {/if}
  </section>
{/if}
