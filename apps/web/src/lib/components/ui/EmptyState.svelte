<script lang="ts">
  /* eslint-disable svelte/no-useless-mustaches -- Class expressions retain inline ui-check-ignore notes for preserved colours (#5525). */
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
  class="flex flex-col items-center justify-center gap-3 py-10 px-4 text-center"
>
  <span class="{icon} h-8 w-8 text-theme-muted/40" aria-hidden="true"></span>
  <p
    class="text-micro font-bold font-header uppercase tracking-[0.2em] text-theme-muted"
  >
    {headline}
  </p>
  {#if body}
    <p class="text-xs text-theme-text font-body leading-relaxed max-w-[22ch]">
      {body}
    </p>
  {/if}
  {#if cta && onCta}
    <button
      type="button"
      onclick={onCta}
      data-testid={ctaTestId}
      data-help-target={ctaHelpTarget}
      class={// ui-check-ignore: Existing colours preserved; target-size-only change (#5525).
      "mt-1 min-h-11 md:min-h-8 px-3 py-1 text-micro font-bold font-header uppercase tracking-wider rounded border border-theme-primary/40 text-theme-primary hover:bg-theme-primary/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/40"}
    >
      {cta}
    </button>
  {/if}
  {#if secondaryCta && onSecondaryCta}
    <button
      type="button"
      onclick={onSecondaryCta}
      data-testid="empty-state-secondary-cta"
      class={// ui-check-ignore: Existing colours preserved; target-size-only change (#5525).
      "min-h-11 md:min-h-8 px-3 py-1 text-micro font-bold font-header uppercase tracking-wider rounded border border-theme-border text-theme-muted hover:border-theme-primary/40 hover:text-theme-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/40"}
    >
      {secondaryCta}
    </button>
  {/if}
</div>
