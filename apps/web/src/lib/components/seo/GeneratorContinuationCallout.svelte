<script lang="ts">
  import { onMount } from "svelte";
  import {
    observeCtaImpression,
    type CtaImpressionGuard,
  } from "#lib/actions/observeCtaImpression.js";
  import {
    trackPublicGeneratorCtaImpression,
    type PublicGeneratorCtaImpressionInput,
    type PublicGeneratorCtaMetadata,
  } from "#lib/services/analytics/zaraz-analytics.js";
  import {
    getContinuationCtaAnalytics,
    type GeneratorContinuationConfig,
  } from "./generator-continuation";

  let {
    config,
    generatorType = undefined,
    ctaImpressionEnabled = Boolean(generatorType),
    resultIdentity = null,
    impressionGuard = undefined,
    onImpression = trackPublicGeneratorCtaImpression,
    disabled = false,
    isSaving = false,
    saveError = null,
    onSaveToCodex,
  }: {
    config: GeneratorContinuationConfig;
    generatorType?: string;
    ctaImpressionEnabled?: boolean;
    resultIdentity?: object | number | string | null;
    impressionGuard?: CtaImpressionGuard;
    onImpression?: (input: PublicGeneratorCtaImpressionInput) => void;
    disabled?: boolean;
    isSaving?: boolean;
    saveError?: string | null;
    onSaveToCodex: (cta?: PublicGeneratorCtaMetadata) => void;
  } = $props();

  const fallbackResultIdentity = {};
  let detailsOpen = $state(false);
  let isNearResult = $derived(config.placement === "near-result");
  let ctaAnalytics = $derived(getContinuationCtaAnalytics(config));
  let effectiveResultIdentity = $derived(
    resultIdentity ?? fallbackResultIdentity,
  );
  let primaryCapabilities = $derived(config.capabilities.slice(0, 2));
  let extraCapabilities = $derived(config.capabilities.slice(2));

  onMount(() => {
    if (typeof window.matchMedia !== "function") return;
    detailsOpen = window.matchMedia("(min-width: 768px)").matches;
  });
</script>

{#snippet primaryActionBar()}
  <div
    data-testid="continuation-primary-action"
    class="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
  >
    <button
      type="button"
      id="save-to-codex-btn"
      onclick={() => onSaveToCodex(ctaAnalytics)}
      use:observeCtaImpression={{
        enabled: ctaImpressionEnabled && !disabled && Boolean(generatorType),
        resultIdentity: effectiveResultIdentity,
        generatorType: generatorType ?? "",
        placement: ctaAnalytics.placement,
        variant: ctaAnalytics.variant,
        impressionGuard,
        onImpression,
      }}
      disabled={disabled || isSaving}
      aria-busy={isSaving}
      class="inline-flex min-h-[44px] w-full min-w-0 max-w-full shrink-0 items-center justify-center gap-2 whitespace-normal rounded-xl bg-theme-primary px-5 py-2.5 font-header text-sm font-bold uppercase tracking-wider text-theme-on-primary shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:ring-offset-2 focus-visible:ring-offset-theme-bg disabled:cursor-not-allowed disabled:opacity-100 sm:w-auto"
    >
      <span
        class="icon-[lucide--arrow-right] h-4 w-4 shrink-0"
        aria-hidden="true"
      ></span>
      {config.ctaLabel}
    </button>

    <p class="flex items-center gap-1.5 text-sm text-theme-text leading-snug">
      <span
        class="icon-[lucide--hard-drive] h-4 w-4 shrink-0 text-theme-text"
        aria-hidden="true"
      ></span>
      <span>{config.localFirstNotice}</span>
    </p>
  </div>

  {#if saveError}
    <div
      role="alert"
      class="flex items-start gap-2 rounded-xl border border-theme-danger/40 bg-theme-danger/10 p-3 text-sm text-theme-text"
    >
      <span
        class="icon-[lucide--alert-circle] mt-0.5 h-4 w-4 shrink-0 text-theme-text"
        aria-hidden="true"
      ></span>
      <span>{saveError}</span>
    </div>
  {/if}
{/snippet}

<aside
  aria-labelledby="generator-continuation-heading"
  data-testid="generator-continuation-callout"
  class="{isNearResult
    ? 'mb-5 md:mb-6'
    : 'mt-8'} rounded-2xl border border-theme-primary/30 bg-theme-surface/50 p-3.5 md:p-6 shadow-sm"
>
  <div class="flex flex-col gap-3 md:gap-4">
    {#if isNearResult}
      {@render primaryActionBar()}
    {/if}

    <div
      class={isNearResult
        ? "space-y-2.5 border-t border-theme-primary/20 pt-3 md:space-y-3 md:pt-4"
        : "space-y-2.5 md:space-y-3"}
    >
      <div class="flex items-center gap-2 text-theme-text">
        <span
          class="icon-[lucide--book-plus] h-4 w-4 md:h-5 md:w-5 shrink-0"
          aria-hidden="true"
        ></span>
        <h3
          id="generator-continuation-heading"
          class="font-header text-base md:text-xl font-bold text-theme-text leading-snug"
        >
          {config.headline}
        </h3>
      </div>

      <ul class="space-y-1.5 md:space-y-2 text-sm md:text-base text-theme-text">
        {#each primaryCapabilities as capability (capability)}
          <li class="flex items-start gap-2">
            <span
              class="icon-[lucide--check] mt-0.5 h-4 w-4 md:mt-1 md:h-5 md:w-5 shrink-0 text-theme-primary"
              aria-hidden="true"
            ></span>
            <span class="min-w-0 leading-snug md:leading-relaxed"
              >{capability}</span
            >
          </li>
        {/each}
      </ul>

      <details
        bind:open={detailsOpen}
        data-testid="continuation-details"
        class="group rounded-xl border border-theme-border/40 bg-theme-bg/30 px-3 py-1"
      >
        <summary
          class="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-theme-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:ring-offset-2 focus-visible:ring-offset-theme-bg rounded-lg"
        >
          <span>How your local Codex stores this</span>
          <span
            class="icon-[lucide--chevron-down] h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
            aria-hidden="true"
          ></span>
        </summary>
        <div class="space-y-2 pb-2.5 pt-1 text-sm md:text-base text-theme-text">
          <p class="leading-relaxed">
            {config.summary}
          </p>
          {#if extraCapabilities.length > 0}
            <ul class="space-y-1.5">
              {#each extraCapabilities as capability (capability)}
                <li class="flex items-start gap-2">
                  <span
                    class="icon-[lucide--check] mt-0.5 h-4 w-4 shrink-0 text-theme-primary"
                    aria-hidden="true"
                  ></span>
                  <span class="min-w-0 leading-snug">{capability}</span>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      </details>
    </div>

    {#if !isNearResult}
      <div class="pt-1">
        {@render primaryActionBar()}
      </div>
    {/if}
  </div>
</aside>
