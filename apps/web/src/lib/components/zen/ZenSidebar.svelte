<script lang="ts">
  import { vault } from "#lib/stores/vault.svelte.js";
  import { oracle } from "#lib/stores/oracle.svelte.js";
  import { guestChatStore } from "#lib/stores/guest-chat.svelte.js";
  import LabelBadge from "#lib/components/labels/LabelBadge.svelte";
  import { isLabelFilterActive } from "#lib/components/labels/label-filter-action.js";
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

  import { saveEntityImageFromInput } from "#lib/components/entity-detail/entity-image-file.js";
  import { isPortraitEntity } from "#lib/services/portraits/vault-portrait-snapshot.js";

  let {
    entity,
    editState = $bindable(),
    resolvedImageUrl,
    onShowLightbox,
    onNavigate,
    onDelete,
    isPopout = false,
    activeLabels,
    onFilterLabel,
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
    activeLabels?: ReadonlySet<string>;
    onFilterLabel?: (label: string, event: MouseEvent) => void;
  } = $props();

  let fileInput = $state<HTMLInputElement | null>(null);
  let imageUploadError = $state("");
  // On phones a picture is framed at its own shape: landscape runs edge to
  // edge, anything taller stops at half the screen so the text stays in view.
  // Kept with its source, so a new picture never borrows the last one's shape.
  const LANDSCAPE_RATIO = 1.1;
  let artwork = $state({ src: "", ratio: 0 });
  const artworkRatio = $derived(
    artwork.src === resolvedImageUrl ? artwork.ratio : 0,
  );
  const isLandscape = $derived(artworkRatio >= LANDSCAPE_RATIO);
  // On phones the label field and suggestions stay folded, so the text is on
  // the first screen. Kept per entry: opening another one folds them again.
  let labelToolsFor = $state<string | null>(null);
  const labelToolsOpen = $derived(!!entity && labelToolsFor === entity.id);

  async function handleFileInputChange(event: Event) {
    if (!entity) return;
    const result = await saveEntityImageFromInput(
      entity.id,
      event.currentTarget as HTMLInputElement,
    );
    if (result) imageUploadError = result.ok ? "" : result.error;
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
    ...(entity && isPortraitEntity(entity)
      ? [
          {
            id: "pick-portrait",
            tone: "default" as const,
            label: "Pick portrait",
            icon: "icon-[lucide--images]",
            testId: "zen-pick-portrait-button",
            run: async () => {
              if (entity) modalUIStore.openPortraitPicker(entity);
            },
          },
        ]
      : []),
    {
      id: "choose-silhouette",
      tone: "default",
      label: "Choose artwork",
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

{#snippet imageMenu(iconOnlyOnPhone = false)}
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
      iconOnlyOnPhone,
    }}
  />
{/snippet}

<div
  style="background-image: var(--bg-texture-overlay)"
  class="w-full border-b md:border-b-0 md:w-80 lg:w-96 md:border-r border-theme-border px-4 py-2 md:p-5 md:overflow-y-auto custom-scrollbar bg-theme-surface shrink-0"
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
  <div class="mb-2 md:mb-4 space-y-4">
    {#if !editState.isEditing}
      <div class="space-y-2">
        {#if entity?.labels?.length || !vault.isGuest}
          <div class="space-y-1">
            {#if entity?.labels?.length || !vault.isGuest}
              <div
                class={[
                  "flex flex-wrap items-center gap-1.5",
                  !entity?.labels?.length && "md:hidden",
                ]}
              >
                {#each entity?.labels ?? [] as label}
                  <LabelBadge
                    {label}
                    removable={!vault.isGuest}
                    active={isLabelFilterActive(activeLabels, label)}
                    activeCount={activeLabels?.size ?? 0}
                    onFilter={onFilterLabel}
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
                {#if !vault.isGuest}
                  <button
                    type="button"
                    onclick={() =>
                      (labelToolsFor = labelToolsOpen
                        ? null
                        : (entity?.id ?? null))}
                    aria-expanded={labelToolsOpen}
                    aria-controls="zen-label-tools"
                    class="touch-target inline-flex items-center gap-1.5 px-2 text-xs font-bold text-theme-text focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none md:hidden"
                    data-testid="zen-label-tools-toggle"
                  >
                    <span
                      aria-hidden="true"
                      class="{labelToolsOpen
                        ? 'icon-[lucide--chevron-up]'
                        : 'icon-[lucide--plus]'} h-3.5 w-3.5"
                    ></span>
                    {labelToolsOpen ? "Done" : "Add label"}
                  </button>
                {/if}
              </div>
            {/if}
            {#if !vault.isGuest}
              <div
                id="zen-label-tools"
                class={["space-y-1", !labelToolsOpen && "max-md:hidden"]}
                data-testid="zen-label-tools"
              >
                <LabelInput
                  entityId={entity?.id || ""}
                  ariaLabel="Quick add label"
                />
                <EntityLabelSuggestions entityId={entity?.id || ""} />
              </div>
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
  <div class="relative md:mb-4 rounded-lg">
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
      <div
        class={[
          "relative",
          isLandscape ? "max-md:-mx-4" : "mx-auto w-full md:max-w-none",
          !isLandscape &&
            (artworkRatio ? "max-w-(--artwork-width)" : "max-w-64"),
        ]}
        style:--artwork-ratio={artworkRatio || undefined}
        style:--artwork-width={artworkRatio
          ? `calc(50svh * ${artworkRatio})`
          : undefined}
        data-testid="zen-artwork"
      >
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
          class={[
            "w-full aspect-square rounded-lg border border-theme-border overflow-hidden relative group cursor-pointer hover:border-theme-primary transition block shadow-lg bg-theme-bg/50 focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none disabled:cursor-wait",
            artworkRatio && "max-md:aspect-(--artwork-ratio)",
            isLandscape &&
              "max-md:rounded-none max-md:border-0 max-md:shadow-none max-md:focus-visible:ring-inset",
          ]}
          aria-label="View full size image"
        >
          <PortraitImage
            src={resolvedImageUrl}
            alt={entity.title}
            onRatio={(src, ratio) => (artwork = { src, ratio })}
          />
          <div
            class="absolute bottom-2 right-2 bg-theme-bg/70 text-theme-text text-xs font-header tracking-widest uppercase px-2 py-0.5 rounded opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition"
          >
            Zoom
          </div>
        </button>
        {#if !vault.isGuest}
          <div
            class="absolute right-[max(0.5rem,env(safe-area-inset-right))] top-2"
          >
            {@render imageMenu(true)}
          </div>
        {/if}
      </div>
    {:else if !vault.isGuest}
      <NoImageRow
        {entity}
        label={entity?.silhouette || entity?.illustrationId
          ? "Chosen artwork"
          : "Automatic artwork"}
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
