<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import { basePath } from "#lib/utils/base-path.js";
  import GeneratorIntroPanel from "../GeneratorIntroPanel.svelte";
  import GeneratorOfflineNotice from "./GeneratorOfflineNotice.svelte";
  import GeneratorSubmitControls from "./GeneratorSubmitControls.svelte";

  const cleanBase = basePath();

  let {
    canonicalPath,
    eyebrow,
    showGeneratorSwitcher,
    introTitle,
    introText,
    labels,
    inputHint,
    backHref,
    backLabel,
    formFields,
    onGenerate,
    onQuickRoll = undefined,
    isBusy,
    isOnline,
    aiModeRequired,
    aiDataNotice,
    aiToggleScope,
    offlineMessage,
    showSubmitButton,
    generationReady = true,
    generationSetupError = false,
    onRetryGenerationSetup = () => {},
    busyLabel,
    generateLabel,
    generatedSingular,
    useAI = $bindable(true),
    errorMessage,
    copyError,
  }: {
    canonicalPath?: string;
    eyebrow: string;
    showGeneratorSwitcher: boolean;
    introTitle: string;
    introText: string;
    labels: string[];
    inputHint?: string;
    backHref?: string;
    backLabel?: string;
    formFields: Snippet<[() => void, boolean]>;
    onGenerate: () => void;
    onQuickRoll?: () => void;
    isBusy: boolean;
    isOnline: boolean;
    aiModeRequired: boolean;
    aiDataNotice?: string;
    aiToggleScope?: string;
    offlineMessage?: string;
    showSubmitButton: boolean;
    generationReady?: boolean;
    generationSetupError?: boolean;
    onRetryGenerationSetup?: () => void;
    busyLabel?: string;
    generateLabel?: string;
    generatedSingular: string;
    useAI?: boolean;
    errorMessage: string | null;
    copyError: boolean;
  } = $props();

  let formElement = $state<HTMLFormElement | null>(null);
  let formSurpriseButton = $state<HTMLButtonElement | null>(null);

  function findFormSurpriseButton(
    form: HTMLFormElement | null,
  ): HTMLButtonElement | null {
    if (!form) return null;
    const buttons = form.querySelectorAll<HTMLButtonElement>(
      'button[type="button"]:not([data-testid="mobile-quick-roll-button"])',
    );
    for (const button of buttons) {
      const label = button.textContent?.replace(/\s+/g, " ").trim() ?? "";
      if (/^surprise me$/i.test(label)) {
        return button;
      }
    }
    return null;
  }

  $effect(() => {
    void canonicalPath;
    const form = formElement;
    let active = true;
    const syncFormSurpriseButton = () => {
      if (!active) return;
      const next = findFormSurpriseButton(form);
      if (next !== untrack(() => formSurpriseButton)) {
        formSurpriseButton = next;
      }
    };
    syncFormSurpriseButton();
    if (!form || typeof MutationObserver === "undefined") {
      return () => {
        active = false;
      };
    }
    const observer = new MutationObserver(() => {
      syncFormSurpriseButton();
    });
    observer.observe(form, { childList: true, subtree: true });
    return () => {
      active = false;
      observer.disconnect();
    };
  });

  const hasQuickRoll = $derived(
    showSubmitButton && Boolean(onQuickRoll || formSurpriseButton),
  );
  const isQuickRollDisabled = $derived(
    isBusy || !generationReady || (aiModeRequired && !isOnline),
  );

  function handleQuickRoll() {
    if (isQuickRollDisabled) return;
    if (onQuickRoll) {
      onQuickRoll();
      return;
    }
    formSurpriseButton?.click();
  }
</script>

<div
  class="p-6 bg-theme-surface/40 border border-theme-border/60 rounded-2xl shadow-sm"
>
  <GeneratorIntroPanel
    {canonicalPath}
    {eyebrow}
    {showGeneratorSwitcher}
    {introTitle}
    {introText}
    {labels}
    {inputHint}
    {backHref}
    {backLabel}
  />

  <GeneratorOfflineNotice {isOnline} {aiModeRequired} {offlineMessage} />

  <form
    bind:this={formElement}
    class="generator-form space-y-4"
    action={canonicalPath ? `${cleanBase}${canonicalPath}` : undefined}
    method={canonicalPath ? "GET" : undefined}
    onsubmit={(event) => {
      event.preventDefault();
      if (showSubmitButton && generationReady) onGenerate();
    }}
  >
    {#if hasQuickRoll}
      <div class="lg:hidden">
        <button
          type="button"
          data-testid="mobile-quick-roll-button"
          disabled={isQuickRollDisabled}
          aria-busy={isBusy}
          title="Randomize options and generate a draft in one tap"
          onclick={handleQuickRoll}
          class="w-full min-h-11 min-w-11 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-theme-text/80 bg-theme-surface/60 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-theme-text transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-text enabled:hover:border-theme-primary enabled:hover:bg-theme-primary enabled:hover:text-theme-on-primary disabled:cursor-not-allowed disabled:bg-theme-surface/30 disabled:text-theme-text"
        >
          {#if isBusy}
            <span
              class="icon-[lucide--loader-2] h-4 w-4 animate-spin"
              aria-hidden="true"
            ></span>
            {busyLabel ?? "Forging..."}
          {:else}
            <span class="icon-[lucide--dices] h-4 w-4" aria-hidden="true"
            ></span>
            Surprise Me
          {/if}
        </button>
      </div>
    {/if}
    {@render formFields(onGenerate, isBusy)}
    <GeneratorSubmitControls
      {isBusy}
      {isOnline}
      {aiModeRequired}
      {showSubmitButton}
      {generationReady}
      {generationSetupError}
      {onRetryGenerationSetup}
      {busyLabel}
      {generateLabel}
      {generatedSingular}
      {aiDataNotice}
      {aiToggleScope}
      bind:useAI
    />
  </form>

  {#if errorMessage}
    <div
      class="mt-4 p-3 border border-red-500/30 bg-red-500/10 rounded-xl text-red-400 text-xs"
    >
      {errorMessage}
    </div>
  {/if}
  {#if copyError}
    <div
      class="mt-4 text-xs text-theme-danger"
      role="status"
      aria-live="polite"
    >
      Could not copy
    </div>
  {/if}

  <!-- Related links moved to bottom discover section -->
</div>

<style>
  /* Generator-specific fields are supplied as snippets; keep their typography
     consistent here even when a field component uses compact utility classes. */
  .generator-form :global(input:not([type="checkbox"]):not([type="radio"])),
  .generator-form :global(select),
  .generator-form :global(textarea) {
    font-size: 1rem;
  }

  .generator-form :global(label),
  .generator-form :global(summary),
  .generator-form :global(button),
  .generator-form :global(p) {
    font-size: 0.875rem;
    line-height: 1.5;
  }
</style>
