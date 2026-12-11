<script lang="ts">
  import type { Entity } from "schema";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { oracle } from "#lib/stores/oracle.svelte.js";
  import { debugStore } from "#lib/stores/debug.svelte.js";
  import { fade } from "svelte/transition";
  import { isEntityVisible, composeImagePrompt } from "schema";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import PortraitImage from "./PortraitImage.svelte";
  import NoImageRow from "./NoImageRow.svelte";
  import { saveEntityImageFile } from "./entity-image-file.js";

  let {
    entity,
    isEditing,
    editImage = $bindable(),
  }: {
    entity: Entity;
    isEditing: boolean;
    editImage: string;
  } = $props();

  let resolvedImageUrl = $state("");
  let isDraggingOver = $state(false);
  let fileInput = $state<HTMLInputElement | null>(null);
  let imageUploadError = $state("");
  const isVisualizing = $derived(oracle.isVisualizingEntity(entity?.id));

  // Check if this entity is visible in guest/shared mode
  const isVisible = $derived.by(() => {
    if (!vault.isGuest) return true;
    return isEntityVisible(entity, {
      sharedMode: vault.isGuest,
      defaultVisibility: vault.defaultVisibility,
    });
  });

  // Preview of the direction applied around the AI-written subject. The real
  // subject comes from vault canon at generation time; the entity title stands
  // in here so the preview reads as a sentence.
  const artDirectionPrompt = $derived.by(() => {
    if (!entity) return "";
    return composeImagePrompt({
      subject: entity.title,
      category: entity.type,
      theme: themeStore.activeTheme?.id || "default",
      styleOverride: entity.artDirection,
      subjectOptions: {
        names: [entity.title],
        descriptor: entity.type ? `a ${entity.type}` : undefined,
      },
    }).prompt;
  });

  $effect(() => {
    const imagePath = entity?.image;
    const thumbnailPath = entity?.thumbnail;
    let stale = false;

    const resolveImage = async () => {
      let url = "";
      if (imagePath) {
        url = await vault.resolveImageUrl(imagePath);
      }
      // Fallback to thumbnail if full image resolution fails (e.g. timeout on large P2P file)
      if (!url && thumbnailPath) {
        url = await vault.resolveImageUrl(thumbnailPath);
      }

      if (
        !stale &&
        (entity?.image === imagePath || entity?.thumbnail === thumbnailPath)
      ) {
        resolvedImageUrl = url;
      }
    };

    resolveImage();

    return () => {
      stale = true;
    };
  });

  const handleDragOver = (e: DragEvent) => {
    if (vault.isGuest) return;
    e.preventDefault();
    if (
      e.dataTransfer?.types.includes("application/codex-image-id") ||
      e.dataTransfer?.types.includes("Files")
    ) {
      isDraggingOver = true;
      e.dataTransfer.dropEffect = "copy";
    }
  };

  const handleDragLeave = () => {
    if (vault.isGuest) return;
    isDraggingOver = false;
  };

  const handleDrop = async (e: DragEvent) => {
    if (vault.isGuest) return;
    e.preventDefault();
    isDraggingOver = false;

    if (!entity) return;

    const customId = e.dataTransfer?.getData("application/codex-image-id");
    const message = customId
      ? oracle.messages.find((m) => m.id === customId)
      : null;

    if (message?.imageBlob) {
      try {
        const { image, thumbnail } = await vault.saveImageToVault(
          message.imageBlob,
          entity.id,
        );
        await vault.updateEntity(entity.id, { image, thumbnail });
        if (isEditing) editImage = image;
      } catch (err) {
        debugStore.error("[DetailImage] Failed to save Oracle image:", err);
        notificationStore.notify(
          "Failed to archive image from Oracle. Check the console for details.",
          "error",
        );
      }
      return;
    }

    // Fallback to standard file drop
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      await handleImageFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInputChange = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];

    try {
      if (file) await handleImageFile(file);
    } finally {
      // Let someone choose the same image again after correcting an error.
      input.value = "";
    }
  };

  async function handleImageFile(file: File) {
    if (!entity || !file) return;
    const result = await saveEntityImageFile(entity.id, file);
    if (result.ok) {
      imageUploadError = "";
      // Editing keeps its own copy of the path; Save would overwrite the upload.
      if (isEditing) editImage = result.image;
    } else {
      imageUploadError = result.error;
    }
  }

  const compactActionClass =
    "touch-target flex min-h-11 md:min-h-8 items-center gap-1.5 rounded border border-theme-border bg-theme-surface px-2.5 py-1 text-xs font-semibold text-theme-text transition hover:border-theme-primary hover:bg-theme-primary/10 disabled:cursor-not-allowed disabled:opacity-60";

  const canGenerateImage = $derived.by(() => {
    const provider = oracle.settings?.imageProvider || "cloudflare";
    if (provider === "cloudflare") return true;
    if (provider === "custom") return !!oracle.settings?.customImageApiKey;
    return !!oracle.apiKey;
  });
</script>

<div
  class="relative {isDraggingOver
    ? 'ring-2 ring-oracle-primary ring-offset-4 ring-offset-black bg-oracle-primary/10'
    : ''} transition-all rounded-lg"
  ondragover={handleDragOver}
  ondragleave={handleDragLeave}
  ondrop={handleDrop}
  role="region"
  aria-label="Image drop zone"
>
  {#if isEditing}
    <div class="mb-4 px-4 md:px-6">
      {#if !vault.isGuest}
        <input
          bind:this={fileInput}
          type="file"
          accept="image/*"
          class="sr-only"
          onchange={handleFileInputChange}
          aria-hidden="true"
          tabindex="-1"
        />
        <div class="mb-3 flex items-stretch gap-2">
          <button
            type="button"
            onclick={() => fileInput?.click()}
            class="touch-target flex flex-1 items-center justify-center gap-1.5 text-center rounded border border-theme-border bg-theme-surface px-3 py-2 text-micro font-bold uppercase tracking-widest text-theme-text transition hover:border-theme-primary hover:bg-theme-bg/50"
          >
            <span
              class="icon-[lucide--image-up] inline-block h-4 w-4 shrink-0 text-theme-primary"
              aria-hidden="true"
            ></span>
            Change image
          </button>
          <button
            type="button"
            onclick={() => modalUIStore.openSilhouettePicker(entity)}
            class="touch-target flex flex-1 items-center justify-center gap-1.5 text-center rounded border border-theme-border bg-theme-surface px-3 py-2 text-micro font-bold uppercase tracking-widest text-theme-text transition hover:border-theme-primary hover:bg-theme-bg/50"
          >
            <span
              class="icon-[lucide--user-round] inline-block h-4 w-4 shrink-0 text-theme-text"
              aria-hidden="true"
            ></span>
            Choose silhouette
          </button>
        </div>
      {/if}
      <label
        class="block text-micro text-theme-secondary font-bold mb-1"
        for="entity-image-url"
      >
        IMAGE URL
      </label>
      <input
        id="entity-image-url"
        type="text"
        bind:value={editImage}
        class="bg-theme-bg border border-theme-border text-theme-text px-2 py-1 text-xs focus:outline-none focus:border-theme-primary w-full placeholder-theme-muted/50"
        placeholder="https://..."
      />
    </div>
  {:else if !isVisible && vault.isGuest}
    <div class="px-4 md:px-6">
      <div
        class="mb-4 w-full py-2 md:py-4 md:h-40 rounded border border-dashed border-theme-border flex flex-col items-center justify-center gap-2 md:gap-4 text-theme-muted bg-theme-bg/30"
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--lock] w-4 h-4 md:w-6 md:h-6 opacity-30"
        ></span>
        <span
          class="text-nano md:text-nano font-bold uppercase font-header opacity-40"
        >
          Image Hidden
        </span>
      </div>
    </div>
  {:else if entity.image}
    <div class="px-4 md:px-6">
      <button
        type="button"
        disabled={!resolvedImageUrl}
        onclick={(e) => {
          if (!resolvedImageUrl) return;
          const rect = e.currentTarget.getBoundingClientRect();
          modalUIStore.openLightbox(
            resolvedImageUrl,
            entity.title,
            {
              x: rect.left,
              y: rect.top,
              width: rect.width,
              height: rect.height,
            },
            entity.image,
          );
        }}
        class="mb-4 w-full aspect-[16/10] max-h-48 md:max-h-80 rounded border border-theme-border overflow-hidden relative group cursor-pointer hover:border-theme-primary transition block shadow-inner bg-theme-bg/30 disabled:cursor-wait"
      >
        <PortraitImage src={resolvedImageUrl} alt={entity.title} />
        <div
          class="absolute bottom-2 right-2 bg-theme-surface text-theme-primary text-nano px-2 py-0.5 rounded opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition"
        >
          Click to enlarge
        </div>
      </button>
    </div>
  {:else if !vault.isGuest}
    <div class="mb-3 px-4 md:px-6">
      <NoImageRow
        {entity}
        label={entity.silhouette
          ? "Custom Silhouette"
          : "Auto-Inferred Silhouette"}
      >
        {#if discoveryPolicyStore.aiDisabled}
          <button
            type="button"
            onclick={async () => {
              await navigator.clipboard.writeText(artDirectionPrompt);
              notificationStore.notify(
                "Copied image prompt to clipboard",
                "success",
              );
            }}
            class={compactActionClass}
            title={artDirectionPrompt}
          >
            <span aria-hidden="true" class="icon-[lucide--copy] h-3.5 w-3.5"
            ></span>
            Copy image prompt
          </button>
        {:else}
          <button
            type="button"
            onclick={() => oracle.drawEntity(entity.id)}
            disabled={isVisualizing}
            class={compactActionClass}
            aria-label={canGenerateImage
              ? `Generate image for ${entity.title}`
              : `Generate image prompt for ${entity.title}`}
            aria-busy={isVisualizing}
          >
            <span
              aria-hidden="true"
              class="{isVisualizing
                ? 'icon-[lucide--loader-2] animate-spin'
                : 'icon-[lucide--palette]'} h-3.5 w-3.5"
            ></span>
            {#if isVisualizing}
              <span aria-live="polite">
                {#if oracle.activeStyleTitle}
                  STYLE: {oracle.activeStyleTitle.toUpperCase()}
                {:else}
                  {canGenerateImage ? "VISUALIZING..." : "GENERATING..."}
                {/if}
              </span>
            {:else}
              {canGenerateImage ? "GENERATE AI ART" : "GENERATE PROMPT"}
            {/if}
          </button>
        {/if}
      </NoImageRow>
    </div>
  {/if}

  {#if imageUploadError}
    <p
      id="entity-image-upload-error"
      class="mb-4 px-4 text-xs text-theme-danger md:px-6"
      role="alert"
    >
      {imageUploadError}
    </p>
  {/if}

  {#if isDraggingOver}
    <div
      class="absolute inset-0 bg-oracle-dim/20 backdrop-blur-sm flex items-center justify-center rounded-lg pointer-events-none"
      transition:fade
    >
      <div class="flex flex-col items-center gap-2">
        <span
          class="icon-[lucide--download-cloud] w-8 h-8 text-oracle-primary animate-bounce"
        ></span>
        <span
          class="text-micro font-bold text-oracle-primary tracking-widest uppercase font-header"
        >
          Drop to Archive
        </span>
      </div>
    </div>
  {/if}
</div>
