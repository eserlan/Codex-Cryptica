<script lang="ts">
  import type { SoloRecoveryState } from "#lib/components/solo/solo-adventure-eligibility.js";

  let {
    recovery,
    hasPersonalKey,
    busy = false,
    onEnableAi,
    onSaveApiKey,
    onUseSharedAi,
    onRetry,
    onReload,
    onDismiss,
    rootTestId = "solo-adventure-recovery",
    testIdPrefix = "solo-recovery",
    keyInputId = `${testIdPrefix}-api-key`,
  }: {
    recovery: SoloRecoveryState;
    hasPersonalKey: boolean;
    busy?: boolean;
    onEnableAi: () => void;
    onSaveApiKey: (key: string) => Promise<boolean>;
    onUseSharedAi: () => Promise<void>;
    onRetry: () => Promise<void>;
    onReload: () => Promise<void>;
    onDismiss: () => void;
    rootTestId?: string;
    testIdPrefix?: string;
    keyInputId?: string;
  } = $props();

  let keyFormExpanded = $state(false);
  let keyInput = $state("");
  let showKey = $state(false);
  let savingKey = $state(false);
  let keyError = $state<string | null>(null);

  const showKeyForm = $derived(
    recovery.canConfigureKey &&
      (recovery.kind === "credentials" || keyFormExpanded),
  );

  async function handleSaveKey(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (savingKey) return;
    const trimmed = keyInput.trim();
    if (!trimmed) {
      keyError = "Enter a valid API key.";
      return;
    }
    savingKey = true;
    keyError = null;
    try {
      const saved = await onSaveApiKey(trimmed);
      if (saved) {
        keyInput = "";
        keyFormExpanded = false;
      } else {
        keyError = "Enter a valid API key.";
      }
    } catch {
      keyError = "Couldn't save your API key on this device. Try again.";
    } finally {
      savingKey = false;
    }
  }
</script>

{#snippet recoveryActions()}
  <div class="flex flex-wrap gap-2">
    {#if recovery.canEnableAi}
      <button
        type="button"
        class="inline-flex min-h-11 items-center justify-center rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
        data-testid={`${testIdPrefix}-enable-ai`}
        disabled={busy}
        onclick={onEnableAi}
      >
        Turn AI on
      </button>
    {/if}

    {#if recovery.canReload}
      <button
        type="button"
        class="inline-flex min-h-11 items-center justify-center rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
        data-testid={`${testIdPrefix}-reload`}
        disabled={busy}
        onclick={() => void onReload()}
      >
        Reload latest story
      </button>
    {/if}

    {#if recovery.canRetry}
      <button
        type="button"
        class="inline-flex min-h-11 items-center justify-center rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
        data-testid={`${testIdPrefix}-retry`}
        disabled={busy}
        onclick={() => void onRetry()}
      >
        Try again
      </button>
    {/if}

    {#if recovery.canUseSharedAi}
      <button
        type="button"
        class="inline-flex min-h-11 items-center justify-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-theme-border"
        data-testid={`${testIdPrefix}-use-shared-ai`}
        disabled={busy || savingKey}
        onclick={() => void onUseSharedAi()}
      >
        Use free shared AI
      </button>
    {/if}

    {#if recovery.canConfigureKey && recovery.kind !== "credentials"}
      <button
        type="button"
        class="inline-flex min-h-11 items-center justify-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-theme-border"
        data-testid={`${testIdPrefix}-toggle-key`}
        aria-expanded={showKeyForm}
        disabled={busy}
        onclick={() => {
          keyFormExpanded = !keyFormExpanded;
          keyError = null;
        }}
      >
        {hasPersonalKey ? "Update personal API key" : "Use personal API key"}
      </button>
    {/if}

    {#if !recovery.canEnableAi}
      <button
        type="button"
        class="inline-flex min-h-11 items-center justify-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        data-testid={`${testIdPrefix}-dismiss`}
        onclick={onDismiss}
      >
        Dismiss
      </button>
    {/if}
  </div>
{/snippet}

{#snippet apiKeyForm()}
  <form
    class="space-y-2 border-t border-theme-border pt-3"
    onsubmit={(event) => void handleSaveKey(event)}
  >
    <label for={keyInputId} class="block text-sm font-medium text-theme-text">
      Personal API key
    </label>
    <div class="flex flex-wrap items-center gap-2">
      <div class="relative min-w-0 flex-1">
        <input
          id={keyInputId}
          type={showKey ? "text" : "password"}
          autocomplete="off"
          placeholder="Paste your API key…"
          data-testid={`${testIdPrefix}-api-key-input`}
          class="min-h-11 w-full rounded-md border border-theme-text/75 bg-theme-bg px-3 pr-11 text-sm text-theme-text placeholder:text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          bind:value={keyInput}
          disabled={savingKey}
        />
        <button
          type="button"
          class="absolute right-0 top-0 inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          aria-label={showKey ? "Hide API key" : "Show API key"}
          onclick={() => (showKey = !showKey)}
        >
          <span
            aria-hidden="true"
            class={showKey
              ? "icon-[lucide--eye-off] h-4 w-4"
              : "icon-[lucide--eye] h-4 w-4"}
          ></span>
        </button>
      </div>
      <button
        type="submit"
        class="inline-flex min-h-11 items-center justify-center rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
        data-testid={`${testIdPrefix}-save-key`}
        disabled={savingKey || !keyInput.trim()}
      >
        {savingKey ? "Saving…" : "Save key"}
      </button>
    </div>
    {#if keyError}
      <p class="text-sm text-theme-text" role="alert">{keyError}</p>
    {/if}
  </form>
{/snippet}

<section
  role="alert"
  data-testid={rootTestId}
  class="space-y-3 rounded-xl border border-theme-danger bg-theme-surface p-4 text-theme-text"
>
  <div class="space-y-1">
    <h2 class="font-header text-base font-bold text-theme-text">
      {recovery.title}
    </h2>
    <p class="text-sm leading-relaxed text-theme-text">{recovery.message}</p>
  </div>
  {@render recoveryActions()}
  {#if showKeyForm}
    {@render apiKeyForm()}
  {/if}
</section>
