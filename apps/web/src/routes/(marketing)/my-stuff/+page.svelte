<script lang="ts">
  import { onMount } from "svelte";
  import { browser } from "$app/env";
  import { basePath } from "#lib/utils/base-path.js";
  import SeoHead from "#lib/components/seo/SeoHead.svelte";
  import { buildAbsoluteUrl } from "#lib/seo/site.js";
  import { myStuffService } from "#lib/services/my-stuff/my-stuff-service.js";
  import { generatorShareService } from "#lib/services/sharing/GeneratorShareService.js";
  import MyStuffSharedCard from "#lib/components/my-stuff/MyStuffSharedCard.svelte";
  import {
    trackMyStuffOpened,
    trackMyStuffItemOpened,
    trackMyStuffShareLinkCopied,
    trackMyStuffShareRevoked,
    trackMyStuffLikedRemoved,
    type MyStuffTab,
  } from "#lib/services/my-stuff/my-stuff-tracking.js";
  import { copyTextToClipboard } from "#lib/utils/share-link.js";
  import type {
    LikedAnswerItem,
    SharedGeneratorItem,
  } from "#lib/services/my-stuff/types.js";

  const cleanBase = $derived(basePath());

  let activeTab = $state<MyStuffTab>("liked");
  let likedAnswers = $state<LikedAnswerItem[]>([]);
  let sharedGenerators = $state<SharedGeneratorItem[]>([]);
  let isLoaded = $state(false);
  let copiedShareId = $state<string | null>(null);
  let revokingShareId = $state<string | null>(null);
  let revokeErrorShareId = $state<string | null>(null);
  let togglingShareId = $state<string | null>(null);
  let visibilityErrorByShareId = $state<Record<string, string>>({});
  let mounted = true;

  function refreshData() {
    if (!browser) return;
    likedAnswers = myStuffService.getLikedAnswers();
    sharedGenerators = myStuffService.getSharedGenerators();
    isLoaded = true;
  }

  async function syncSharedTabMetadata() {
    if (!browser) return;
    const changed = await myStuffService.syncSharedMetadata();
    if (changed && mounted) {
      sharedGenerators = myStuffService.getSharedGenerators();
    }
  }

  onMount(() => {
    mounted = true;
    refreshData();
    trackMyStuffOpened(activeTab);
    return () => {
      mounted = false;
    };
  });

  function setTab(tab: MyStuffTab) {
    if (activeTab === tab) return;
    activeTab = tab;
    trackMyStuffOpened(tab);
    if (tab === "shared") {
      void syncSharedTabMetadata();
    }
  }

  function handleRemoveLiked(slug: string) {
    myStuffService.removeLikedAnswer(slug);
    trackMyStuffLikedRemoved(slug);
    refreshData();
  }

  async function handleCopyShareLink(item: SharedGeneratorItem) {
    const success = await copyTextToClipboard(item.url);
    if (success) {
      copiedShareId = item.shareId;
      trackMyStuffShareLinkCopied(item.shareId);
      setTimeout(() => {
        if (copiedShareId === item.shareId) {
          copiedShareId = null;
        }
      }, 2000);
    }
  }

  async function handleToggleShareVisibility(item: SharedGeneratorItem) {
    if (togglingShareId === item.shareId) return;
    const nextIsPublic = !item.isPublic;
    togglingShareId = item.shareId;
    const { [item.shareId]: _prev, ...restErrors } = visibilityErrorByShareId;
    visibilityErrorByShareId = restErrors;
    try {
      const result = await myStuffService.toggleShareVisibility(
        item.shareId,
        nextIsPublic,
      );
      if (!mounted) return;
      if (!result.ok) {
        visibilityErrorByShareId = {
          ...visibilityErrorByShareId,
          [item.shareId]: result.error,
        };
        return;
      }
      sharedGenerators = sharedGenerators.map((entry) =>
        entry.shareId === item.shareId
          ? {
              ...entry,
              isPublic: result.isPublic,
              moderationStatus: result.moderationStatus,
            }
          : entry,
      );
    } catch {
      if (mounted) {
        visibilityErrorByShareId = {
          ...visibilityErrorByShareId,
          [item.shareId]: "Could not update share visibility.",
        };
      }
    } finally {
      togglingShareId = null;
    }
  }

  async function handleRevokeShare(item: SharedGeneratorItem) {
    if (revokingShareId === item.shareId) return;
    const confirmed =
      typeof window === "undefined" ||
      window.confirm(
        `Are you sure you want to revoke the share link for "${item.title}"? Anyone with the link will no longer be able to view it.`,
      );
    if (!confirmed) return;

    revokingShareId = item.shareId;
    revokeErrorShareId = null;
    try {
      const revoked = await myStuffService.revokeSharedGenerator(item.shareId);
      if (!revoked) {
        revokeErrorShareId = item.shareId;
        return;
      }
      trackMyStuffShareRevoked(item.shareId);
      refreshData();
    } catch {
      revokeErrorShareId = item.shareId;
    } finally {
      revokingShareId = null;
    }
  }
</script>

<SeoHead
  title="My Stuff | Codex Cryptica"
  description="Your local saved answers and shared generator results in Codex Cryptica."
  canonicalUrl={buildAbsoluteUrl("/my-stuff")}
  image="https://assets.codexcryptica.com/screenshots/feature-connect.jpg"
  imageAlt="Codex Cryptica personal library and connected workspace"
  imageWidth={1600}
  imageHeight={1000}
  robots="noindex, follow"
/>

<div class="min-h-screen bg-theme-bg py-12 px-4 sm:px-6 lg:px-8">
  <div class="max-w-4xl mx-auto space-y-8">
    <!-- Header -->
    <header class="space-y-3">
      <div
        class="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono font-medium bg-theme-surface border border-theme-border text-theme-muted"
      >
        <span
          class="icon-[lucide--bookmark] h-3.5 w-3.5 text-theme-primary"
          aria-hidden="true"
        ></span>
        <span>Personal Library</span>
      </div>
      <h1
        class="font-header text-3xl sm:text-4xl font-extrabold text-theme-text tracking-tight"
      >
        My Stuff
      </h1>
      <p class="text-base text-theme-muted max-w-2xl">
        A lightweight personal space for answers you have marked as useful and
        generator results you have shared publicly.
      </p>
    </header>

    <!-- Device-local Privacy Banner -->
    <aside
      aria-label="Device storage notice"
      class="flex items-start gap-3.5 p-4 rounded-xl border border-theme-border/80 bg-theme-surface/50 text-sm text-theme-muted"
    >
      <span
        class="icon-[lucide--hard-drive] h-5 w-5 text-theme-primary shrink-0 mt-0.5"
        aria-hidden="true"
      ></span>
      <div class="space-y-1">
        <p class="font-medium text-theme-text">Stored on this browser only</p>
        <p class="text-xs text-theme-muted leading-relaxed">
          Codex Cryptica does not require an account or store your bookmarks on
          a cloud server. These entries are remembered in this browser's local
          storage and will remain available until you clear browser site data.
        </p>
      </div>
    </aside>

    <!-- Tabs Navigation -->
    <div
      class="border-b border-theme-border flex items-center gap-4"
      role="tablist"
      aria-label="My Stuff Sections"
    >
      <button
        type="button"
        role="tab"
        id="tab-liked"
        aria-controls="panel-liked"
        aria-selected={activeTab === "liked"}
        tabindex={activeTab === "liked" ? 0 : -1}
        class="pb-3 text-sm font-header font-bold transition-colors relative flex items-center gap-2 {activeTab ===
        'liked'
          ? 'text-theme-primary'
          : 'text-theme-muted hover:text-theme-text'}"
        onclick={() => setTab("liked")}
      >
        <span class="icon-[lucide--thumbs-up] h-4 w-4" aria-hidden="true"
        ></span>
        <span>Liked & Useful</span>
        {#if isLoaded}
          <span
            class="px-2 py-0.5 text-xs rounded-full bg-theme-surface border border-theme-border text-theme-muted"
          >
            {likedAnswers.length}
          </span>
        {/if}
        {#if activeTab === "liked"}
          <span
            class="absolute bottom-0 left-0 right-0 h-0.5 bg-theme-primary rounded-full"
          ></span>
        {/if}
      </button>

      <button
        type="button"
        role="tab"
        id="tab-shared"
        aria-controls="panel-shared"
        aria-selected={activeTab === "shared"}
        tabindex={activeTab === "shared" ? 0 : -1}
        class="pb-3 text-sm font-header font-bold transition-colors relative flex items-center gap-2 {activeTab ===
        'shared'
          ? 'text-theme-primary'
          : 'text-theme-muted hover:text-theme-text'}"
        onclick={() => setTab("shared")}
      >
        <span class="icon-[lucide--share-2] h-4 w-4" aria-hidden="true"></span>
        <span>Shared Results</span>
        {#if isLoaded}
          <span
            class="px-2 py-0.5 text-xs rounded-full bg-theme-surface border border-theme-border text-theme-muted"
          >
            {sharedGenerators.length}
          </span>
        {/if}
        {#if activeTab === "shared"}
          <span
            class="absolute bottom-0 left-0 right-0 h-0.5 bg-theme-primary rounded-full"
          ></span>
        {/if}
      </button>
    </div>

    <!-- Tab Panels -->
    {#if activeTab === "liked"}
      <div
        role="tabpanel"
        id="panel-liked"
        aria-labelledby="tab-liked"
        class="space-y-4 focus-visible:outline-none"
      >
        {#if !isLoaded}
          <div class="py-12 text-center text-sm text-theme-muted">
            Loading saved content...
          </div>
        {:else if likedAnswers.length === 0}
          <div
            class="text-center py-16 px-4 rounded-2xl border border-dashed border-theme-border bg-theme-surface/30 space-y-4"
          >
            <div
              class="mx-auto w-12 h-12 rounded-full bg-theme-surface border border-theme-border flex items-center justify-center text-theme-muted"
            >
              <span class="icon-[lucide--thumbs-up] h-6 w-6" aria-hidden="true"
              ></span>
            </div>
            <div class="space-y-1">
              <h3 class="font-header font-bold text-lg text-theme-text">
                No liked answers yet
              </h3>
              <p class="text-sm text-theme-muted max-w-md mx-auto">
                When you read our reference guides and tap “Yes” under “Was this
                useful?”, they are saved here for convenient return visits.
              </p>
            </div>
            <div>
              <a
                href="{cleanBase}/explore"
                class="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-theme-primary text-theme-bg font-header font-bold text-xs hover:brightness-110 transition-all"
              >
                <span>Browse Answers & Guides</span>
                <span
                  class="icon-[lucide--arrow-right] h-4 w-4"
                  aria-hidden="true"
                ></span>
              </a>
            </div>
          </div>
        {:else}
          <div class="grid gap-4 sm:grid-cols-1">
            {#each likedAnswers as answer (answer.slug)}
              <article
                class="p-5 rounded-xl border border-theme-border bg-theme-surface hover:border-theme-primary/40 transition-all space-y-3"
              >
                <div class="flex items-center justify-between gap-2">
                  {#if answer.categoryLabel}
                    <span
                      class="px-2.5 py-0.5 text-meta font-mono font-medium rounded-full bg-theme-bg border border-theme-border text-theme-primary"
                    >
                      {answer.categoryLabel}
                    </span>
                  {/if}
                  <button
                    type="button"
                    class="text-xs text-theme-muted hover:text-red-400 p-1 rounded transition-colors inline-flex items-center gap-1"
                    title="Remove from saved"
                    aria-label="Remove from saved"
                    onclick={() => handleRemoveLiked(answer.slug)}
                  >
                    <span
                      class="icon-[lucide--bookmark-x] h-3.5 w-3.5"
                      aria-hidden="true"
                    ></span>
                    <span class="hidden sm:inline">Remove</span>
                  </button>
                </div>

                <div class="space-y-1">
                  <h2 class="font-header text-lg font-bold text-theme-text">
                    <a
                      href="{cleanBase}{answer.href}"
                      class="hover:text-theme-primary transition-colors"
                      onclick={() =>
                        trackMyStuffItemOpened("answer", answer.slug)}
                    >
                      {answer.question}
                    </a>
                  </h2>
                  <p class="text-xs sm:text-sm text-theme-muted line-clamp-2">
                    {answer.summary}
                  </p>
                </div>

                <div class="pt-2 flex items-center justify-between">
                  <a
                    href="{cleanBase}{answer.href}"
                    class="text-xs font-header font-bold text-theme-primary hover:underline inline-flex items-center gap-1"
                    onclick={() =>
                      trackMyStuffItemOpened("answer", answer.slug)}
                  >
                    <span>Read answer</span>
                    <span
                      class="icon-[lucide--arrow-up-right] h-3.5 w-3.5"
                      aria-hidden="true"
                    ></span>
                  </a>
                </div>
              </article>
            {/each}
          </div>
        {/if}
      </div>
    {:else if activeTab === "shared"}
      <div
        role="tabpanel"
        id="panel-shared"
        aria-labelledby="tab-shared"
        class="space-y-4 focus-visible:outline-none"
      >
        {#if !isLoaded}
          <div class="py-12 text-center text-sm text-theme-muted">
            Loading shared creations...
          </div>
        {:else if sharedGenerators.length === 0}
          <div
            class="text-center py-16 px-4 rounded-2xl border border-dashed border-theme-border bg-theme-surface/30 space-y-4"
          >
            <div
              class="mx-auto w-12 h-12 rounded-full bg-theme-surface border border-theme-border flex items-center justify-center text-theme-muted"
            >
              <span class="icon-[lucide--share-2] h-6 w-6" aria-hidden="true"
              ></span>
            </div>
            <div class="space-y-1">
              <h3 class="font-header font-bold text-lg text-theme-text">
                No shared results yet
              </h3>
              <p class="text-sm text-theme-muted max-w-md mx-auto">
                When you create a shareable link from any generator, the public
                snapshot is remembered here so you can copy or revoke it later.
              </p>
            </div>
            <div>
              <a
                href="{cleanBase}/generators"
                class="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-theme-primary text-theme-bg font-header font-bold text-xs hover:brightness-110 transition-all"
              >
                <span>Explore Generators</span>
                <span
                  class="icon-[lucide--arrow-right] h-4 w-4"
                  aria-hidden="true"
                ></span>
              </a>
            </div>
          </div>
        {:else}
          <div class="flex items-center justify-between gap-2 text-xs">
            <p class="text-theme-text">
              Only results you mark as public appear in the community gallery.
            </p>
            <a
              href="{cleanBase}/shares"
              class="font-header font-bold text-theme-text underline decoration-theme-primary underline-offset-4 hover:opacity-90 shrink-0"
            >
              Browse public gallery
            </a>
          </div>
          <div class="grid gap-4 sm:grid-cols-1">
            {#each sharedGenerators as item (item.shareId)}
              <MyStuffSharedCard
                {item}
                {cleanBase}
                canManage={Boolean(item.managementToken) ||
                  generatorShareService.hasManagementToken(item.shareId)}
                isCopied={copiedShareId === item.shareId}
                isRevoking={revokingShareId === item.shareId}
                revokeError={revokeErrorShareId === item.shareId}
                isTogglingVisibility={togglingShareId === item.shareId}
                visibilityError={visibilityErrorByShareId[item.shareId] ?? null}
                onCopyLink={handleCopyShareLink}
                onRevoke={handleRevokeShare}
                onToggleVisibility={handleToggleShareVisibility}
              />
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>
