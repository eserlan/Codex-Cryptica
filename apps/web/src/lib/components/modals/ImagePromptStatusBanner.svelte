<script lang="ts">
  import type { ImagePromptReviewMeta } from "#lib/stores/ui/modal-ui.svelte.js";
  import type { ImagePromptFallbackReason } from "schema";

  interface Props {
    meta?: ImagePromptReviewMeta;
  }

  let { meta }: Props = $props();

  const FALLBACK_REASON_COPY: Record<ImagePromptFallbackReason, string> = {
    "ai-disabled":
      "AI is off in settings, so this prompt was put together from your notes.",
    "no-context":
      "This entry has no public notes to work from, so this is a basic prompt. Add a description for a better picture.",
    timeout:
      "The AI took too long, so this prompt was put together from your notes. Choose Revise Prompt to try again.",
    "validation-failed":
      "The AI's version didn't pass our checks, so this prompt was put together from your notes. Edit it, or choose Revise Prompt to try again.",
    "upstream-error":
      "The AI couldn't be reached, so this prompt was put together from your notes. Choose Revise Prompt to try again.",
    aborted:
      "The AI rewrite was cancelled, so this prompt was put together from your notes.",
  };

  /** Only what needs attention: a normal, fresh prompt shows no banner. */
  function resolveBanner(current: ImagePromptReviewMeta | undefined) {
    if (!current) return null;

    if (current.enrichmentMode === "deterministic-fallback") {
      const reasonText = current.fallbackReason
        ? FALLBACK_REASON_COPY[current.fallbackReason]
        : "This prompt was put together from your notes, without AI.";
      return {
        kind: "fallback" as const,
        icon: "icon-[lucide--alert-triangle]",
        title: current.isSavedPrompt ? "Basic prompt (saved)" : "Basic prompt",
        detail: reasonText,
        containerClass:
          "border-theme-warning/50 bg-theme-warning/10 text-theme-text",
        iconClass: "text-theme-text",
      };
    }

    if (current.isSavedPrompt) {
      return {
        kind: "saved" as const,
        icon: "icon-[lucide--history]",
        title: "Saved prompt",
        detail:
          "This is the prompt you used last time. Choose Revise Prompt to write a new one from your current notes.",
        containerClass: "border-theme-border bg-theme-bg/40 text-theme-text",
        iconClass: "text-theme-muted",
      };
    }

    return null;
  }

  const banner = $derived(resolveBanner(meta));
</script>

{#if banner}
  <div
    data-testid="image-prompt-status-banner"
    data-status-kind={banner.kind}
    class="mb-3 flex items-start gap-2.5 rounded border px-3 py-2.5 {banner.containerClass}"
  >
    <span
      aria-hidden="true"
      class="mt-0.5 h-4 w-4 shrink-0 {banner.icon} {banner.iconClass}"
    ></span>
    <div class="min-w-0 flex-1">
      <p class="text-xs font-bold uppercase tracking-wider text-theme-text">
        {banner.title}
      </p>
      <p class="mt-0.5 text-xs leading-relaxed text-theme-text">
        {banner.detail}
      </p>
    </div>
  </div>
{/if}
