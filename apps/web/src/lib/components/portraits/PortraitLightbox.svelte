<script lang="ts">
  import { fade, fly } from "svelte/transition";
  import { quintOut } from "svelte/easing";
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { isNpcAncestryCue } from "@codex/adventure-artwork-engine/cues";
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import { basePath } from "#lib/utils/base-path.js";
  import {
    downloadPortraitAsset,
    formatCueLabel,
    formatGenreLabel,
    formatPortraitTitle,
    formatTypeLabel,
    type AncestryCuePredicate,
  } from "./portrait-gallery";

  let {
    asset = null,
    onClose,
    fetchImpl = globalThis.fetch,
    isAncestryCue = isNpcAncestryCue,
  }: {
    asset: ArtworkAsset | null;
    onClose: () => void;
    fetchImpl?: typeof fetch;
    isAncestryCue?: AncestryCuePredicate;
  } = $props();

  let isClosing = $state(false);
  let isDownloading = $state(false);
  let downloadError = $state<string | null>(null);
  let downloadSuccess = $state(false);
  let activeDownloadController: AbortController | null = null;
  let dialogEl = $state<HTMLDivElement | null>(null);

  const cleanBase = $derived(basePath());
  const title = $derived(
    asset ? formatPortraitTitle(asset, isAncestryCue) : "",
  );
  const ancestries = $derived(
    asset ? asset.primaryCues.filter(isAncestryCue) : [],
  );
  const roles = $derived(
    asset ? asset.primaryCues.filter((cue) => !isAncestryCue(cue)) : [],
  );

  function cancelInFlightDownload() {
    if (activeDownloadController) {
      activeDownloadController.abort();
      activeDownloadController = null;
    }
    isDownloading = false;
  }

  function beginClosing() {
    isClosing = true;
    dialogEl?.setAttribute("inert", "");
    dialogEl?.setAttribute("aria-hidden", "true");
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement &&
      dialogEl?.contains(document.activeElement)
    ) {
      document.activeElement.blur();
    }
  }

  function resetClosing() {
    isClosing = false;
    dialogEl?.removeAttribute("inert");
    dialogEl?.removeAttribute("aria-hidden");
  }

  $effect(() => {
    const _currentId = asset?.id ?? null;
    if (_currentId) {
      resetClosing();
    }
    downloadError = null;
    downloadSuccess = false;
    return () => {
      cancelInFlightDownload();
    };
  });

  function handleClose() {
    if (isClosing) return;
    beginClosing();
    cancelInFlightDownload();
    downloadError = null;
    downloadSuccess = false;
    onClose();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (asset && !isClosing && event.key === "Escape") {
      event.preventDefault();
      handleClose();
    }
  }

  function formatDownloadError(error: unknown): string {
    if (error instanceof Error && error.message) {
      return `Direct download failed (${error.message}). Open the full WebP image in a new tab to save it.`;
    }
    return "Direct download failed. Open the full WebP image in a new tab to save it.";
  }

  async function handleDownload() {
    if (!asset || isClosing || isDownloading) return;
    cancelInFlightDownload();
    const controller = new AbortController();
    activeDownloadController = controller;
    isDownloading = true;
    downloadError = null;
    downloadSuccess = false;

    try {
      await downloadPortraitAsset(asset, fetchImpl, controller.signal);
      if (!controller.signal.aborted) downloadSuccess = true;
    } catch (error) {
      if (!controller.signal.aborted) {
        downloadError = formatDownloadError(error);
      }
    } finally {
      if (activeDownloadController === controller) {
        activeDownloadController = null;
        isDownloading = false;
      }
    }
  }
</script>

{#snippet cueBadges(
  items: readonly string[],
  formatFn: (item: string) => string,
  highlighted: boolean,
)}
  {#each items as item (item)}
    <span
      class="rounded-md border px-2 py-0.5 text-xs {highlighted
        ? 'border-theme-primary/40 bg-theme-primary/15 font-medium text-theme-text'
        : 'border-theme-border bg-theme-bg/80 text-theme-text'}"
    >
      {formatFn(item)}
    </span>
  {/each}
{/snippet}

<svelte:window onkeydown={handleKeydown} />

{#if asset}
  <div
    bind:this={dialogEl}
    use:focusTrap
    role="dialog"
    aria-modal="true"
    aria-labelledby="portrait-lightbox-title"
    aria-hidden={isClosing ? "true" : undefined}
    inert={isClosing}
    tabindex="-1"
    transition:fade={{ duration: 200 }}
    onintrostart={() => resetClosing()}
    onoutrostart={() => beginClosing()}
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 sm:p-6 backdrop-blur-sm overflow-y-auto outline-none"
  >
    <button
      type="button"
      aria-label="Close portrait preview backdrop"
      onclick={handleClose}
      class="fixed inset-0 z-0 cursor-default bg-transparent"
      tabindex="-1"
    ></button>

    <div
      transition:fly={{ y: 20, duration: 250, easing: quintOut }}
      class="relative z-10 my-auto w-full max-w-4xl overflow-hidden rounded-2xl border border-theme-border bg-theme-surface text-theme-text shadow-2xl"
      style:background-image="var(--bg-texture-overlay)"
    >
      <button
        type="button"
        onclick={handleClose}
        aria-label="Close portrait preview"
        title="Close"
        class="absolute right-3 top-3 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full border border-theme-text/75 bg-theme-bg text-theme-text hover:bg-theme-surface transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      >
        <span aria-hidden="true" class="icon-[lucide--x] h-4 w-4"></span>
      </button>

      <div class="grid grid-cols-1 md:grid-cols-12">
        <div
          class="md:col-span-6 flex items-center justify-center bg-theme-bg/70 p-4 sm:p-6 border-b md:border-b-0 md:border-r border-theme-border/70"
        >
          <img
            src={asset.variants.display.url}
            alt={asset.alt}
            width={asset.variants.display.width}
            height={asset.variants.display.height}
            decoding="async"
            class="block h-auto max-h-[68vh] w-full max-w-md object-contain rounded-xl shadow-md"
          />
        </div>

        <div
          class="md:col-span-6 flex flex-col justify-between gap-5 p-5 sm:p-6"
        >
          <div class="space-y-4">
            <div class="space-y-1.5 pr-8">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="rounded-full border border-theme-primary/40 bg-theme-primary/15 px-2.5 py-0.5 text-micro font-bold uppercase tracking-wider text-theme-text"
                >
                  {formatTypeLabel(asset.type)}
                </span>
                <span class="font-mono text-micro text-theme-text">
                  {asset.id}
                </span>
              </div>

              <h2
                id="portrait-lightbox-title"
                class="font-header text-2xl font-bold text-theme-text"
              >
                {title}
              </h2>
            </div>

            <p class="text-sm text-theme-text leading-relaxed">
              {asset.alt}
            </p>

            <div class="flex flex-wrap gap-1.5">
              {@render cueBadges(asset.genres, formatGenreLabel, false)}
              {@render cueBadges(ancestries, formatCueLabel, true)}
              {@render cueBadges(roles, formatCueLabel, false)}
              {@render cueBadges(
                asset.demographicCues ?? [],
                formatCueLabel,
                false,
              )}
            </div>

            <div
              class="rounded-xl border border-theme-border/70 bg-theme-bg/60 p-3.5 text-xs text-theme-text space-y-1"
            >
              <p class="font-semibold">
                {asset.provenance.attribution} · {asset.variants.display.width} ×
                {asset.variants.display.height} px WebP
              </p>
              <p class="text-theme-text">
                {asset.provenance.distributionBasis}. Free for personal tabletop
                RPG campaigns, character sheets, virtual tabletops, and Codex
                Cryptica vaults; not for resale or standalone stock
                redistribution.
              </p>
            </div>
          </div>

          <div class="space-y-3 border-t border-theme-border/70 pt-4">
            {#if downloadError}
              <div
                role="alert"
                class="rounded-xl border border-theme-danger/40 bg-theme-danger/10 p-3 text-xs text-theme-text space-y-1.5"
              >
                <p>{downloadError}</p>
                <a
                  href={asset.variants.display.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-1.5 font-semibold text-theme-text underline hover:no-underline"
                >
                  <span
                    aria-hidden="true"
                    class="icon-[lucide--external-link] h-3.5 w-3.5"
                  ></span>
                  Open image in new tab
                </a>
              </div>
            {:else if downloadSuccess}
              <p
                role="status"
                class="text-xs font-semibold text-theme-text flex items-center gap-1.5"
              >
                <span
                  aria-hidden="true"
                  class="icon-[lucide--check-circle-2] h-4 w-4 text-theme-text"
                ></span>
                Downloaded {asset.id}.webp
              </p>
            {/if}

            <button
              type="button"
              onclick={handleDownload}
              disabled={isDownloading}
              class="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-theme-primary px-4 py-2.5 text-sm font-bold text-theme-on-primary hover:brightness-110 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text transition-all cursor-pointer"
            >
              <span aria-hidden="true" class="icon-[lucide--download] h-4 w-4"
              ></span>
              {isDownloading ? "Downloading WebP…" : "Download WebP"}
            </button>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href="{cleanBase}/generators/npc"
                class="inline-flex items-center justify-center gap-1.5 rounded-xl border border-theme-text/60 bg-theme-bg/80 px-3 py-2 text-xs font-semibold text-theme-text hover:bg-theme-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text transition-colors"
              >
                <span
                  aria-hidden="true"
                  class="icon-[lucide--sparkles] h-3.5 w-3.5"
                ></span>
                Generate an NPC
              </a>
              <a
                href="{cleanBase}/"
                class="inline-flex items-center justify-center gap-1.5 rounded-xl border border-theme-text/60 bg-theme-bg/80 px-3 py-2 text-xs font-semibold text-theme-text hover:bg-theme-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text transition-colors"
              >
                <span
                  aria-hidden="true"
                  class="icon-[lucide--castle] h-3.5 w-3.5"
                ></span>
                Use in Codex Cryptica
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
{/if}
