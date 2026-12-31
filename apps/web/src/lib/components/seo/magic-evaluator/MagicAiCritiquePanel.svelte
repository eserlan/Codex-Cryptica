<script lang="ts">
  import { preloadTurnstile } from "#lib/services/publishing/turnstile.js";
  import type { MagicEvaluatorStore } from "#lib/stores/magic-evaluator.svelte.js";
  import MagicAiCritiqueResult from "./MagicAiCritiqueResult.svelte";

  let { store }: { store: MagicEvaluatorStore } = $props();

  const isBusy = $derived(store.aiState === "loading");
  const isOnline = $derived(store.online);

  function prewarmOnInteract() {
    if (store.aiConsentGranted && isOnline) {
      void preloadTurnstile();
    }
  }
</script>

<section
  aria-labelledby="magic-ai-heading"
  onfocusin={prewarmOnInteract}
  onpointerenter={prewarmOnInteract}
  class="rounded-2xl border border-theme-border bg-theme-surface p-5 sm:p-6 shadow-md space-y-4"
>
  <div class="space-y-1">
    <p
      class="font-mono text-xs font-bold uppercase tracking-[0.2em] text-theme-text"
    >
      Optional AI second opinion
    </p>
    <h2
      id="magic-ai-heading"
      class="font-header text-lg font-bold text-theme-text"
    >
      Ask AI to test for blind spots
    </h2>
    <p class="text-xs leading-relaxed text-theme-text">
      Everything above runs locally in your browser. If you want an extra
      critique, this step sends your magic system profile and self-assessment
      notes to Google's Gemini API to surface possible loopholes and open
      questions. Codex analytics do not collect your text. Avoid submitting
      sensitive information.
    </p>
  </div>

  {#if !isOnline}
    <p
      role="status"
      class="rounded-xl border border-theme-border bg-theme-bg p-3 text-xs leading-relaxed text-theme-text"
    >
      You appear to be offline. Reconnect if you want an AI second opinion — all
      deterministic diagnostics, exports, and Save to Vault still work offline.
    </p>
  {/if}

  <label
    class="flex items-start gap-2.5 rounded-xl border border-theme-border-interactive bg-theme-bg p-3 text-xs leading-relaxed text-theme-text cursor-pointer"
  >
    <input
      type="checkbox"
      checked={store.aiConsentGranted}
      disabled={isBusy}
      onchange={(e) => store.setAiConsent(e.currentTarget.checked)}
      class="mt-0.5 h-4 w-4 shrink-0 accent-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    />
    <span>
      I understand that my current magic system notes will be sent to Google's
      Gemini API for this optional check.
    </span>
  </label>

  <div class="flex flex-wrap items-center gap-2.5">
    <button
      type="button"
      disabled={!store.aiConsentGranted ||
        !isOnline ||
        isBusy ||
        !store.hasContent}
      aria-busy={isBusy}
      onclick={() => void store.requestAiCritique()}
      class="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-theme-border-interactive bg-theme-bg px-3.5 py-2 text-xs font-semibold text-theme-text hover:border-theme-primary disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
    >
      {#if isBusy}
        <span
          class="icon-[lucide--loader-2] h-4 w-4 animate-spin"
          aria-hidden="true"
        ></span>
      {:else}
        <span class="icon-[lucide--sparkles] h-4 w-4" aria-hidden="true"></span>
      {/if}
      {isBusy ? "Checking draft..." : "Ask AI for a second opinion"}
    </button>

    {#if isBusy}
      <button
        type="button"
        onclick={() => store.cancelAiRequest()}
        class="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-xs font-semibold text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
      >
        Cancel
      </button>
    {/if}

    {#if store.aiCritique && !isBusy}
      <button
        type="button"
        onclick={() => store.dismissAiCritique()}
        class="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-xs font-semibold text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
      >
        Dismiss suggestions
      </button>
    {/if}
  </div>

  {#if store.aiError}
    <div
      role="alert"
      class="rounded-xl border border-theme-danger bg-theme-bg p-3 text-xs text-theme-text"
    >
      {store.aiError}
    </div>
  {/if}

  {#if store.aiCritique}
    <MagicAiCritiqueResult
      critique={store.aiCritique}
      onAdoptQuestion={(dimensionId, question) =>
        store.adoptAiQuestion(dimensionId, question)}
    />
  {/if}
</section>
