<script lang="ts">
  import { isOracleDiagnosticsEnabled } from "#lib/config/oracle-diagnostics.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

  let {
    isGuest = false,
    enabled,
    turnCount = 0,
    onGetSnapshot,
    copyToClipboard,
    onError,
  }: {
    isGuest?: boolean;
    enabled?: boolean;
    turnCount?: number;
    onGetSnapshot: () => string | null;
    copyToClipboard?: (text: string) => Promise<void>;
    onError?: (message: string) => void;
  } = $props();

  let copied = $state(false);
  let resetTimer: ReturnType<typeof setTimeout> | null = null;

  const isVisible = $derived(
    !isGuest && (enabled ?? isOracleDiagnosticsEnabled({ isGuest })),
  );
  const isDisabled = $derived(turnCount <= 0);
  const tooltip = $derived(
    isDisabled
      ? "Send an Oracle message first to capture session diagnostics"
      : `Copy Oracle diagnostics JSON (${turnCount} ${turnCount === 1 ? "turn" : "turns"})`,
  );

  $effect(() => {
    return () => {
      if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }
    };
  });

  async function handleCopy() {
    if (!isVisible) return;
    if (isDisabled) {
      notificationStore.notify(
        "Send an Oracle message first to capture session diagnostics",
        "info",
      );
      return;
    }

    const json = onGetSnapshot();
    if (!json) return;

    try {
      if (copyToClipboard) {
        await copyToClipboard(json);
      } else if (
        typeof navigator !== "undefined" &&
        navigator.clipboard?.writeText
      ) {
        await navigator.clipboard.writeText(json);
      } else {
        throw new Error("Clipboard API unavailable");
      }

      copied = true;
      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        copied = false;
        resetTimer = null;
      }, 2000);
    } catch (err) {
      const detail =
        err instanceof Error ? err.message : "Clipboard unavailable";
      const message = `Failed to copy Oracle diagnostics: ${detail}`;
      if (onError) {
        onError(message);
      } else {
        notificationStore.notify(message, "error");
      }
    }
  }
</script>

{#if isVisible}
  <button
    type="button"
    data-testid="copy-oracle-diagnostics"
    onclick={() => void handleCopy()}
    aria-disabled={isDisabled}
    title={tooltip}
    aria-label={copied
      ? "Oracle diagnostics copied"
      : "Copy Oracle Diagnostics"}
    class="inline-flex items-center gap-1 rounded-full border bg-theme-surface px-2.5 py-1 text-xs transition-colors {isDisabled
      ? 'cursor-not-allowed border-theme-border text-theme-text-muted'
      : 'border-theme-primary text-theme-text hover:border-theme-primary'}"
  >
    {#if copied}
      <span class="icon-[lucide--check] h-3.5 w-3.5" aria-hidden="true"></span>
      <span>Copied</span>
    {:else}
      <span class="icon-[lucide--bug] h-3.5 w-3.5" aria-hidden="true"></span>
      <span>Diagnostics</span>
    {/if}
  </button>
{/if}
