<script lang="ts">
  import { supportsShareVisibility } from "schema";
  import type { SharedGeneratorItem } from "#lib/services/my-stuff/types.js";
  import { trackMyStuffItemOpened } from "#lib/services/my-stuff/my-stuff-tracking.js";

  let {
    item,
    cleanBase,
    canManage,
    isCopied,
    isRevoking,
    revokeError,
    isTogglingVisibility,
    visibilityError,
    onCopyLink,
    onRevoke,
    onToggleVisibility,
  }: {
    item: SharedGeneratorItem;
    cleanBase: string;
    canManage: boolean;
    isCopied: boolean;
    isRevoking: boolean;
    revokeError: boolean;
    isTogglingVisibility: boolean;
    visibilityError: string | null;
    onCopyLink: (item: SharedGeneratorItem) => void;
    onRevoke: (item: SharedGeneratorItem) => void;
    onToggleVisibility: (item: SharedGeneratorItem) => void;
  } = $props();

  const linkLabel = $derived(
    item.hasDescriptiveMetadata === false
      ? "View Shared Page"
      : `View ${item.title} (${item.generatorTitle || item.generatorId})`,
  );
  const canToggleVisibility = $derived(
    canManage &&
      supportsShareVisibility(item) &&
      (item.moderationStatus !== "hidden" || item.isPublic),
  );
  const toggleIcon = $derived.by(() => {
    if (isTogglingVisibility) return "icon-[lucide--loader-2] animate-spin";
    return item.isPublic ? "icon-[lucide--link]" : "icon-[lucide--globe]";
  });
  const toggleText = $derived.by(() => {
    if (isTogglingVisibility) return "Updating...";
    return item.isPublic ? "Make unlisted" : "Make public";
  });
  const copyIcon = $derived(
    isCopied ? "icon-[lucide--check]" : "icon-[lucide--copy]",
  );
  const copyText = $derived(isCopied ? "Copied" : "Copy Link");
  const revokeIcon = $derived(
    isRevoking
      ? "icon-[lucide--loader-2] animate-spin"
      : "icon-[lucide--trash-2]",
  );
  const revokeText = $derived(isRevoking ? "Revoking..." : "Revoke");
</script>

<div
  class="pt-3 border-t border-theme-border/50 flex flex-wrap items-center justify-between gap-3"
>
  <div class="flex items-center gap-2 min-w-0">
    <a
      href="{cleanBase}/share/{item.shareId}"
      class="text-xs font-header font-bold text-theme-text underline decoration-theme-primary underline-offset-4 hover:opacity-90 inline-flex items-center gap-1 min-w-0"
      title={linkLabel}
      onclick={() => trackMyStuffItemOpened("generator_share", item.shareId)}
    >
      <span class="truncate max-w-[220px]">{linkLabel}</span>
      <span
        class="icon-[lucide--external-link] h-3.5 w-3.5 shrink-0"
        aria-hidden="true"
      ></span>
    </a>
  </div>

  <div class="flex flex-wrap items-center gap-2">
    {#if canToggleVisibility}
      <button
        type="button"
        disabled={isTogglingVisibility || isRevoking}
        aria-busy={isTogglingVisibility}
        class="px-3 py-1.5 text-xs font-header font-medium rounded-lg border border-theme-text bg-theme-bg hover:bg-theme-surface transition-colors inline-flex items-center gap-1.5 text-theme-text disabled:cursor-not-allowed"
        onclick={() => onToggleVisibility(item)}
      >
        <span class="{toggleIcon} h-3.5 w-3.5" aria-hidden="true"></span>
        <span>{toggleText}</span>
      </button>
    {/if}

    <button
      type="button"
      class="px-3 py-1.5 text-xs font-header font-medium rounded-lg border border-theme-text bg-theme-bg hover:bg-theme-surface transition-colors inline-flex items-center gap-1.5 text-theme-text"
      onclick={() => onCopyLink(item)}
    >
      <span class="{copyIcon} h-3.5 w-3.5 text-theme-text" aria-hidden="true"
      ></span>
      <span class:font-bold={isCopied}>{copyText}</span>
    </button>

    {#if canManage}
      <button
        type="button"
        disabled={isRevoking || isTogglingVisibility}
        aria-busy={isRevoking}
        class="px-3 py-1.5 text-xs font-header font-medium rounded-lg border border-theme-text text-theme-text hover:underline transition-colors inline-flex items-center gap-1.5 disabled:cursor-not-allowed"
        onclick={() => onRevoke(item)}
      >
        <span class="{revokeIcon} h-3.5 w-3.5" aria-hidden="true"></span>
        <span>{revokeText}</span>
      </button>
    {/if}
  </div>
</div>

{#if visibilityError}
  <p class="text-xs font-medium text-theme-text" role="alert">
    {visibilityError}
  </p>
{/if}
{#if revokeError}
  <p class="text-xs font-medium text-theme-text" role="alert">
    Could not revoke this share. It is still available publicly.
  </p>
{/if}
