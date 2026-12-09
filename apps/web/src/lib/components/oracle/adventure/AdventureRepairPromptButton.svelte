<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { copyTextToClipboard } from "#lib/utils/share-link.js";

  type CopyState = "idle" | "copied" | "error";

  function defaultCopyToClipboard(text: string): Promise<boolean> {
    return copyTextToClipboard(
      text,
      typeof navigator === "undefined" ? undefined : navigator.clipboard,
    );
  }

  let {
    repairPrompt,
    copyToClipboard = defaultCopyToClipboard,
  }: {
    repairPrompt: string;
    copyToClipboard?: (text: string) => Promise<boolean>;
  } = $props();

  let copyState = $state<CopyState>("idle");
  let copyAnnouncement = $state("");
  let copyGeneration = 0;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let isDestroyed = false;

  onDestroy(() => {
    isDestroyed = true;
    clearTimeout(copyTimer);
  });

  $effect(() => {
    void repairPrompt;
    copyGeneration += 1;
    clearTimeout(copyTimer);
    copyTimer = undefined;
    copyState = "idle";
    copyAnnouncement = "";
  });

  async function handleCopyRepairPrompt(): Promise<void> {
    const prompt = repairPrompt;
    if (!prompt) return;
    const current = ++copyGeneration;
    clearTimeout(copyTimer);
    copyTimer = undefined;

    let copied = false;
    try {
      copied = await copyToClipboard(prompt);
    } catch {
      // Treat rejected clipboard calls the same as an unavailable clipboard.
    }

    if (isDestroyed || current !== copyGeneration) return;

    copyAnnouncement = "";
    await tick();
    if (isDestroyed || current !== copyGeneration) return;

    if (copied) {
      copyState = "copied";
      copyAnnouncement = "Repair prompt copied to clipboard.";
      copyTimer = setTimeout(() => {
        if (isDestroyed || current !== copyGeneration) return;
        copyState = "idle";
        copyAnnouncement = "";
        copyTimer = undefined;
      }, 2200);
    } else {
      copyState = "error";
      copyAnnouncement =
        "Could not copy repair prompt. Clipboard access is unavailable or blocked.";
    }
  }
</script>

<div
  class="flex flex-wrap items-center gap-2 pt-0.5"
  data-testid="adventure-repair-prompt-actions"
>
  <button
    type="button"
    data-testid="adventure-copy-repair-prompt"
    onclick={() => void handleCopyRepairPrompt()}
    class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-theme-text/75 bg-theme-surface px-3 py-2 text-xs font-semibold text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
  >
    <span
      class="{copyState === 'copied'
        ? 'icon-[lucide--check]'
        : 'icon-[lucide--copy]'} h-4 w-4 shrink-0"
      aria-hidden="true"
    ></span>
    <span>Copy repair prompt</span>
  </button>
  <span
    role="status"
    aria-live="polite"
    data-testid="adventure-repair-prompt-status"
    class={copyAnnouncement ? "text-xs font-medium text-theme-text" : "sr-only"}
  >
    {copyAnnouncement}
  </span>
</div>
