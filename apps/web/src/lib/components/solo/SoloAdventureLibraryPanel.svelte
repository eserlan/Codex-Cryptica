<script lang="ts">
  import type { SoloSessionIdentity } from "./solo-adventure-eligibility.js";
  import {
    formatSoloLastPlayed,
    SOLO_LIBRARY_PAGE_SIZE,
    type SoloSavedAdventureItem,
  } from "./solo-adventure-saves.js";

  let {
    items,
    missingSave = null,
    hasMore = false,
    loadingMore = false,
    loadMoreError = null,
    hasContinueCard = false,
    onResume,
    onExportBackup,
    onDismissMissingSave,
    onRetryLibrary,
    onLoadMore,
  }: {
    items: SoloSavedAdventureItem[];
    missingSave?: SoloSessionIdentity | null;
    hasMore?: boolean;
    loadingMore?: boolean;
    loadMoreError?: string | null;
    /** True when the top Continue CTA already opens the last-played adventure. */
    hasContinueCard?: boolean;
    onResume: (vaultId: string, sessionId: string) => void;
    onExportBackup: (vaultId: string, sessionId: string) => Promise<void>;
    onDismissMissingSave: () => void;
    onRetryLibrary: () => void;
    onLoadMore?: () => void | Promise<void>;
  } = $props();

  let visibleLimit = $state(SOLO_LIBRARY_PAGE_SIZE);
  let backingUpId = $state<string | null>(null);
  let backupNotice = $state<{
    sessionId: string;
    kind: "success" | "error";
    message: string;
  } | null>(null);

  const visibleItems = $derived(items.slice(0, visibleLimit));
  const hasHiddenLocal = $derived(items.length > visibleLimit);
  const canShowMore = $derived(hasHiddenLocal || hasMore);
  const loadMoreLabel = $derived(
    loadingMore
      ? "Loading…"
      : loadMoreError
        ? "Try again"
        : "Show more adventures",
  );

  function rowMetaLabel(isContinued: boolean, lastPlayed: string): string {
    if (isContinued && lastPlayed) return `Current · ${lastPlayed}`;
    return isContinued ? "Current" : lastPlayed;
  }

  function isContinuedRow(item: SoloSavedAdventureItem): boolean {
    return (
      hasContinueCard &&
      item.isLastPlayed &&
      item.entry.status !== "archived" &&
      item.entry.loadCondition !== "unreadable"
    );
  }

  function handleShowMore(): void {
    const hadHiddenLocal = hasHiddenLocal;
    if (hadHiddenLocal) {
      visibleLimit += SOLO_LIBRARY_PAGE_SIZE;
    } else if (hasMore) {
      visibleLimit = items.length + SOLO_LIBRARY_PAGE_SIZE;
      void onLoadMore?.();
    }
  }

  async function handleBackup(item: SoloSavedAdventureItem): Promise<void> {
    if (backingUpId) return;
    backingUpId = item.entry.id;
    backupNotice = null;
    try {
      await onExportBackup(item.vaultId, item.entry.id);
      backupNotice = {
        sessionId: item.entry.id,
        kind: "success",
        message: "Backup file saved.",
      };
    } catch {
      backupNotice = {
        sessionId: item.entry.id,
        kind: "error",
        message: "Could not save a backup of this adventure right now.",
      };
    } finally {
      backingUpId = null;
    }
  }
</script>

{#snippet missingSaveBanner()}
  {#if missingSave}
    <section
      role="alert"
      data-testid="solo-missing-save-notice"
      class="space-y-3 rounded-xl border border-theme-danger bg-theme-surface p-4 text-theme-text"
    >
      <p class="text-sm leading-relaxed text-theme-text">
        Your last solo adventure save could not be found on this device. Nothing
        was replaced.
      </p>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="inline-flex min-h-11 items-center justify-center rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
          onclick={onRetryLibrary}
        >
          Check again
        </button>
        <button
          type="button"
          class="inline-flex min-h-11 items-center justify-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          onclick={onDismissMissingSave}
        >
          Dismiss
        </button>
      </div>
    </section>
  {/if}
{/snippet}

{#snippet savedItemRow(item: SoloSavedAdventureItem)}
  {@const lastPlayed = formatSoloLastPlayed(item.entry.updatedAt)}
  {@const readable = item.entry.loadCondition !== "unreadable"}
  {@const isContinued = isContinuedRow(item)}
  {@const metaLabel = rowMetaLabel(isContinued, lastPlayed)}
  <li
    class="space-y-3 rounded-xl border border-theme-border bg-theme-surface p-4"
  >
    <div class="space-y-1">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="font-header text-base font-bold text-theme-text">
          {item.entry.title}
        </h3>
        {#if metaLabel}
          <span class="text-xs text-theme-text">{metaLabel}</span>
        {/if}
      </div>
      {#if item.entry.lastLocation}
        <p class="flex items-center gap-1.5 text-sm text-theme-text">
          <span
            aria-hidden="true"
            class="icon-[lucide--map-pin] h-4 w-4 shrink-0"
          ></span>
          <span>{item.entry.lastLocation}</span>
        </p>
      {/if}
      {#if item.entry.loadCondition === "unreadable"}
        <p class="text-sm text-theme-text">
          This save could not be read and has been left untouched.
        </p>
      {:else if item.entry.loadCondition === "migration-recovery"}
        <p class="text-sm text-theme-text">
          Older save format — save a backup before resuming.
        </p>
      {/if}
    </div>

    <div class="flex flex-wrap gap-2">
      {#if readable}
        {#if !isContinued}
          <button
            type="button"
            class="inline-flex min-h-11 items-center justify-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
            data-testid="solo-resume-{item.entry.id}"
            onclick={() => onResume(item.vaultId, item.entry.id)}
          >
            {item.entry.status === "archived" ? "Open record" : "Resume"}
          </button>
        {/if}
        <button
          type="button"
          class="inline-flex min-h-11 items-center justify-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-theme-border"
          data-testid="solo-backup-{item.entry.id}"
          disabled={backingUpId !== null}
          onclick={() => void handleBackup(item)}
        >
          {backingUpId === item.entry.id ? "Saving…" : "Save backup"}
        </button>
      {/if}
    </div>

    {#if backupNotice?.sessionId === item.entry.id}
      <p
        role={backupNotice.kind === "error" ? "alert" : "status"}
        class="text-sm text-theme-text"
      >
        {backupNotice.message}
      </p>
    {/if}
  </li>
{/snippet}

<div class="space-y-4">
  {@render missingSaveBanner()}

  {#if items.length > 0}
    <section
      aria-label="Saved solo adventures"
      data-testid="solo-saved-adventures-list"
      class="space-y-3"
    >
      <h2
        class="font-header text-sm font-bold uppercase tracking-wide text-theme-text"
      >
        Saved on this device
      </h2>
      <ul class="space-y-3">
        {#each visibleItems as item (`${item.vaultId}:${item.entry.id}`)}
          {@render savedItemRow(item)}
        {/each}
      </ul>
      {#if loadMoreError}
        <p
          role="alert"
          data-testid="solo-load-more-error"
          class="text-sm text-theme-text"
        >
          {loadMoreError}
        </p>
      {/if}
      {#if canShowMore}
        <button
          type="button"
          class="inline-flex min-h-11 items-center justify-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-theme-border"
          data-testid="solo-load-more-adventures"
          disabled={loadingMore}
          onclick={handleShowMore}
        >
          {loadMoreLabel}
        </button>
      {/if}
    </section>
  {/if}

  <p
    class="text-xs leading-relaxed text-theme-text"
    data-testid="solo-device-storage-notice"
  >
    Saves stay on this device. Use Save backup on any adventure to keep a copy.
  </p>
</div>
