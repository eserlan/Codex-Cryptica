<script lang="ts">
  import Button from "./Button.svelte";

  let {
    icon = "icon-[lucide--inbox]",
    headline,
    body,
    cta,
    onCta,
    ctaTestId,
    ctaHelpTarget,
    secondaryCta,
    onSecondaryCta,
  }: {
    icon?: string;
    headline: string;
    body?: string;
    cta?: string;
    onCta?: () => void;
    /** Optional testid for the primary CTA — lets callers target it reliably
     *  (e.g. the onboarding tour) without a generic, ambiguous selector. */
    ctaTestId?: string;
    /** Optional `data-help-target`, so a guide can point at the CTA. */
    ctaHelpTarget?: string;
    secondaryCta?: string;
    onSecondaryCta?: () => void;
  } = $props();
</script>

<div
  class="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center"
>
  <span class="{icon} h-8 w-8 text-theme-text" aria-hidden="true"></span>
  <p class="font-header text-sm font-semibold text-theme-text">
    {headline}
  </p>
  {#if body}
    <p class="max-w-[32ch] font-body text-xs leading-relaxed text-theme-text">
      {body}
    </p>
  {/if}
  {#if cta && onCta}
    <Button
      size="sm"
      variant="primary"
      onclick={onCta}
      data-testid={ctaTestId}
      data-help-target={ctaHelpTarget}
      class="mt-1"
    >
      {cta}
    </Button>
  {/if}
  {#if secondaryCta && onSecondaryCta}
    <Button
      size="sm"
      variant="secondary"
      onclick={onSecondaryCta}
      data-testid="empty-state-secondary-cta"
      class="border-theme-text/60!"
    >
      {secondaryCta}
    </Button>
  {/if}
</div>
