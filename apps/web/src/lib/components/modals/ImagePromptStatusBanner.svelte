<script lang="ts">
  import type { ImagePromptReviewMeta } from "#lib/stores/ui/modal-ui.svelte.js";
  import type {
    ImagePromptFallbackReason,
    ThemeResolutionSource,
  } from "schema";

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

  const THEME_SOURCE_COPY: Record<ThemeResolutionSource, string> = {
    "entity-override": "Styled from this record's custom art direction.",
    "inherited-override":
      "Styled from inherited art direction on a linked record.",
    "explicit-theme": "Styled from your active vault theme and entity notes.",
    "context-inferred": "Style inferred from the record's genre and setting.",
    "neutral-editorial":
      "Neutral editorial illustration style applied (no theme or genre cues found).",
  };

  function resolveBanner(current: ImagePromptReviewMeta | undefined) {
    if (!current) return null;
    const themeText = current.themeResolutionSource
      ? THEME_SOURCE_COPY[current.themeResolutionSource]
      : "";

    if (current.enrichmentMode === "deterministic-fallback") {
      const reasonText = current.fallbackReason
        ? FALLBACK_REASON_COPY[current.fallbackReason]
        : "This prompt was put together from your notes, without AI.";
      return {
        kind: "fallback" as const,
        icon: "icon-[lucide--alert-triangle]",
        title: current.isSavedPrompt ? "Basic prompt (saved)" : "Basic prompt",
        detail: themeText ? `${reasonText} ${themeText}` : reasonText,
        containerClass:
          "border-theme-warning/50 bg-theme-warning/10 text-theme-text",
        iconClass: "text-theme-text",
      };
    }

    if (current.enrichmentMode === "llm-authored") {
      return {
        kind: "enriched" as const,
        icon: "icon-[lucide--sparkles]",
        title: current.isSavedPrompt
          ? "AI-enriched prompt (saved)"
          : "AI-enriched prompt",
        detail:
          themeText ||
          "Crafted from public entity facts and active art direction.",
        containerClass:
          "border-theme-primary/40 bg-theme-primary/10 text-theme-text",
        iconClass: "text-theme-primary",
      };
    }

    if (current.isSavedPrompt) {
      return {
        kind: "saved" as const,
        icon: "icon-[lucide--history]",
        title: "Saved prompt",
        detail:
          "Reusing the previously saved prompt. Choose Revise Prompt to recompute from current notes and controls.",
        containerClass: "border-theme-border bg-theme-bg/40 text-theme-text",
        iconClass: "text-theme-muted",
      };
    }

    if (!themeText) return null;
    return {
      kind: "info" as const,
      icon: "icon-[lucide--info]",
      title: "Prompt styling",
      detail: themeText,
      containerClass: "border-theme-border bg-theme-bg/40 text-theme-text",
      iconClass: "text-theme-muted",
    };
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
