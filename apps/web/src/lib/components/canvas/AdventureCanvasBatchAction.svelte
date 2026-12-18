<script lang="ts">
  import { onlineStatus } from "#lib/stores/online.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import type { BatchHydrationProgress } from "./hooks/use-adventure-node-hydration.svelte";

  export interface AdventureBatchActionProps {
    totalCount: number;
    remainingCount: number;
    isRunning?: boolean;
    progress?: BatchHydrationProgress | null;
    lastError?: string | null;
    lastNotice?: string | null;
    onMaterialize: (useAI: boolean) => void | Promise<unknown>;
    onCancel: () => void;
    onDismissStatus?: () => void;
  }

  let {
    totalCount,
    remainingCount,
    isRunning = false,
    progress = null,
    lastError = null,
    lastNotice = null,
    onMaterialize,
    onCancel,
    onDismissStatus,
  }: AdventureBatchActionProps = $props();

  const shouldRender = $derived(
    totalCount > 0 || isRunning || Boolean(lastError) || Boolean(lastNotice),
  );
  const canUseAI = $derived(
    onlineStatus.current &&
      (typeof navigator === "undefined" || navigator.onLine) &&
      !discoveryPolicyStore.aiDisabled,
  );
  const progressLabel = $derived.by(() => {
    if (!progress) return "Hydrating Act I...";
    const title = progress.currentTitle ? `: ${progress.currentTitle}` : "";
    return `Hydrating ${progress.done}/${progress.total}${title}`;
  });
</script>

{#if shouldRender}
  <div
    class="rounded-xl border border-theme-text/75 bg-theme-surface/95 p-2 shadow-lg backdrop-blur-md space-y-1.5 max-w-xs"
    data-testid="adventure-canvas-batch-action"
  >
    {#if isRunning}
      <div class="flex items-center justify-between gap-2">
        <div
          class="inline-flex items-center gap-1.5 min-w-0 text-xs font-medium text-theme-text"
          role="status"
          aria-live="polite"
        >
          <span
            class="icon-[lucide--loader-2] h-3.5 w-3.5 shrink-0 animate-spin"
            aria-hidden="true"
          ></span>
          <span class="truncate">{progressLabel}</span>
        </div>
        <button
          type="button"
          onclick={onCancel}
          class="shrink-0 rounded-lg border border-theme-text/75 bg-theme-surface px-2 py-1 text-xs font-semibold text-theme-text hover:bg-theme-surface-hover transition-colors"
          data-testid="canvas-materialize-cancel"
        >
          Cancel
        </button>
      </div>
    {:else if remainingCount > 0}
      <p
        class="px-1 text-xs text-theme-text leading-snug"
        data-testid="canvas-materialize-ai-disclosure"
      >
        Materialize Act I ({remainingCount}).
        <strong>With AI</strong> sends each node's title, type, role,
        description and public relationships, the adventure genre, the scenario
        title and its player-visible connections to the configured AI model;
        secrets and locked truth stay on your device.
        <strong>Locally</strong> builds them on-device without AI.
      </p>
      <div class="flex gap-1.5">
        <button
          type="button"
          disabled={!canUseAI}
          onclick={() => {
            if (canUseAI) void onMaterialize(true);
          }}
          class="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-theme-primary px-3 py-1.5 text-xs font-semibold text-theme-on-primary shadow-sm hover:ring-2 hover:ring-theme-primary/40 transition-shadow disabled:cursor-not-allowed"
          data-testid="canvas-materialize-act1"
        >
          <span
            class="icon-[lucide--sparkles] h-3.5 w-3.5 shrink-0"
            aria-hidden="true"
          ></span>
          <span>With AI</span>
        </button>
        <button
          type="button"
          onclick={() => {
            void onMaterialize(false);
          }}
          class="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-theme-text/75 bg-theme-surface px-3 py-1.5 text-xs font-semibold text-theme-text hover:bg-theme-surface-hover transition-colors"
          data-testid="canvas-materialize-act1-local"
        >
          <span
            class="icon-[lucide--book-open] h-3.5 w-3.5 shrink-0"
            aria-hidden="true"
          ></span>
          <span>Locally</span>
        </button>
      </div>
    {:else if totalCount > 0}
      <div
        class="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-semibold text-theme-text"
        data-testid="canvas-act1-settled"
      >
        <span
          class="icon-[lucide--check-circle-2] h-3.5 w-3.5 shrink-0"
          aria-hidden="true"
        ></span>
        <span>Act I in Vault ({totalCount})</span>
      </div>
    {/if}

    {#if lastError}
      <div
        class="flex items-start justify-between gap-2 rounded-lg border border-theme-danger bg-theme-surface px-2 py-1.5 text-xs text-theme-text"
        role="alert"
        data-testid="canvas-materialize-error"
      >
        <span>{lastError}</span>
        {#if onDismissStatus}
          <button
            type="button"
            onclick={onDismissStatus}
            aria-label="Dismiss error"
            class="shrink-0 rounded p-0.5 text-theme-text hover:bg-theme-surface-hover"
          >
            <span class="icon-[lucide--x] h-3.5 w-3.5" aria-hidden="true"
            ></span>
          </button>
        {/if}
      </div>
    {:else if lastNotice}
      <div
        class="flex items-start justify-between gap-2 rounded-lg border border-theme-text/75 bg-theme-surface px-2 py-1.5 text-xs text-theme-text"
        role="status"
        aria-live="polite"
        data-testid="canvas-materialize-notice"
      >
        <span>{lastNotice}</span>
        {#if onDismissStatus}
          <button
            type="button"
            onclick={onDismissStatus}
            aria-label="Dismiss status"
            class="shrink-0 rounded p-0.5 text-theme-text hover:bg-theme-surface-hover"
          >
            <span class="icon-[lucide--x] h-3.5 w-3.5" aria-hidden="true"
            ></span>
          </button>
        {/if}
      </div>
    {/if}
  </div>
{/if}
