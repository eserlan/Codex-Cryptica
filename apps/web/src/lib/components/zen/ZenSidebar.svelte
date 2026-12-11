<script lang="ts">
  import { vault } from "#lib/stores/vault.svelte.js";
  import { oracle } from "#lib/stores/oracle.svelte.js";
  import { guestChatStore } from "#lib/stores/guest-chat.svelte.js";
  import LabelBadge from "#lib/components/labels/LabelBadge.svelte";
  import LabelInput from "#lib/components/labels/LabelInput.svelte";
  import EntityLabelSuggestions from "#lib/components/labels/EntityLabelSuggestions.svelte";
  import ZenConnections from "./ZenConnections.svelte";
  import EntityActionMenu from "#lib/components/entity-detail/EntityActionMenu.svelte";
  import type { EntityAction } from "#lib/components/entity-detail/entity-actions.svelte.js";
  import PortraitImage from "#lib/components/entity-detail/PortraitImage.svelte";
  import NoImageRow from "#lib/components/entity-detail/NoImageRow.svelte";
  import { revisionService } from "#lib/services/RevisionService.svelte.js";
  import { isEntityVisible, composeImagePrompt, type Entity } from "schema";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

  import { debugStore } from "#lib/stores/debug.svelte.js";

  let {
    entity,
    editState = $bindable(),
    resolvedImageUrl,
    onShowLightbox,
    onNavigate,
    onDelete,
    isPopout = false,
  }: {
    entity: Entity | null;
    editState: any;
    resolvedImageUrl: string;
    onShowLightbox: (
      rect?: { x: number; y: number; width: number; height: number } | null,
    ) => void;
    onNavigate: (id: string) => void;
    onDelete: () => Promise<void>;
    isPopout?: boolean;
  } = $props();

  let isDraggingOver = $state(false);
  let fileInput = $state<HTMLInputElement | null>(null);
  let imageUploadError = $state("");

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
      } catch (err) {
        debugStore.error("[ZenSidebar] Failed to save Oracle image:", err);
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
      // Selecting the same image again should still trigger a new upload.
      input.value = "";
    }
  };

  async function handleImageFile(file: File) {
    if (!entity || !file) return;
    if (!file.type.startsWith("image/")) {
      imageUploadError = "Choose an image file to upload.";
      notificationStore.notify(imageUploadError, "error");
      return;
    }

    try {
      const { image, thumbnail } = await vault.saveImageToVault(
        file,
        entity.id,
      );
      await vault.updateEntity(entity.id, { image, thumbnail });
      imageUploadError = "";
    } catch (err) {
      debugStore.error("[ZenSidebar] Failed to save external file:", err);
      imageUploadError = "Failed to save image. Please try again.";
      notificationStore.notify(imageUploadError, "error");
    }
  }

  // See DetailImage: preview of the direction wrapped around the AI-written
  // subject, with the entity title standing in for that subject.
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

  // Check if this entity is visible in guest/shared mode
  const isVisible = $derived.by(() => {
    if (!entity) return false;
    if (!vault.isGuest) return true;
    return isEntityVisible(entity, {
      sharedMode: vault.isGuest,
      defaultVisibility: vault.defaultVisibility,
    });
  });

  const isVisualizing = $derived(oracle.isVisualizingEntity(entity?.id));

  const copyImagePrompt = async () => {
    await navigator.clipboard.writeText(artDirectionPrompt);
    notificationStore.notify("Copied image prompt to clipboard", "success");
  };

  // With AI on, draw (or write a prompt); with it off, only offer to copy the
  // prompt, and only while there is no picture yet.
  const promptActions = (): EntityAction[] => {
    if (!entity) return [];
    const { id, title, image } = entity;
    if (discoveryPolicyStore.aiDisabled) {
      return image
        ? []
        : [
            {
              id: "copy-image-prompt",
              tone: "default",
              testId: "zen-copy-image-prompt",
              label: "Copy image prompt",
              icon: "icon-[lucide--copy]",
              run: copyImagePrompt,
            },
          ];
    }
    return [
      {
        id: "draw-image",
        tone: "default",
        testId: "zen-draw-image",
        label: oracle.apiKey ? "Draw visual" : "Generate image prompt",
        ariaLabel: oracle.apiKey
          ? `Draw visualization for ${title}`
          : `Generate image prompt for ${title}`,
        icon: "icon-[lucide--palette]",
        disabled: isVisualizing,
        run: async () => {
          await oracle.drawEntity(id);
        },
      },
    ];
  };

  // Zen is the whole entity view on a phone, so the silhouette picker has to be
  // reachable here too, not only in the desktop detail panel's image block.
  const imageActions = $derived<EntityAction[]>([
    {
      id: "upload-image",
      tone: "default",
      testId: "zen-upload-image",
      label: entity?.image ? "Replace image" : "Choose image",
      icon: "icon-[lucide--upload]",
      run: async () => fileInput?.click(),
    },
    {
      id: "choose-silhouette",
      tone: "default",
      label: "Choose silhouette",
      icon: "icon-[lucide--user]",
      disabled: !entity,
      testId: "zen-silhouette-button",
      run: async () => {
        if (entity) modalUIStore.openSilhouettePicker(entity);
      },
    },
    ...promptActions(),
  ]);
</script>

{#snippet imageMenu()}
  <EntityActionMenu
    items={imageActions}
    trigger={{
      label: isVisualizing
        ? oracle.activeStyleTitle
          ? `Style: ${oracle.activeStyleTitle}`
          : "Visualizing..."
        : "Edit image",
      icon: "icon-[lucide--pencil]",
      menuLabel: "Image actions",
      testId: "zen-image-menu",
      busy: isVisualizing,
    }}
  />
{/snippet}

<div
  style="background-image: var(--bg-texture-overlay)"
  class="w-full border-b md:border-b-0 md:w-80 lg:w-96 md:border-r border-theme-border p-4 md:p-5 md:overflow-y-auto custom-scrollbar bg-theme-surface shrink-0"
  data-testid="zen-sidebar"
>
  <!-- Guest Character Chat -->
  {#if vault.isGuest && entity?.type === "character" && entity?.guestChatConfig?.isEnabled && entity.guestChatConfig.extraInstructions?.trim()}
    <div class="mb-6">
      <button
        type="button"
        onclick={() => guestChatStore.openChat(entity.id, entity.title)}
        class="w-full text-center py-2.5 bg-theme-primary text-theme-bg font-bold tracking-widest uppercase text-xs rounded-xl hover:bg-theme-secondary transition flex items-center justify-center gap-2 shadow-[0_0_15px_rgba(var(--color-theme-primary-rgb),0.15)] cursor-pointer"
        data-testid="zen-sidebar-guest-chat-button"
      >
        <span aria-hidden="true" class="icon-[lucide--messages-square] w-4 h-4"
        ></span>
        Chat with {entity.title}
      </button>
    </div>
  {/if}

  <!-- Labels -->
  <div class="mb-4 space-y-4">
    {#if !editState.isEditing}
      <div class="space-y-2">
        {#if entity?.labels?.length || !vault.isGuest}
          <div class="space-y-1">
            {#if entity?.labels?.length}
              <div class="flex flex-wrap gap-1.5">
                {#each entity.labels as label}
                  <LabelBadge
                    {label}
                    removable={!vault.isGuest}
                    onRemove={() => {
                      if (entity) {
                        vault.removeLabel(entity.id, label).catch((err) => {
                          console.error(
                            `[ZenSidebar] Failed to remove label: ${err}`,
                          );
                        });
                      }
                    }}
                  />
                {/each}
              </div>
            {/if}
            {#if !vault.isGuest}
              <LabelInput
                entityId={entity?.id || ""}
                ariaLabel="Quick add label"
              />
              <EntityLabelSuggestions entityId={entity?.id || ""} />
            {/if}
          </div>
        {/if}

        {#if entity?.aliases?.length}
          <div class="flex flex-wrap gap-1.5">
            {#each entity.aliases as alias}
              <div
                class="px-2 py-0.5 rounded bg-theme-primary/5 border border-theme-primary/10 text-micro font-bold text-theme-secondary uppercase tracking-wider"
              >
                {alias}
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {:else if !vault.isGuest}
      <div class="space-y-4">
        <div class="space-y-1">
          <label
            class="block text-micro tracking-widest uppercase font-header text-theme-secondary font-bold"
            for="zen-labels"
          >
            Labels
          </label>
          <LabelInput entityId={entity?.id || ""} ariaLabel="Labels" />
        </div>
      </div>
    {/if}
  </div>

  <!-- Image -->
  <div
    class="relative mb-4 {isDraggingOver
      ? 'ring-2 ring-oracle-primary ring-offset-4 ring-offset-black bg-oracle-primary/10'
      : ''} transition-all rounded-lg"
    ondragover={handleDragOver}
    ondragleave={handleDragLeave}
    ondrop={handleDrop}
    role="region"
    aria-label="Image drop zone"
  >
    {#if !editState.isEditing && !vault.isGuest}
      <input
        bind:this={fileInput}
        type="file"
        accept="image/*"
        class="sr-only"
        onchange={handleFileInputChange}
        aria-hidden="true"
        tabindex="-1"
      />
    {/if}

    {#if !isVisible && vault.isGuest}
      <div
        class="w-full py-2 rounded-lg border border-dashed border-theme-border flex items-center justify-center gap-2 text-theme-text bg-theme-primary/5"
      >
        <span aria-hidden="true" class="icon-[lucide--lock] w-4 h-4 opacity-30"
        ></span>
        <span
          class="text-xs font-bold uppercase font-header tracking-widest opacity-40"
        >
          Hidden
        </span>
      </div>
    {:else if editState.isEditing}
      <div class="mb-4">
        <label
          class="block text-xs tracking-widest uppercase font-header text-theme-secondary font-bold mb-1"
          for="zen-entity-image-url"
        >
          IMAGE URL
        </label>
        <input
          id="zen-entity-image-url"
          type="text"
          bind:value={editState.image}
          class="bg-theme-bg border border-theme-border text-theme-text px-2 py-1.5 text-xs focus:outline-none focus:border-theme-primary w-full placeholder-theme-muted rounded"
          placeholder="https://..."
        />
      </div>
    {:else if entity?.image}
      <div class="relative mx-auto w-full max-w-64 md:max-w-none">
        <button
          type="button"
          disabled={!resolvedImageUrl}
          onclick={(e) => {
            if (!resolvedImageUrl) return;
            const rect = e.currentTarget.getBoundingClientRect();
            onShowLightbox({
              x: rect.left,
              y: rect.top,
              width: rect.width,
              height: rect.height,
            });
          }}
          class="w-full aspect-square rounded-lg border border-theme-border overflow-hidden relative group cursor-pointer hover:border-theme-primary transition block shadow-lg bg-theme-bg/50 focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none disabled:cursor-wait"
          aria-label="View full size image"
        >
          <PortraitImage src={resolvedImageUrl} alt={entity.title} />
          <div
            class="absolute bottom-2 right-2 bg-theme-bg/70 text-theme-text text-xs font-header tracking-widest uppercase px-2 py-0.5 rounded opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition"
          >
            Zoom
          </div>
        </button>
        {#if !vault.isGuest}
          <div class="absolute right-2 top-2">{@render imageMenu()}</div>
        {/if}
      </div>
    {:else if !vault.isGuest}
      <NoImageRow
        {entity}
        label={entity?.silhouette ? "Custom silhouette" : "No image"}
        testId="zen-silhouette-placeholder"
      >
        {@render imageMenu()}
        {#if isVisualizing || revisionService.isRevising}
          <div
            class="absolute inset-0 bg-theme-bg/75 backdrop-blur-[2px] flex items-center justify-center gap-3 border border-theme-primary/20"
          >
            <span
              class="icon-[lucide--loader-2] w-5 h-5 animate-spin text-theme-primary"
              aria-hidden="true"
            ></span>
            <div
              class="text-micro font-bold uppercase tracking-[0.2em] font-header text-theme-text text-center"
              aria-live="polite"
            >
              {#if isVisualizing}
                {#if oracle.activeStyleTitle}
                  Visualizing in {oracle.activeStyleTitle}
                {:else}
                  Building Visual
                {/if}
              {:else}
                Expanding Lore
              {/if}
            </div>
          </div>
        {/if}
      </NoImageRow>
    {/if}

    {#if imageUploadError && !editState.isEditing && !vault.isGuest}
      <p
        id="zen-image-upload-error"
        class="mt-2 text-xs text-theme-text"
        role="alert"
      >
        {imageUploadError}
      </p>
    {/if}
  </div>

  <!-- Sidebar Content -->
  <div class="block space-y-4" data-testid="zen-sidebar-content">
    <ZenConnections
      {entity}
      {isPopout}
      {onNavigate}
      class="hidden md:block md:border-t-0 md:pt-0"
    />

    {#if editState.isEditing && !vault.isGuest}
      <div class="hidden md:block mt-6 pt-6 border-t border-theme-border">
        <button
          type="button"
          onclick={onDelete}
          class="w-full border border-red-900/30 text-red-800 hover:text-red-500 hover:border-red-600 hover:bg-red-950/30 text-xs font-bold px-4 py-2 rounded tracking-widest transition flex items-center justify-center gap-2"
        >
          <span aria-hidden="true" class="icon-[lucide--trash-2] w-3 h-3"
          ></span>
          DELETE ENTITY
        </button>
      </div>
    {/if}
  </div>
</div>
