<script lang="ts">
  /* eslint-disable svelte/no-useless-mustaches -- Class expressions retain inline ui-check-ignore notes for preserved colours (#5525). */
  import { onDestroy } from "svelte";
  import PhoneTopBar from "#lib/components/layout/PhoneTopBar.svelte";
  import {
    PhoneChrome,
    providePhoneChrome,
  } from "#lib/stores/ui/phone-chrome.svelte.js";
  import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { clipboardService } from "#lib/services/ClipboardService.js";
  import { createEditState } from "#lib/hooks/useEditState.svelte.js";
  import { createZenModeActions } from "#lib/hooks/useZenModeActions.svelte.js";
  import ZenHeader from "./ZenHeader.svelte";
  import EntityNotices from "#lib/components/entity-detail/EntityNotices.svelte";
  import { entityDetailTabLabels } from "#lib/components/entity-detail/detail-tab-labels.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import ZenSidebar from "./ZenSidebar.svelte";
  import ZenContent from "./ZenContent.svelte";
  import {
    readSidebarCollapsed,
    writeSidebarCollapsed,
  } from "./zen-sidebar-preference";
  import DetailConnectionsTab from "#lib/components/entity-detail/DetailConnectionsTab.svelte";
  import DetailMapTab from "#lib/components/entity-detail/DetailMapTab.svelte";
  import DetailChatsTab from "#lib/components/entity-detail/DetailChatsTab.svelte";
  import DetailFamilyTab from "#lib/components/entity-detail/DetailFamilyTab.svelte";
  import DetailTimelineTab from "#lib/components/entity-detail/DetailTimelineTab.svelte";
  import DetailStatsTab from "#lib/components/entity-detail/DetailStatsTab.svelte";
  import InlinePreviewOverlay from "#lib/components/ui/InlinePreviewOverlay.svelte";
  import { persistZenPopoutPayload } from "#lib/utils/zen-popout.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { explorerUIStore } from "#lib/stores/ui/explorer-ui.svelte.js";
  import { applyEntityLabelFilter } from "#lib/components/labels/label-filter-action.js";
  import { focusEntity } from "#lib/stores/ui/navigation.js";
  import EntityImageDropOverlay from "#lib/components/entity-detail/EntityImageDropOverlay.svelte";
  import { createEntityImageIntakeDeps } from "#lib/components/entity-detail/entity-image-intake-deps";
  import { useEntityImageIntake } from "#lib/hooks/useEntityImageIntake.svelte.js";

  let {
    entityId,
    onClose,
    onPopOut,
    isPopout = false,
    canFilterLabels = false,
    notifyOnFilterLabel = false,
    class: className = "",
  }: {
    entityId: string;
    onClose: () => void;
    onPopOut?: () => void;
    isPopout?: boolean;
    canFilterLabels?: boolean;
    notifyOnFilterLabel?: boolean;
    class?: string;
  } = $props();

  const canApplyLabelFilter = $derived(canFilterLabels && !isPopout);
  const handleFilterLabel = (label: string, event: MouseEvent) => {
    const result = applyEntityLabelFilter(label, event);
    if (result.applied && notifyOnFilterLabel) {
      notificationStore.notify(
        result.active
          ? `Filtering by #${result.label}`
          : `Cleared #${result.label} filter`,
        "info",
      );
    }
  };

  let entity = $derived(vault.entities[entityId] || null);

  // Lazy-load content when Zen Mode is opened or navigated
  $effect(() => {
    if (entityId) {
      vault.loadEntityContent(entityId);
    }
  });

  // Logic & State Hooks
  let editState = $state(createEditState(null));
  let copyResetTimeout: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => {
    editState.dispose();
    if (copyResetTimeout !== undefined) clearTimeout(copyResetTimeout);
  });
  const actions = createZenModeActions(() => editState);

  let isEditing = $derived(editState.isEditing);
  let isSaving = $derived(actions.isSaving);

  // On a phone the title and tabs fold away while reading. Not while editing:
  // Save and Cancel live up there.
  const phoneChrome = providePhoneChrome(
    new PhoneChrome({ isPhone: () => layoutUIStore.isMobile && !isEditing }),
  );
  $effect(() => {
    void [entityId, activeTab, isEditing];
    phoneChrome.show();
  });

  // Keep the guest popout payload fresh
  $effect(() => {
    if (!entity || !vault.isGuest) return;
    persistZenPopoutPayload(vault.activeVaultId ?? "guest", entity, true);
  });

  let sidebarCollapsed = $state(readSidebarCollapsed());
  const toggleSidebar = () => {
    sidebarCollapsed = !sidebarCollapsed;
    writeSidebarCollapsed(sidebarCollapsed);
  };

  // Collapsing the sidebar is a desktop choice: on phones it holds the labels
  // and portrait, and there is no toggle to bring them back.
  let isMobileViewport = $state(false);
  $effect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(max-width: 767px)");
    isMobileViewport = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      isMobileViewport = e.matches;
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  });

  let activeTab = $derived(modalUIStore.zenModeActiveTab);
  let scrollContainer = $state<HTMLDivElement>();
  let mobileScroller = $state<HTMLDivElement>();
  let tabOverview = $state<HTMLButtonElement>();
  let tabConnections = $state<HTMLButtonElement>();
  let tabMap = $state<HTMLButtonElement>();
  let tabChats = $state<HTMLButtonElement>();
  let tabFamily = $state<HTMLButtonElement>();
  let tabTimeline = $state<HTMLButtonElement>();
  let tabStats = $state<HTMLButtonElement>();

  let resolvedImageUrl = $state("");
  let isCopied = $state(false);

  // Drop a file or web image anywhere on the view, or paste one, to set the image.
  let rootElement = $state<HTMLDivElement>();
  const imageIntake = useEntityImageIntake({
    getEntity: () => entity,
    canEdit: () => !vault.isGuest,
    getRoot: () => rootElement,
    ownsUnfocusedPaste: () => true,
    onImageSet: (image, entityId) => {
      if (editState.isEditing && entity?.id === entityId) {
        editState.image = image;
      }
    },
    deps: createEntityImageIntakeDeps(),
  });

  $effect(() => {
    let isStale = false;
    const imagePath = entity?.image;
    const thumbnailPath = entity?.thumbnail;

    const resolveImage = async () => {
      let url = "";
      if (imagePath) {
        url = await vault.resolveImageUrl(imagePath);
      }
      if (!url && thumbnailPath) {
        url = await vault.resolveImageUrl(thumbnailPath);
      }
      if (!isStale) {
        resolvedImageUrl = url;
      }
    };

    resolveImage();

    return () => {
      isStale = true;
    };
  });

  const handleCopy = async () => {
    if (!entity) return;
    const success = await clipboardService.copyEntity(entity, resolvedImageUrl);
    if (success) {
      isCopied = true;
      if (copyResetTimeout !== undefined) clearTimeout(copyResetTimeout);
      copyResetTimeout = setTimeout(() => (isCopied = false), 2000);
    }
  };

  const startEditing = () => {
    if (entity) editState.start(entity);
  };

  const cancelEditing = () => {
    editState.cancel();
  };

  const saveChanges = async () => {
    if (entity) await actions.saveChanges(entity.id);
  };

  const handlePopOutClick = async () => {
    await actions.handlePopOut(entityId);
  };

  const handleDelete = async () => {
    if (entity) {
      await actions.handleDelete(entity, () => {
        onClose();
      });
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

  const navigateTo = async (id: string) => {
    if (editState.isEditing) {
      if (
        !(await notificationStore.confirm({
          title: "Unsaved Changes",
          message: "Discard unsaved changes to navigate?",
          confirmLabel: "Discard",
          isDangerous: true,
        }))
      )
        return;
      editState.cancel();
    }

    // Check if we are in modal mode or embedded mode
    if (modalUIStore.showZenMode) {
      modalUIStore.zenModeEntityId = id;
    } else {
      focusEntity(id);
    }
  };

  const visibleZenTabs = $derived.by(() => {
    const list: (
      | "overview"
      | "connections"
      | "map"
      | "chats"
      | "family"
      | "timeline"
      | "stats"
    )[] = ["overview", "connections"];
    if (!vault.isGuest) {
      list.push("map");
    }
    if (entity?.type === "character") {
      list.push("chats");
      list.push("family");
    }
    list.push("stats");
    list.push("timeline");
    return list;
  });

  const handleTabKeydown = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const tabs = visibleZenTabs;
      const currentIndex = tabs.indexOf(activeTab as any);
      const nextIndex =
        e.key === "ArrowRight"
          ? (currentIndex + 1) % tabs.length
          : (currentIndex - 1 + tabs.length) % tabs.length;

      const nextTab = tabs[nextIndex];
      modalUIStore.zenModeActiveTab = nextTab;
      if (nextTab === "overview") tabOverview?.focus();
      else if (nextTab === "connections") tabConnections?.focus();
      else if (nextTab === "map") tabMap?.focus();
      else if (nextTab === "chats") tabChats?.focus();
      else if (nextTab === "family") tabFamily?.focus();
      else if (nextTab === "stats") tabStats?.focus();
      else if (nextTab === "timeline") tabTimeline?.focus();
    }
  };

  // Handle keyboard shortcuts
  const handleKeydown = async (e: KeyboardEvent) => {
    if (modalUIStore.portraitPickerState?.open) return;

    if (modalUIStore.lightbox.show) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        modalUIStore.closeLightbox();
      }
      return;
    }

    if (isEditing) {
      const activeEl = document.activeElement;
      const isInput =
        activeEl?.tagName === "INPUT" || activeEl?.tagName === "SELECT";
      const isTextarea = activeEl?.tagName === "TEXTAREA";

      if (e.key === "Enter" && isInput) {
        if (
          activeEl.closest('[data-shortcuts="ignore"]') ||
          activeEl.closest('[role="combobox"]')
        ) {
          return;
        }

        e.preventDefault();
        e.stopPropagation();
        await saveChanges();
        return;
      }

      if (e.key === "Escape" && (isInput || isTextarea)) {
        if (activeEl?.getAttribute("aria-expanded") === "true") {
          return;
        }
        if (activeEl.closest('[data-shortcuts="ignore"]')) {
          return;
        }

        e.preventDefault();
        e.stopPropagation();
        cancelEditing();
        return;
      }
    }

    if (
      document.activeElement?.tagName === "INPUT" ||
      document.activeElement?.tagName === "TEXTAREA" ||
      document.activeElement?.closest('[role="combobox"]')
    )
      return;

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      await actions.handleClose(onClose);
      return;
    }

    if (!isEditing) {
      const scroller =
        window.innerWidth < 768 ? mobileScroller : scrollContainer;
      if (!scroller) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        scroller.scrollBy({ top: 150, behavior: "auto" });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        scroller.scrollBy({ top: -150, behavior: "auto" });
      }
    }
  };

  const ariaRole = $derived(modalUIStore.showZenMode ? "dialog" : "region");
  const ariaModal = $derived(modalUIStore.showZenMode ? "true" : undefined);

  export function requestClose() {
    actions.handleClose(onClose);
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  bind:this={rootElement}
  {@attach phoneChrome.watch}
  role={ariaRole}
  aria-modal={ariaModal}
  aria-labelledby="entity-modal-title"
  tabindex="-1"
  class="zen-view w-full h-full bg-theme-bg flex flex-col overflow-hidden relative border-theme-border border-solid {className}"
  style:border-radius="var(--local-radius)"
  style:border-width="var(--local-width)"
  style:--local-radius="var(--theme-border-radius)"
  style:--local-width="var(--theme-border-width)"
  style="background-image: var(--bg-texture-overlay)"
  ondragenter={imageIntake.handleDragEnter}
  ondragover={imageIntake.handleDragOver}
  ondragleave={imageIntake.handleDragLeave}
  ondrop={imageIntake.handleDrop}
>
  {#if entity}
    <EntityImageDropOverlay
      isDraggingOver={imageIntake.isDraggingOver}
      isSaving={imageIntake.isSaving}
      title={entity.title}
    />
    <!-- Decorative Corners (Visible in desktop/modal mode via CSS) -->
    <div
      class="decorative-corner absolute top-0 left-0 w-8 h-8 border-t-2 border-l-2 border-theme-primary/30 rounded-tl-lg pointer-events-none hidden md:block"
    ></div>
    <div
      class="decorative-corner absolute top-0 right-0 w-8 h-8 border-t-2 border-r-2 border-theme-primary/30 rounded-tr-lg pointer-events-none hidden md:block"
    ></div>
    <div
      class="decorative-corner absolute bottom-0 left-0 w-8 h-8 border-b-2 border-l-2 border-theme-primary/30 rounded-bl-lg pointer-events-none hidden md:block"
    ></div>
    <div
      class="decorative-corner absolute bottom-0 right-0 w-8 h-8 border-b-2 border-r-2 border-theme-primary/30 rounded-br-lg pointer-events-none hidden md:block"
    ></div>

    <PhoneTopBar screenTop class="bg-theme-surface">
      <!-- Header -->
      <ZenHeader
        {entity}
        bind:editState
        {isSaving}
        {isCopied}
        onCopy={handleCopy}
        onStartEdit={startEditing}
        onCancelEdit={cancelEditing}
        onSave={saveChanges}
        onClose={() => actions.handleClose(onClose)}
        onDelete={handleDelete}
        onPopOut={typeof onPopOut === "function"
          ? () => {
              onPopOut();
              handlePopOutClick();
            }
          : onPopOut
            ? handlePopOutClick
            : undefined}
        onApproveDraft={handleApproveDraft}
        onRejectDraft={handleRejectDraft}
        {isDraftActioning}
      />

      <EntityNotices isDemoMode={sessionModeStore.isDemoMode} />

      <!-- Navigation Tabs -->
      <div
        role="tablist"
        aria-label="Entity Sections"
        style="background-image: var(--bg-texture-overlay)"
        class="flex gap-4 md:gap-6 px-4 md:px-6 border-b border-theme-border bg-theme-surface shrink-0 overflow-x-auto no-scrollbar"
      >
        <button
          bind:this={tabOverview}
          role="tab"
          id="tab-overview"
          aria-selected={activeTab === "overview"}
          aria-controls="panel-overview"
          tabindex={activeTab === "overview" ? 0 : -1}
          class="touch-target shrink-0 py-2 text-sm font-bold transition-colors border-b-2 font-body {activeTab ===
          'overview'
            ? 'text-theme-text border-theme-primary'
            : 'text-theme-text border-transparent'}"
          onclick={() => (modalUIStore.zenModeActiveTab = "overview")}
          onkeydown={handleTabKeydown}
        >
          {entityDetailTabLabels.overview}
        </button>
        <button
          bind:this={tabConnections}
          type="button"
          role="tab"
          id="tab-connections"
          aria-selected={activeTab === "connections"}
          aria-controls="panel-connections"
          tabindex={activeTab === "connections" ? 0 : -1}
          class="touch-target shrink-0 py-2 text-sm font-bold transition-colors border-b-2 font-body {activeTab ===
          'connections'
            ? 'text-theme-text border-theme-primary'
            : 'text-theme-text border-transparent'}"
          onclick={() => (modalUIStore.zenModeActiveTab = "connections")}
          onkeydown={handleTabKeydown}
        >
          {entityDetailTabLabels.connections}
        </button>
        {#if !vault.isGuest}
          <button
            bind:this={tabMap}
            role="tab"
            id="tab-map"
            aria-selected={activeTab === "map"}
            aria-controls="panel-map"
            tabindex={activeTab === "map" ? 0 : -1}
            class="touch-target shrink-0 py-2 text-sm font-bold transition-colors border-b-2 font-body {activeTab ===
            'map'
              ? 'text-theme-text border-theme-primary'
              : 'text-theme-text border-transparent'}"
            onclick={() => (modalUIStore.zenModeActiveTab = "map")}
            onkeydown={handleTabKeydown}
          >
            {entityDetailTabLabels.map}
          </button>
        {/if}
        {#if visibleZenTabs.includes("chats")}
          <button
            bind:this={tabChats}
            role="tab"
            id="tab-chats"
            aria-selected={activeTab === "chats"}
            aria-controls="panel-chats"
            tabindex={activeTab === "chats" ? 0 : -1}
            class="touch-target shrink-0 py-2 text-sm font-bold transition-colors border-b-2 font-body {activeTab ===
            'chats'
              ? 'text-theme-text border-theme-primary'
              : 'text-theme-text border-transparent'}"
            onclick={() => (modalUIStore.zenModeActiveTab = "chats")}
            onkeydown={handleTabKeydown}
          >
            {entityDetailTabLabels.chats}
          </button>
        {/if}
        {#if visibleZenTabs.includes("family")}
          <button
            bind:this={tabFamily}
            role="tab"
            id="tab-family"
            aria-selected={activeTab === "family"}
            aria-controls="panel-family"
            tabindex={activeTab === "family" ? 0 : -1}
            class="touch-target shrink-0 py-2 text-sm font-bold transition-colors border-b-2 font-body {activeTab ===
            'family'
              ? 'text-theme-text border-theme-primary'
              : 'text-theme-text border-transparent'}"
            onclick={() => (modalUIStore.zenModeActiveTab = "family")}
            onkeydown={handleTabKeydown}
          >
            {entityDetailTabLabels.family}
          </button>
        {/if}
        {#if visibleZenTabs.includes("stats")}
          <button
            bind:this={tabStats}
            role="tab"
            id="tab-stats"
            aria-selected={activeTab === "stats"}
            aria-controls="panel-stats"
            tabindex={activeTab === "stats" ? 0 : -1}
            class="touch-target shrink-0 py-2 text-sm font-bold transition-colors border-b-2 font-body {activeTab ===
            'stats'
              ? 'text-theme-text border-theme-primary'
              : 'text-theme-text border-transparent'}"
            onclick={() => (modalUIStore.zenModeActiveTab = "stats")}
            onkeydown={handleTabKeydown}
          >
            {entityDetailTabLabels.stats}
          </button>
        {/if}

        <button
          bind:this={tabTimeline}
          role="tab"
          id="tab-timeline"
          aria-selected={activeTab === "timeline"}
          aria-controls="panel-timeline"
          tabindex={activeTab === "timeline" ? 0 : -1}
          class="py-2 text-sm font-bold transition-colors border-b-2 font-body {activeTab ===
          'timeline'
            ? 'text-theme-text border-theme-primary'
            : 'text-theme-text border-transparent'}"
          onclick={() => (modalUIStore.zenModeActiveTab = "timeline")}
          onkeydown={handleTabKeydown}
        >
          {entityDetailTabLabels.timeline}
        </button>
      </div>
    </PhoneTopBar>

    <!-- Main Body -->
    <div class="flex-1 overflow-hidden flex flex-col md:flex-row">
      {#if activeTab === "overview"}
        <div
          role="tabpanel"
          id="panel-overview"
          aria-labelledby="tab-overview"
          bind:this={mobileScroller}
          class="flex-1 flex flex-col md:flex-row overflow-y-auto md:overflow-hidden w-full h-full custom-scrollbar"
          data-testid="zen-mobile-scroll-container"
          style="touch-action: pan-y;"
        >
          {#snippet zenSidebarBlock()}
            {#if !sidebarCollapsed || isMobileViewport}
              <div class="relative flex shrink-0 w-full md:w-auto">
                <ZenSidebar
                  {entity}
                  bind:editState
                  {resolvedImageUrl}
                  {isPopout}
                  activeLabels={canApplyLabelFilter
                    ? explorerUIStore.labelFilters
                    : undefined}
                  onFilterLabel={canApplyLabelFilter
                    ? handleFilterLabel
                    : undefined}
                  onShowLightbox={(rect) =>
                    modalUIStore.openLightbox(
                      resolvedImageUrl,
                      entity.title,
                      rect,
                      entity.image,
                    )}
                  onNavigate={navigateTo}
                  onDelete={handleDelete}
                />
                <button
                  type="button"
                  class={// ui-check-ignore: Existing colours preserved; target-size-only change (#5525).
                  "hidden md:flex absolute top-3 right-px z-10 h-7 w-6 items-center justify-center rounded-l border border-r-0 border-theme-border bg-theme-surface text-theme-text hover:text-theme-primary hover:bg-theme-primary/10 transition-colors cursor-pointer"}
                  onclick={toggleSidebar}
                  aria-label="Hide sidebar"
                  title="Hide sidebar"
                  data-testid="zen-sidebar-toggle"
                >
                  <span
                    class="icon-[lucide--chevron-left] h-4 w-4"
                    aria-hidden="true"
                  ></span>
                </button>
              </div>
            {:else}
              <button
                type="button"
                class="hidden md:flex w-6 shrink-0 items-start justify-center pt-3 border-r border-theme-text/70 bg-theme-surface text-theme-text hover:bg-theme-primary/10 transition-colors cursor-pointer"
                onclick={toggleSidebar}
                aria-label="Show sidebar"
                title="Show sidebar"
                data-testid="zen-sidebar-toggle"
              >
                <span
                  class="icon-[lucide--chevron-right] h-4 w-4"
                  aria-hidden="true"
                ></span>
              </button>
            {/if}
          {/snippet}

          <!-- Overview order contract (docs/STYLE_GUIDE.md): labels and portrait
               come before the text at every width, in DOM order. -->
          {@render zenSidebarBlock()}

          <ZenContent
            {entity}
            bind:editState
            bind:scrollContainer
            onNavigate={navigateTo}
            {isPopout}
            onDelete={handleDelete}
          />
        </div>
      {:else if activeTab === "connections"}
        <div
          role="tabpanel"
          id="panel-connections"
          aria-labelledby="tab-connections"
          class="flex-1 w-full h-full p-3 sm:p-8 overflow-y-auto custom-scrollbar bg-theme-bg"
          style="background-image: var(--bg-texture-overlay)"
        >
          <div class="max-w-4xl mx-auto h-full">
            <DetailConnectionsTab {entity} onNavigate={navigateTo} />
          </div>
        </div>
      {:else if activeTab === "map"}
        <div
          role="tabpanel"
          id="panel-map"
          aria-labelledby="tab-map"
          class="flex-1 w-full h-full p-3 sm:p-8 overflow-y-auto custom-scrollbar bg-theme-bg"
          style="background-image: var(--bg-texture-overlay)"
        >
          <div
            class="max-w-4xl mx-auto h-full min-h-[500px] border border-theme-border rounded bg-theme-surface/50"
          >
            <DetailMapTab {entity} />
          </div>
        </div>
      {:else if activeTab === "chats" && entity?.type === "character"}
        <div
          role="tabpanel"
          id="panel-chats"
          aria-labelledby="tab-chats"
          class="flex-1 w-full h-full p-3 sm:p-8 overflow-y-auto custom-scrollbar bg-theme-bg"
          style="background-image: var(--bg-texture-overlay)"
        >
          <div
            class="max-w-4xl mx-auto h-full p-3 sm:p-6 border border-theme-border rounded bg-theme-surface/50"
          >
            <DetailChatsTab {entity} />
          </div>
        </div>
      {:else if activeTab === "family" && entity?.type === "character"}
        <div
          role="tabpanel"
          id="panel-family"
          aria-labelledby="tab-family"
          class="flex-1 w-full h-full p-3 sm:p-8 overflow-y-auto custom-scrollbar bg-theme-bg"
          style="background-image: var(--bg-texture-overlay)"
        >
          <div
            class="max-w-4xl mx-auto h-full p-3 sm:p-6 border border-theme-border rounded bg-theme-surface/50"
          >
            <DetailFamilyTab {entity} onNavigate={navigateTo} />
          </div>
        </div>
      {:else if activeTab === "stats"}
        <div
          role="tabpanel"
          id="panel-stats"
          aria-labelledby="tab-stats"
          class="flex-1 w-full h-full p-3 sm:p-8 overflow-y-auto custom-scrollbar bg-theme-bg"
          style="background-image: var(--bg-texture-overlay)"
        >
          <div
            class="max-w-4xl mx-auto min-h-full p-3 sm:p-6 border border-theme-border rounded bg-theme-surface/50"
          >
            <DetailStatsTab {entity} />
          </div>
        </div>
      {:else if activeTab === "timeline"}
        <div
          role="tabpanel"
          id="panel-timeline"
          aria-labelledby="tab-timeline"
          class="flex-1 w-full h-full overflow-y-auto custom-scrollbar bg-theme-bg"
          style="background-image: var(--bg-texture-overlay)"
        >
          <DetailTimelineTab {entity} onNavigate={navigateTo} />
        </div>
      {/if}
    </div>

    <!-- Inline Preview Overlay for AI Drafts -->
    <InlinePreviewOverlay />
  {:else}
    <div class="flex-1 flex items-center justify-center p-12 text-center">
      <div class="max-w-md space-y-4">
        <span
          class="icon-[lucide--alert-circle] w-12 h-12 text-theme-muted opacity-20"
        ></span>
        <h3
          class="text-xl font-header font-bold text-theme-text uppercase tracking-widest"
        >
          Entry Not Found
        </h3>
        <p class="text-theme-text font-body text-sm">
          The requested record could not be localized within the current
          archive.
        </p>
        <button onclick={onClose} class="btnSecondary px-6 py-2">
          Return to Workspace
        </button>
      </div>
    </div>
  {/if}
</div>

<style>
  .custom-scrollbar::-webkit-scrollbar {
    width: 6px;
  }
  .custom-scrollbar::-webkit-scrollbar-track {
    background: transparent;
  }
  .custom-scrollbar::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--color-theme-text) 30%, transparent);
    border-radius: 10px;
  }
  .custom-scrollbar::-webkit-scrollbar-thumb:hover {
    background: color-mix(in srgb, var(--color-theme-text) 50%, transparent);
  }

  .no-scrollbar::-webkit-scrollbar {
    display: none;
  }
  .no-scrollbar {
    -ms-overflow-style: none;
    scrollbar-width: none;
  }

  /* Add affordance for horizontal scrolling */
  div[role="tablist"].overflow-x-auto {
    mask-image: linear-gradient(to right, black 90%, transparent);
  }

  @media (max-width: 767px) {
    .zen-view {
      --local-radius: 0;
      --local-width: 0;
    }
  }
</style>
