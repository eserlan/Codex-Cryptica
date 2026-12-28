<script lang="ts">
  import { onDestroy } from "svelte";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { worldStore } from "#lib/stores/world.svelte.js";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import { hexToRgb } from "#lib/utils/color.js";
  import { partitionAndSortRecentActivity } from "./front-page/front-page-entities";
  import {
    readRecentLimit,
    persistRecentLimit,
  } from "./front-page/front-page-prefs";
  import { DEFAULT_RECENT_LIMIT } from "./front-page/front-page-constants";
  import { FrontPageController } from "./front-page/front-page-controller";
  import FrontPageHeader from "./FrontPageHeader.svelte";
  import FrontPageHero from "./FrontPageHero.svelte";
  import FrontPageEmptyState from "./FrontPageEmptyState.svelte";
  import FrontPageEntities from "./FrontPageEntities.svelte";
  import FrontPageAuditCard from "./FrontPageAuditCard.svelte";
  import FrontPageOpenThreads from "./FrontPageOpenThreads.svelte";
  import FrontPageBriefing from "./FrontPageBriefing.svelte";
  import FrontPageResumePlay from "./FrontPageResumePlay.svelte";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { oracle } from "#lib/stores/oracle.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { openImportWindow } from "#lib/stores/ui/navigation.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { guestVault } from "#lib/stores/guest-vault.svelte.js";
  import { basePath } from "#lib/utils/base-path.js";
  import { isLiveSessionGuest } from "#lib/components/layout/live-session.js";

  let { onClose }: { onClose?: () => void } = $props();

  // A live player leaves through Leave only (#5513).
  const offersPublicWorlds = $derived(
    sessionModeStore.isGuestMode && !isLiveSessionGuest(),
  );

  const controller = new FrontPageController({
    worldStore,
    vault,
    themeStore,
  });

  let lastLoadedVaultId: string | null = null;
  let draftDescription = $state("");
  let isDraftDirty = $state(false);

  const activeVaultId = $derived(vault.activeVaultId);
  const themeTokens = $derived(themeStore.activeTheme.tokens);
  const metadata = $derived(
    sessionModeStore.isGuestMode ? guestVault.metadata : worldStore.metadata,
  );
  const briefingSource = $derived(
    metadata?.description?.trim() ||
      (sessionModeStore.isGuestMode
        ? ""
        : worldStore.frontPageEntity?.chronicle?.trim() ||
          worldStore.frontPageEntity?.content?.trim() ||
          ""),
  );
  let recentLimit = $state(DEFAULT_RECENT_LIMIT);
  const recentActivity = $derived(
    sessionModeStore.isGuestMode
      ? guestVault.entities.map((e) => ({
          id: e.id,
          title: e.title,
          path: "",
          labels: e.labels,
          image: e.image,
          thumbnail: e.thumbnail,
          excerpt: e.content,
          type: e.type,
          lastModified: e.updatedAt ? new Date(e.updatedAt).getTime() : 0,
        }))
      : worldStore.recentActivity,
  );
  const displayedRecentActivity = $derived(
    partitionAndSortRecentActivity(recentActivity, recentLimit),
  );
  const coverImage = $derived(metadata?.coverImage || "");
  const worldName = $derived(metadata?.name?.trim() || vault.vaultName || "");
  const isEmpty = $derived(vault.allEntities.length === 0);
  const aiDisabled = $derived(discoveryPolicyStore.aiDisabled);
  const hasBriefing = $derived(
    !!(
      draftDescription.trim() ||
      metadata?.description?.trim() ||
      (sessionModeStore.isGuestMode
        ? false
        : worldStore.frontPageEntity?.chronicle?.trim() ||
          worldStore.frontPageEntity?.content?.trim())
    ),
  );

  // Sync draft description from briefing source when not actively editing
  $effect(() => {
    if (!isEditingBriefing && !isDraftDirty) {
      draftDescription = briefingSource;
    }
  });

  // Clear dirty flag when source changes and we're not editing
  $effect(() => {
    if (!isEditingBriefing && briefingSource) isDraftDirty = false;
  });

  let isEditingBriefing = $state(false);
  let showCoverEditor = $state(false);
  let coverImageUrl = $state("");
  let lastCoverImage = "";
  let isWorldReady = $state(false);
  let lastLoadedRecentLimit = DEFAULT_RECENT_LIMIT;
  let isRevisingBriefing = $state(false);
  let briefingRunSequence = 0;

  onDestroy(() => controller.cancelBriefing());

  $effect(() => {
    controller.cancelBriefingIfStale(activeVaultId, aiDisabled);
  });

  $effect(() => {
    if (!activeVaultId || typeof window === "undefined") return;
    const storedLimit = readRecentLimit(activeVaultId);
    if (storedLimit !== recentLimit) {
      recentLimit = storedLimit;
    }
  });

  $effect(() => {
    if (sessionModeStore.isGuestMode) {
      isWorldReady = true;
      return;
    }

    if (!activeVaultId) {
      isWorldReady = false;
      return;
    }

    if (
      lastLoadedVaultId === activeVaultId &&
      lastLoadedRecentLimit === recentLimit &&
      isWorldReady
    )
      return;

    let stale = false;
    isWorldReady = false;
    lastLoadedVaultId = activeVaultId;
    lastLoadedRecentLimit = recentLimit;

    Promise.resolve(worldStore.load(activeVaultId, recentLimit)).finally(() => {
      if (!stale) isWorldReady = true;
    });

    return () => {
      stale = true;
    };
  });

  // Close cover editor once a cover image is saved or changed
  $effect(() => {
    if (coverImage !== lastCoverImage) {
      lastCoverImage = coverImage;
      showCoverEditor = false;
    }
  });

  $effect(() => {
    if (!coverImage) {
      coverImageUrl = "";
      return;
    }

    let stale = false;
    void vault.resolveImageUrl(coverImage).then((url) => {
      if (!stale) {
        coverImageUrl = url || "";
        if (import.meta.env.DEV) {
          console.log("[FrontPage] Resolved cover image URL:", coverImageUrl);
        }
      }
    });

    return () => {
      stale = true;
    };
  });

  const handleSaveDescription = async () => {
    await worldStore.saveDescription(draftDescription);
    if (!worldStore.error) {
      isDraftDirty = false;
      isEditingBriefing = false;
    }
  };

  const confirmBriefingReplace = async (): Promise<boolean> => {
    if (!hasBriefing) return true;
    const confirmed = await notificationStore.confirm({
      title: "Revise Briefing",
      message:
        "This will replace your current world briefing with a new one generated from your notes. Continue?",
      confirmLabel: "Revise",
      cancelLabel: "Keep Existing",
    });
    return confirmed && !discoveryPolicyStore.aiDisabled;
  };

  const handleGenerateBriefing = async () => {
    if (discoveryPolicyStore.aiDisabled) return;
    if (!(await confirmBriefingReplace())) return;

    const runId = ++briefingRunSequence;
    const signal = controller.beginBriefingSignal(activeVaultId);
    isRevisingBriefing = true;
    try {
      const contextContent = await controller.buildBriefingContext();
      if (signal.aborted || discoveryPolicyStore.aiDisabled) return;

      const result = await controller.generateBriefing(contextContent, {
        signal,
      });
      if (!signal.aborted && result.success) {
        draftDescription = worldStore.metadata?.description ?? "";
        isDraftDirty = false;
        isEditingBriefing = false;
      }
    } finally {
      controller.clearBriefingSignal(signal);
      if (runId === briefingRunSequence) {
        isRevisingBriefing = false;
      }
    }
  };

  const handleGenerateCover = async () => {
    // Build context and generate
    let contextContent = "";
    try {
      const frontpageContext =
        await controller.buildFrontpageEntityContextAsync();
      const contextResult = await controller.buildRetrievedWorldContext(
        frontpageContext,
        true,
      );
      if (contextResult.devWarning) {
        console.warn(
          "[FrontPage] Context retrieval warning:",
          contextResult.devWarning,
        );
      }
      contextContent = contextResult.content;
    } catch {
      // Context retrieval is non-critical; proceed without it
    }

    const result = await controller.generateCover(contextContent);
    if (result.warning) {
      worldStore.error = result.warning;
    }
  };

  const handleUploadCover = async (file: File) => {
    const result = await controller.uploadCover(file);
    if (!result.success) {
      worldStore.error = "Failed to upload cover image.";
    }
  };

  const handleRecentLimitChange = (limit: number) => {
    recentLimit = limit;
    if (activeVaultId) persistRecentLimit(activeVaultId, limit);
  };

  const startEditingBriefing = () => {
    isEditingBriefing = true;
  };

  const handleDraftDescriptionChange = (value: string) => {
    draftDescription = value;
    isDraftDirty = true;
  };

  const openCoverEditor = () => {
    showCoverEditor = true;
  };

  const closeCoverEditor = () => {
    showCoverEditor = false;
  };

  const openCoverLightbox = (
    e?:
      | MouseEvent
      | { x: number; y: number; width: number; height: number }
      | null,
  ) => {
    if (coverImageUrl) {
      let rect: { x: number; y: number; width: number; height: number } | null =
        null;
      if (e instanceof MouseEvent && e.currentTarget) {
        const clientRect = (
          e.currentTarget as HTMLElement
        ).getBoundingClientRect();
        rect = {
          x: clientRect.left,
          y: clientRect.top,
          width: clientRect.width,
          height: clientRect.height,
        };
      } else if (
        e &&
        typeof e === "object" &&
        !(e instanceof MouseEvent) &&
        "x" in e
      ) {
        rect = e as { x: number; y: number; width: number; height: number };
      }
      modalUIStore.openLightbox(coverImageUrl, "World cover", rect);
    }
  };

  const cancelEditingBriefing = () => {
    draftDescription = briefingSource;
    isDraftDirty = false;
    isEditingBriefing = false;
  };

  const handleGenerateStarterWorld = async () => {
    oracle.open();
    await oracle.chat.sendMessage(
      "Generate a starter world with 3 basic entities: a main location, a key character, and an active quest or conflict.",
    );
  };
</script>

<section
  data-testid="front-page-shell"
  class="front-page-shell world-canvas relative isolate min-h-full overflow-hidden px-4 py-5 md:min-h-[calc(var(--app-content-height)-2rem)] md:rounded-[2rem] md:border md:border-theme-border md:p-8 md:shadow-[0_30px_120px_rgba(0,0,0,0.35)] xl:p-10"
  style={`background-color: ${themeTokens.background}; background-image: var(--bg-texture-overlay), radial-gradient(circle at top, rgba(${hexToRgb(
    themeTokens.primary,
  )}, 0.16), transparent 48%), linear-gradient(180deg, rgba(${hexToRgb(
    themeTokens.background,
  )}, 0.92), rgba(${hexToRgb(themeTokens.background)}, 0.98));`}
>
  {#if !isWorldReady}
    <div
      class="relative z-10 flex min-h-[inherit] items-center justify-center py-20"
    >
      <div class="flex flex-col items-center gap-4 text-center">
        <div
          class="h-10 w-10 animate-spin rounded-full border-2 border-theme-primary/30 border-t-theme-primary"
        ></div>
        <div>
          <p
            class="text-sm font-bold uppercase tracking-[0.22em] text-theme-primary"
          >
            Loading front page
          </p>
          <p class="mt-2 text-sm text-theme-muted">Preparing data…</p>
        </div>
      </div>
    </div>
  {:else}
    {#if coverImageUrl && !showCoverEditor}
      <div
        data-testid="front-page-hero-background"
        class="absolute inset-0 pointer-events-none bg-cover bg-center opacity-55 max-md:bottom-auto max-md:h-48 max-md:[mask-image:linear-gradient(black_40%,transparent)]"
        style={`background-image: url("${coverImageUrl}"); filter: saturate(0.92) contrast(1.04);`}
      ></div>
    {/if}
    <div
      class="absolute inset-0 pointer-events-none opacity-65"
      style={`background-image: var(--frontpage-vignette), radial-gradient(circle at top, rgba(${hexToRgb(
        themeTokens.primary,
      )}, 0.08), transparent 48%), linear-gradient(180deg, rgba(${hexToRgb(
        themeTokens.background,
      )}, 0.1), rgba(${hexToRgb(themeTokens.background)}, 0.75));`}
    ></div>
    <div
      class="absolute inset-0 pointer-events-none opacity-40 bg-[linear-gradient(transparent_0,rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(90deg,transparent_0,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-[size:24px_24px]"
      style={`background-image: linear-gradient(transparent 0, rgba(${hexToRgb(
        themeTokens.surface,
      )}, 0.03) 1px, transparent 1px), linear-gradient(90deg, transparent 0, rgba(${hexToRgb(
        themeTokens.surface,
      )}, 0.03) 1px, transparent 1px)`}
    ></div>

    <div
      class="relative z-10 flex min-h-[inherit] flex-col gap-6 md:gap-8 xl:gap-10"
    >
      <FrontPageHeader
        {worldName}
        {coverImage}
        isGuestMode={sessionModeStore.isGuestMode}
        isSaving={worldStore.isSaving}
        onOpenCoverEditor={openCoverEditor}
        onOpenLightbox={openCoverLightbox}
        {onClose}
      />

      <div class="flex flex-1 flex-col gap-7 md:gap-5 lg:gap-6">
        {#if isEmpty && !showCoverEditor}
          <FrontPageEmptyState
            {aiDisabled}
            readOnly={isLiveSessionGuest()}
            onCreateEntity={() => modalUIStore.openIntentCreateMenu()}
            onImport={() => openImportWindow()}
            onGenerateStarterWorld={handleGenerateStarterWorld}
            onSetupAI={() => modalUIStore.openSettings("intelligence")}
          />
        {:else if !sessionModeStore.isGuestMode && (showCoverEditor || !coverImage)}
          <FrontPageHero
            {coverImageUrl}
            {coverImage}
            {showCoverEditor}
            {aiDisabled}
            showActions={false}
            isSaving={worldStore.isSaving}
            onOpenCoverEditor={openCoverEditor}
            onCloseCoverEditor={closeCoverEditor}
            onOpenLightbox={openCoverLightbox}
            onUploadCover={handleUploadCover}
            onGenerateCover={handleGenerateCover}
            onSetupAI={() => modalUIStore.openSettings("intelligence")}
            class="w-full"
          />
        {/if}

        {#if worldStore.error}
          <p
            class="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
          >
            {worldStore.error}
          </p>
        {/if}

        <FrontPageResumePlay {isEmpty} isGuest={sessionModeStore.isGuestMode} />

        {#if !isEmpty}
          <FrontPageBriefing
            bind:draftDescription
            {isEditingBriefing}
            {isDraftDirty}
            {hasBriefing}
            {aiDisabled}
            isSaving={worldStore.isSaving}
            isRevising={isRevisingBriefing}
            isReadOnly={sessionModeStore.isGuestMode}
            onSave={handleSaveDescription}
            onCancel={cancelEditingBriefing}
            onGenerate={handleGenerateBriefing}
            onEdit={startEditingBriefing}
            onDraftChange={handleDraftDescriptionChange}
          />

          <FrontPageEntities
            {displayedRecentActivity}
            {recentLimit}
            isLoading={worldStore.isLoading}
            readOnly={isLiveSessionGuest()}
            onRecentLimitChange={handleRecentLimitChange}
          />
        {/if}

        <FrontPageOpenThreads
          isGuest={sessionModeStore.isGuestMode}
          {isEmpty}
        />

        {#if !isEmpty && !sessionModeStore.isGuestMode}
          <FrontPageAuditCard />
        {/if}

        {#if offersPublicWorlds}
          <div class="flex justify-center pt-2">
            <a
              href="{basePath()}/worlds"
              class="inline-flex items-center gap-2 text-xs font-medium text-theme-muted hover:text-theme-primary transition-colors"
            >
              <span
                aria-hidden="true"
                class="icon-[lucide--compass] h-3.5 w-3.5"
              ></span>
              Made with Codex Cryptica · Explore more public worlds
            </a>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</section>
