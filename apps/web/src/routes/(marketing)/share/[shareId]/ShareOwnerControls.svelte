<script lang="ts">
  import { supportsShareVisibility, type GeneratorShare } from "schema";

  let {
    share,
    revoking,
    updatingVisibility,
    visibilityError,
    onToggleVisibility,
    onRevoke,
  }: {
    share: GeneratorShare;
    revoking: boolean;
    updatingVisibility: boolean;
    visibilityError: string | null;
    onToggleVisibility: () => void;
    onRevoke: () => void;
  } = $props();

  const hasVisibilityControls = $derived(supportsShareVisibility(share));

  const visibilityLabel = $derived.by(() => {
    if (!hasVisibilityControls) return null;
    if (share.moderationStatus === "hidden") return "Hidden by moderator";
    if (share.isPublic && share.moderationStatus === "pending") {
      return "Pending review";
    }
    if (share.isPublic) return "Public gallery";
    return "Unlisted";
  });
</script>

<div class="mt-5 flex flex-wrap items-center justify-end gap-3 text-xs">
  {#if visibilityLabel}
    <span
      class="inline-flex items-center gap-1 rounded-full border border-theme-border bg-theme-surface px-2.5 py-0.5 text-theme-text"
    >
      {visibilityLabel}
    </span>
  {/if}
  {#if hasVisibilityControls && (share.moderationStatus !== "hidden" || share.isPublic)}
    <button
      type="button"
      onclick={onToggleVisibility}
      disabled={updatingVisibility || revoking}
      aria-busy={updatingVisibility}
      class="rounded border border-theme-text bg-theme-surface px-2.5 py-1 font-medium text-theme-text transition hover:bg-theme-bg disabled:cursor-not-allowed"
    >
      {updatingVisibility
        ? "Updating…"
        : share.isPublic
          ? "Make unlisted"
          : "Make public"}
    </button>
  {/if}
  <button
    type="button"
    onclick={onRevoke}
    disabled={revoking || updatingVisibility}
    class="text-xs text-theme-text underline decoration-theme-border underline-offset-4 hover:decoration-theme-danger disabled:cursor-not-allowed"
  >
    {revoking ? "Revoking…" : "Revoke this share"}
  </button>
</div>
{#if visibilityError}
  <p class="mt-2 text-right text-xs font-medium text-theme-text" role="alert">
    {visibilityError}
  </p>
{/if}
