<script lang="ts">
  import type { MagicEvaluatorStore } from "#lib/stores/magic-evaluator.svelte.js";

  let { store }: { store: MagicEvaluatorStore } = $props();

  function downloadFile(
    content: string,
    filename: string,
    mimeType: string,
  ): void {
    if (
      typeof URL === "undefined" ||
      typeof URL.createObjectURL !== "function"
    ) {
      return;
    }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }
</script>

<div class="space-y-3 border-t border-theme-border/70 pt-4">
  <h3 class="font-header text-base font-bold text-theme-text">
    Keep, export, or save to Vault
  </h3>
  <p class="text-xs leading-relaxed text-theme-text">
    <strong>Save to Vault</strong> creates two linked editable notes on your device
    (the Magic System note and its Evaluation &amp; Revision Log) with no account
    required.
  </p>

  <div class="flex flex-col gap-2.5">
    <button
      type="button"
      disabled={store.isSaving}
      onclick={() => void store.saveToVault()}
      class="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-theme-primary px-4 py-2.5 text-sm font-bold text-theme-on-primary hover:brightness-110 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary transition cursor-pointer"
    >
      <span class="icon-[lucide--folder-plus] h-4 w-4" aria-hidden="true"
      ></span>
      {store.isSaving ? "Preparing Vault draft..." : "Save to Vault"}
    </button>

    <div
      class="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3 gap-2"
    >
      <button
        type="button"
        onclick={() => void store.copyAsMarkdown()}
        class="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-xs font-semibold text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
      >
        <span
          class="{store.copyStatus === 'copied'
            ? 'icon-[lucide--check]'
            : 'icon-[lucide--copy]'} h-3.5 w-3.5"
          aria-hidden="true"
        ></span>
        {store.copyStatus === "copied" ? "Copied" : "Copy as Markdown"}
      </button>

      <button
        type="button"
        onclick={() =>
          downloadFile(
            store.markdownOutput,
            store.exportFilename("md"),
            "text/markdown;charset=utf-8",
          )}
        class="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-xs font-semibold text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
      >
        <span class="icon-[lucide--download] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Download Markdown
      </button>

      <button
        type="button"
        onclick={() =>
          downloadFile(
            store.buildJsonExportString(),
            store.exportFilename("json"),
            "application/json;charset=utf-8",
          )}
        class="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-xs font-semibold text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
      >
        <span class="icon-[lucide--file-json] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Download JSON
      </button>
    </div>
  </div>

  {#if store.saveError}
    <div
      role="alert"
      class="rounded-xl border border-theme-danger bg-theme-bg p-3 text-xs text-theme-text"
    >
      {store.saveError}
    </div>
  {/if}

  {#if store.copyFallbackText}
    <div
      class="space-y-2 rounded-xl border border-theme-border bg-theme-bg p-3"
      data-testid="magic-evaluator-copy-fallback"
    >
      <label
        for="magic-evaluator-copy-fallback-textarea"
        class="block text-xs font-semibold text-theme-text"
      >
        Manual copy fallback — select and copy this Markdown yourself:
      </label>
      <textarea
        id="magic-evaluator-copy-fallback-textarea"
        readonly
        rows="7"
        onfocus={(e) => e.currentTarget.select()}
        class="w-full rounded-lg border border-theme-border-interactive bg-theme-surface p-2 font-mono text-xs text-theme-text"
        >{store.copyFallbackText}</textarea
      >
      <button
        type="button"
        onclick={() => store.closeCopyFallback()}
        class="rounded-lg border border-theme-border-interactive bg-theme-surface px-3 py-1 text-xs font-semibold text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
      >
        Close
      </button>
    </div>
  {/if}
</div>
