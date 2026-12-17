<script lang="ts">
  import { supportsShareVisibility } from "schema";
  import type { SharedGeneratorItem } from "#lib/services/my-stuff/types.js";
  import { trackMyStuffItemOpened } from "#lib/services/my-stuff/my-stuff-tracking.js";
  import MyStuffShareActions from "./MyStuffShareActions.svelte";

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

  const visibilityBadge = $derived.by(() => {
    if (!supportsShareVisibility(item)) return null;
    if (item.moderationStatus === "hidden") {
      return {
        label: "Hidden by moderator",
        icon: "icon-[lucide--eye-off]",
        classes:
          "border-theme-danger font-semibold text-theme-text bg-theme-bg",
      };
    }
    if (item.isPublic && item.moderationStatus === "pending") {
      return {
        label: "Pending review",
        icon: "icon-[lucide--clock]",
        classes: "border-theme-border text-theme-text bg-theme-bg",
      };
    }
    if (item.isPublic) {
      return {
        label: "Public gallery",
        icon: "icon-[lucide--globe]",
        classes:
          "border-theme-primary font-semibold text-theme-text bg-theme-bg",
      };
    }
    return {
      label: "Unlisted",
      icon: "icon-[lucide--link]",
      classes: "border-theme-border text-theme-text bg-theme-bg",
    };
  });

  function formatDate(isoString: string): string {
    try {
      const date = new Date(isoString);
      return date.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    } catch {
      return isoString;
    }
  }
</script>

<article
  class="p-5 rounded-xl border border-theme-border bg-theme-surface hover:border-theme-primary/40 transition-all space-y-3"
>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex flex-wrap items-center gap-2">
      <span
        class="px-2.5 py-0.5 text-meta font-mono font-medium rounded-full bg-theme-bg border border-theme-border text-theme-text"
      >
        {item.generatorTitle || item.generatorId}
      </span>
      {#if visibilityBadge}
        <span
          class="inline-flex items-center gap-1 px-2.5 py-0.5 text-meta font-medium rounded-full border {visibilityBadge.classes}"
        >
          <span class="{visibilityBadge.icon} h-3 w-3" aria-hidden="true"
          ></span>
          <span>{visibilityBadge.label}</span>
        </span>
      {/if}
    </div>
    <span class="text-xs text-theme-text">
      {formatDate(item.createdAt)}
    </span>
  </div>

  <div class="space-y-1">
    <h2 class="font-header text-lg font-bold text-theme-text">
      <a
        href="{cleanBase}/share/{item.shareId}"
        class="hover:underline transition-colors"
        onclick={() => trackMyStuffItemOpened("generator_share", item.shareId)}
      >
        {item.title}
      </a>
    </h2>
    {#if item.excerpt}
      <p class="text-xs sm:text-sm text-theme-text line-clamp-2">
        {item.excerpt}
      </p>
    {/if}
  </div>

  <MyStuffShareActions
    {item}
    {cleanBase}
    {canManage}
    {isCopied}
    {isRevoking}
    {revokeError}
    {isTogglingVisibility}
    {visibilityError}
    {onCopyLink}
    {onRevoke}
    {onToggleVisibility}
  />
</article>
