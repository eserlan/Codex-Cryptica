<script lang="ts">
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import type { Entity, GuestChatConfig } from "schema";
  import { fade } from "svelte/transition";
  import { quintOut } from "svelte/easing";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { entityEditingRegistry } from "#lib/stores/entity-editing-registry.js";
  import ResizerHandle from "./layout/ResizerHandle.svelte";

  // Sub-components
  import DetailHeader from "./entity-detail/DetailHeader.svelte";
  import DetailImage from "./entity-detail/DetailImage.svelte";
  import DetailTabs from "./entity-detail/DetailTabs.svelte";
  import DetailStatusTab from "./entity-detail/DetailStatusTab.svelte";
  import DetailConnectionsTab from "./entity-detail/DetailConnectionsTab.svelte";
  import DetailMapTab from "./entity-detail/DetailMapTab.svelte";
  import DetailChatsTab from "./entity-detail/DetailChatsTab.svelte";
  import DetailFamilyTab from "./entity-detail/DetailFamilyTab.svelte";
  import DetailStatsTab from "./entity-detail/DetailStatsTab.svelte";
  import DetailTimelineTab from "./entity-detail/DetailTimelineTab.svelte";
  import EntityNotices from "./entity-detail/EntityNotices.svelte";
  import PostImportNextActions from "./entity-detail/PostImportNextActions.svelte";
  import DetailFooter from "./entity-detail/DetailFooter.svelte";
  import InlinePreviewOverlay from "./ui/InlinePreviewOverlay.svelte";
  import EntityImageDropOverlay from "./entity-detail/EntityImageDropOverlay.svelte";
  import { createEntityImageIntakeDeps } from "./entity-detail/entity-image-intake-deps";
  import { useEntityImageIntake } from "#lib/hooks/useEntityImageIntake.svelte.js";
  import {
    createEntityDetailTabIds,
    type EntityDetailTab,
  } from "./entity-detail/detail-tabs";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import {
    layoutUIStore,
    MAX_SIDEBAR_VW,
    MIN_RIGHT_SIDEBAR_WIDTH,
  } from "#lib/stores/ui/layout-ui.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { guestVault } from "#lib/stores/guest-vault.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { postImportContextStore } from "#lib/stores/ui/post-import-context.svelte.js";
  import {
    getPostImportActions,
    type PostImportAction,
  } from "#lib/services/post-import-actions.js";

  let {
    entity: _entity,
    onClose,
    onDateClick,
  }: {
    entity: Entity | null;
    onClose: () => void;
    onDateClick?: (year: number, month: number) => void;
  } = $props();

  const tabInstanceId = $props.id();

  // We re-derive the entity from the vault store directly to ensure
  // we pick up reactive updates to its content/lore fields after
  // lazy loading from Dexie.
  let entity = $derived(_entity?.id ? vault.entities[_entity.id] : null);

  // Keep a reference to the last non-null entity for the exit transition
  let lastNonNullEntity = $state<Entity | null>(null);
  $effect(() => {
    if (entity) {
      lastNonNullEntity = entity;
    }
  });

  let activeEntity = $derived(entity || lastNonNullEntity);

  // Lazy-load content when sidebar opens or navigates
  $effect(() => {
    if (entity?.id) {
      vault.loadEntityContent(entity.id);
    }
  });

  $effect(() => {
    postImportContextStore.clearForVaultChange(vault.activeVaultId ?? null);
  });

  let isEditing = $state(false);
  // Cloud Backup holds pulled changes back from an entity while it is open here.
  $effect(() => {
    if (!isEditing || !entity?.id) return;
    return entityEditingRegistry.begin(entity.id);
  });
  let previousEntityId = $state<string | undefined>(undefined);

  // Edit State
  let editTitle = $state("");
  let editAliases = $state<string[]>([]);
  let editContent = $state("");
  let editLore = $state("");
  let editType = $state("");
  let editImage = $state("");
  let editDate = $state<Entity["date"]>();
  let editStartDate = $state<Entity["start_date"]>();
  let editEndDate = $state<Entity["end_date"]>();
  let editGuestChatConfig = $state<GuestChatConfig | undefined>(undefined);
  let isValid = $derived(true);

  const canGuestEdit = $derived.by(() => {
    if (!vault.isGuest || !entity) return false;
    // Own-character editing is a P2P live-session feature; published
    // snapshots are always read-only.
    if (guestVault.publishId) return false;
    const name = sessionModeStore.guestUsername?.trim().toLowerCase();
    if (!name) return false;
    return (
      entity.title?.toLowerCase() === name ||
      entity.aliases?.some((a: string) => a.toLowerCase() === name) ||
      entity.labels?.some((l: string) => l.toLowerCase() === name)
    );
  });

  let isDirty = $derived(
    isEditing &&
      entity != null &&
      (editTitle !== entity.title ||
        editContent !== (entity.content ?? "") ||
        editLore !== (entity.lore ?? "") ||
        editType !== entity.type ||
        editImage !== (entity.image ?? "") ||
        JSON.stringify(editAliases) !== JSON.stringify(entity.aliases ?? []) ||
        JSON.stringify(editDate) !== JSON.stringify(entity.date ?? null) ||
        JSON.stringify(editStartDate) !==
          JSON.stringify(entity.start_date ?? null) ||
        JSON.stringify(editEndDate) !==
          JSON.stringify(entity.end_date ?? null) ||
        JSON.stringify(editGuestChatConfig) !==
          JSON.stringify(
            entity.guestChatConfig ?? {
              isEnabled: false,
              contextScope: "public",
              isHostReviewable: true,
              keepMemory: true,
            },
          )),
  );

  $effect(() => {
    if (entity?.id !== previousEntityId) {
      if (isEditing && isDirty) {
        notificationStore.notify("Unsaved changes were discarded.", "info");
      }
      isEditing = false;
      previousEntityId = entity?.id;
    }
  });

  // Drop a file or web image anywhere on the panel, or paste one, to set the image.
  let panelElement = $state<HTMLElement>();
  const imageIntake = useEntityImageIntake({
    getEntity: () => entity,
    canEdit: () => !vault.isGuest,
    getRoot: () => panelElement,
    // Zen opens over the panel, so it takes pastes made with nothing focused.
    ownsUnfocusedPaste: () => !modalUIStore.showZenMode,
    onImageSet: (image, entityId) => {
      if (isEditing && entity?.id === entityId) editImage = image;
    },
    deps: createEntityImageIntakeDeps(),
  });

  let activeTab = $state<EntityDetailTab>("overview");
  let isSaving = $state(false);
  const { tabIds, panelIds } = createEntityDetailTabIds(tabInstanceId);

  const postImportContext = $derived(
    !vault.isGuest &&
      !isEditing &&
      activeEntity &&
      postImportContextStore.matches(
        activeEntity.id,
        vault.activeVaultId ?? null,
      )
      ? postImportContextStore.current
      : null,
  );

  const postImportActions = $derived(
    postImportContext && activeEntity
      ? getPostImportActions({
          sourceGeneratorType: postImportContext.sourceGeneratorType,
          entityType: activeEntity.type,
          importedCount: postImportContext.importedCount,
          aiDisabled: discoveryPolicyStore.aiDisabled,
        })
      : [],
  );

  const handlePostImportAction = (action: PostImportAction) => {
    if (!entity) return;
    postImportContextStore.dismiss();
    switch (action.kind) {
      case "open-connections":
        activeTab = "connections";
        break;
      case "create-entity":
        modalUIStore.openIntentCreateMenu();
        break;
      case "generate-related":
        modalUIStore.openGeneratorWorkflowForEntity(entity.id);
        break;
      case "view-graph":
        layoutUIStore.mainViewMode = "visualization";
        onClose();
        break;
      case "open-table":
        void goto(resolve("/(app)/table"));
        break;
      case "start-adventure":
        void goto(resolve("/(app)/adventure"));
        break;
    }
  };

  // Clear lastSelectedNodePosition whenever entity changes (or component is destroyed).
  // This prevents the next intro animation from inheriting a stale graph-node position
  // from a previous entity when the user switches entities rapidly before the outro
  // transition finishes (the cleanup effect only runs on destroy otherwise).
  $effect(() => {
    // Track entity id so this effect re-runs (and its cleanup fires) on every
    // entity change — not just on component destroy. This ensures
    // lastSelectedNodePosition is cleared before the next intro animation,
    // preventing rapid entity switching from animating from a stale node position.
    void entity?.id;
    return () => {
      layoutUIStore.setLastSelectedNodePosition(null);
    };
  });

  // ─── Action handlers ─────────────────────────────────────────────────────────
  // All mutating actions guard on the live `entity` (not the stale `activeEntity`)
  // so they cannot fire against the wrong entity during the exit animation.

  const startEditing = () => {
    if (!entity) return;
    editTitle = entity.title;
    editAliases = [...(entity.aliases || [])];
    editContent = entity.content || "";
    editLore = entity.lore || "";
    editType = entity.type;
    editImage = entity.image || "";
    editDate = entity.date;
    editStartDate = entity.start_date;
    editEndDate = entity.end_date;
    editGuestChatConfig = entity.guestChatConfig
      ? { ...entity.guestChatConfig }
      : {
          isEnabled: false,
          contextScope: "public",
          isHostReviewable: true,
          keepMemory: true,
        };
    isEditing = true;
  };

  const cancelEditing = async () => {
    if (isDirty) {
      const confirmed = await notificationStore.confirm({
        title: "Discard changes?",
        message:
          "You have unsaved edits. Discard them and revert to the saved version?",
        confirmLabel: "Discard changes",
        cancelLabel: "Keep editing",
        isDangerous: false,
      });
      if (!confirmed) return;
    }
    isEditing = false;
  };

  const guardedClose = async () => {
    if (isDirty) {
      const confirmed = await notificationStore.confirm({
        title: "Discard changes?",
        message: "You have unsaved edits. Close the panel and discard them?",
        confirmLabel: "Discard and close",
        cancelLabel: "Keep editing",
        isDangerous: false,
      });
      if (!confirmed) return;
    }
    onClose();
  };

  const saveChanges = async () => {
    if (!entity) return;
    isSaving = true;
    try {
      // Sync "chatty" label: present when guest chat is enabled, absent otherwise
      const chatEnabled = !!editGuestChatConfig?.isEnabled;
      const currentLabels = $state.snapshot(entity.labels ?? []) as string[];
      const labelsWithoutChatty = currentLabels.filter(
        (l: string) => l.toLowerCase() !== "chatty",
      );
      const syncedLabels = chatEnabled
        ? [...labelsWithoutChatty, "chatty"]
        : labelsWithoutChatty;

      await vault.updateEntity(entity.id, {
        title: editTitle,
        aliases: $state.snapshot(editAliases),
        labels: syncedLabels,
        content: editContent,
        lore: editLore,
        image: editImage,
        date: $state.snapshot(editDate),
        start_date: $state.snapshot(editStartDate),
        end_date: $state.snapshot(editEndDate),
        type: editType,
        guestChatConfig: editGuestChatConfig
          ? (() => {
              const snap = $state.snapshot(editGuestChatConfig);
              // Auto-sync ## Personality & Voice from lore into extraInstructions
              // so guests receive it via P2P without needing access to private lore.
              const personalityMatch = editLore?.match(
                /(?:^|\n)##\s+Personality\s*&\s*Voice\s*\n([\s\S]*?)(?=\n##\s+|$)/i,
              );
              const syncedPersonality =
                personalityMatch?.[1]?.trim() || undefined;
              return { ...snap, extraInstructions: syncedPersonality };
            })()
          : undefined,
      });
      isEditing = false;
    } catch (err) {
      console.error("Failed to save changes", err);
      notificationStore.notify(
        "Failed to save changes. Your latest edits were not saved.",
        "info",
      );
    } finally {
      isSaving = false;
    }
  };

  const handleDelete = async () => {
    if (!entity) return;
    const confirmed = await notificationStore.confirm({
      title: "Delete Entity",
      message: `Are you sure you want to permanently delete "${entity.title}"? This action cannot be undone.`,
      confirmLabel: "Delete permanently",
      cancelLabel: "Keep entity",
      isDangerous: true,
    });

    if (confirmed) {
      try {
        await vault.deleteEntity(entity.id);
        onClose();
      } catch (err: any) {
        console.error("Failed to delete entity", err);
        notificationStore.notify(`Error: ${err.message}`, "error");
      }
    }
  };

  let isDraftActioning = $state(false);

  const handleApproveDraft = async () => {
    if (!entity || isDraftActioning || vault.isGuest) return;
    isDraftActioning = true;
    try {
      await vault.updateEntity(entity.id, { status: "active" });
    } catch (err: any) {
      notificationStore.notify(`Error: ${err.message}`, "error");
    } finally {
      isDraftActioning = false;
    }
  };

  const handleRejectDraft = async () => {
    if (!entity || isDraftActioning || vault.isGuest) return;
    isDraftActioning = true;
    try {
      await vault.deleteEntity(entity.id);
      onClose();
    } catch (err: any) {
      notificationStore.notify(`Error: ${err.message}`, "error");
    } finally {
      isDraftActioning = false;
    }
  };

  function expandFrom(node: HTMLElement) {
    const isMobile = layoutUIStore.isMobile;
    const pos = layoutUIStore.lastSelectedNodePosition;

    if (isMobile) {
      node.style.transformOrigin = "bottom center";
      return {
        duration: 550,
        easing: quintOut,
        css: (t: number) => {
          const y = (1 - t) * 100;
          return `transform: translateY(${y}%); opacity: ${t};`;
        },
      };
    }

    if (pos) {
      // Compute transform-origin relative to the panel's own bounding box
      const rect = node.getBoundingClientRect();
      const originX = pos.x - rect.left;
      const originY = pos.y - rect.top;
      node.style.transformOrigin = `${originX}px ${originY}px`;

      return {
        duration: 600,
        easing: quintOut,
        css: (t: number) => {
          const scale = 0.7 + 0.3 * t;
          return `transform: scale(${scale}); opacity: ${t};`;
        },
      };
    }

    // Fallback: slide from right
    node.style.transformOrigin = "right center";
    return {
      duration: 550,
      easing: quintOut,
      css: (t: number) => {
        return `transform: translateX(${(1 - t) * 100}%); opacity: ${Math.min(t * 1.5, 1)};`;
      },
    };
  }
</script>

{#if entity && activeEntity}
  <aside
    bind:this={panelElement}
    transition:expandFrom
    ondragenter={imageIntake.handleDragEnter}
    ondragover={imageIntake.handleDragOver}
    ondragleave={imageIntake.handleDragLeave}
    ondrop={imageIntake.handleDrop}
    class="pointer-events-auto flex flex-col border-l border-theme-border bg-theme-surface shadow-2xl font-body absolute right-0 top-0 bottom-0 max-md:top-auto max-md:h-[calc(100%-60px)] z-50 overflow-hidden"
    style:width={layoutUIStore.isMobile
      ? "100%"
      : `${layoutUIStore.rightSidebarWidth}px`}
    style:background-color="var(--theme-panel-fill)"
    style:background-image="var(--bg-theme-surface)"
    style:background-size="cover"
    data-testid="entity-detail-panel"
  >
    {#if !layoutUIStore.isMobile}
      <ResizerHandle
        side="right"
        minWidth={MIN_RIGHT_SIDEBAR_WIDTH}
        maxWidthVW={MAX_SIDEBAR_VW}
        currentWidth={layoutUIStore.rightSidebarWidth}
        onResize={(w) => layoutUIStore.setRightSidebarWidth(w)}
      />
    {/if}

    <div class="absolute inset-0 flex flex-col min-h-0 min-w-0">
      <DetailHeader
        entity={activeEntity}
        {isEditing}
        bind:editTitle
        bind:editAliases
        onClose={guardedClose}
        onStartEdit={startEditing}
        onDelete={handleDelete}
        {canGuestEdit}
      />

      <div
        class="flex-1 min-h-0 overflow-y-auto custom-scrollbar bg-theme-bg overscroll-contain"
        style:background-color="var(--theme-panel-muted)"
        style="background-image: var(--bg-texture-overlay); backdrop-filter: var(--theme-card-backdrop, none); touch-action: pan-y; display: grid; grid-template-columns: 1fr; grid-template-rows: 1fr;"
      >
        {#key activeEntity.id}
          <div
            in:fade={{ duration: 150, delay: 150 }}
            out:fade={{ duration: 150 }}
            class="col-start-1 row-start-1 flex flex-col w-full min-w-0 min-h-full"
          >
            <EntityNotices isDemoMode={sessionModeStore.isDemoMode} />
            {#if postImportContext && postImportActions.length > 0}
              <PostImportNextActions
                actions={postImportActions}
                importedCount={postImportContext.importedCount}
                isFirstRunVault={postImportContext.isFirstRunVault}
                onAction={handlePostImportAction}
                onDismiss={() => postImportContextStore.dismiss()}
              />
            {/if}
            {#if activeEntity.status === "draft" && !vault.isGuest}
              <div
                class="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2"
              >
                <span
                  class="text-nano font-bold tracking-widest text-amber-500 uppercase"
                >
                  Draft Pending Review
                </span>
                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    onclick={handleApproveDraft}
                    disabled={isDraftActioning}
                    title="Approve draft"
                    aria-label="Approve draft"
                    class="flex items-center gap-1 rounded px-2 py-1 text-nano font-bold uppercase tracking-widest text-emerald-500 transition hover:bg-emerald-500/10 disabled:opacity-50"
                  >
                    <span
                      aria-hidden="true"
                      class="icon-[lucide--check] h-3 w-3"
                    ></span>
                    Approve
                  </button>
                  <button
                    type="button"
                    onclick={handleRejectDraft}
                    disabled={isDraftActioning}
                    title="Reject draft"
                    aria-label="Reject draft"
                    class="flex items-center gap-1 rounded px-2 py-1 text-nano font-bold uppercase tracking-widest text-red-500 transition hover:bg-red-500/10 disabled:opacity-50"
                  >
                    <span
                      aria-hidden="true"
                      class="icon-[lucide--trash-2] h-3 w-3"
                    ></span>
                    Reject
                  </button>
                </div>
              </div>
            {/if}
            <div
              style:background-image="var(--bg-texture-overlay)"
              class="bg-theme-surface shrink-0"
              style:background-color="var(--theme-panel-fill)"
            >
              {#if isEditing || !activeEntity.content?.trim()}
                <DetailImage entity={activeEntity} {isEditing} bind:editImage />
              {/if}

              <DetailTabs
                entity={activeEntity}
                bind:activeTab
                {isEditing}
                bind:editType
                idPrefix={tabInstanceId}
                {onDateClick}
              />
            </div>

            <div class="px-4 pb-4 pt-2 md:px-6 md:pb-6 md:pt-2">
              <div
                role="tabpanel"
                id={panelIds.overview}
                aria-labelledby={tabIds.overview}
                hidden={activeTab !== "overview"}
              >
                {#if activeTab === "overview"}
                  <DetailStatusTab
                    entity={activeEntity}
                    {isEditing}
                    {editType}
                    bind:editContent
                    bind:editLore
                    bind:editStartDate
                    bind:editEndDate
                    onPrimaryImageChange={(nextImage, entityId) => {
                      if (isEditing && activeEntity.id === entityId) {
                        editImage = nextImage;
                      }
                    }}
                  />
                {/if}
              </div>
              <div
                role="tabpanel"
                id={panelIds.connections}
                aria-labelledby={tabIds.connections}
                hidden={activeTab !== "connections"}
              >
                {#if activeTab === "connections"}
                  <DetailConnectionsTab entity={activeEntity} />
                {/if}
              </div>
              <div
                role="tabpanel"
                id={panelIds.map}
                aria-labelledby={tabIds.map}
                hidden={activeTab !== "map"}
              >
                {#if activeTab === "map"}
                  <DetailMapTab entity={activeEntity} />
                {/if}
              </div>

              <div
                role="tabpanel"
                id={panelIds.chats}
                aria-labelledby={tabIds.chats}
                hidden={activeTab !== "chats" ||
                  activeEntity.type !== "character"}
              >
                {#if activeTab === "chats" && activeEntity.type === "character"}
                  <DetailChatsTab
                    entity={activeEntity}
                    {isEditing}
                    {editContent}
                    bind:editLore
                    bind:editGuestChatConfig
                  />
                {/if}
              </div>

              <div
                role="tabpanel"
                id={panelIds.family}
                aria-labelledby={tabIds.family}
                hidden={activeTab !== "family" ||
                  activeEntity.type !== "character"}
              >
                {#if activeTab === "family" && activeEntity.type === "character"}
                  <DetailFamilyTab entity={activeEntity} />
                {/if}
              </div>

              <div
                role="tabpanel"
                id={panelIds.stats}
                aria-labelledby={tabIds.stats}
                hidden={activeTab !== "stats"}
              >
                {#if activeTab === "stats"}
                  <DetailStatsTab entity={activeEntity} />
                {/if}
              </div>

              <div
                role="tabpanel"
                id={panelIds.timeline}
                aria-labelledby={tabIds.timeline}
                hidden={activeTab !== "timeline"}
              >
                {#if activeTab === "timeline"}
                  <DetailTimelineTab entity={activeEntity} />
                {/if}
              </div>
            </div>
          </div>
        {/key}
      </div>

      {#if isEditing}
        <DetailFooter
          {isSaving}
          {isDirty}
          {isValid}
          onCancel={cancelEditing}
          onSave={saveChanges}
        />
      {/if}

      <InlinePreviewOverlay />
    </div>

    <EntityImageDropOverlay
      isDraggingOver={imageIntake.isDraggingOver}
      isSaving={imageIntake.isSaving}
      title={activeEntity.title}
    />
  </aside>
{/if}

<style>
  .custom-scrollbar::-webkit-scrollbar {
    width: 4px;
  }
  .custom-scrollbar::-webkit-scrollbar-track {
    background: var(--theme-panel-muted);
  }
  .custom-scrollbar::-webkit-scrollbar-thumb {
    background: var(--theme-selected-border);
    border-radius: 2px;
  }
</style>
