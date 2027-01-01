<script lang="ts">
  let {
    busy = null,
    error = null,
    onExportJson,
    onSaveAndPlay,
  }: {
    busy?: "export" | "play" | null;
    error?: string | null;
    onExportJson?: () => void;
    onSaveAndPlay?: () => void;
  } = $props();
</script>

{#if onExportJson}
  <div class="pointer-events-auto flex flex-wrap items-center gap-1.5">
    <button
      type="button"
      onclick={onExportJson}
      disabled={busy !== null}
      aria-busy={busy === "export"}
      title="Export Adventure JSON v1"
      data-testid="canvas-export-adventure-v1"
      class="h-8 bg-theme-surface backdrop-blur-md border border-theme-text/75 px-2.5 shadow-sm transition-all hover:border-theme-primary text-theme-text flex items-center gap-1.5 text-xs font-semibold cursor-pointer focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none disabled:cursor-not-allowed"
    >
      <span
        aria-hidden="true"
        class={busy === "export"
          ? "icon-[lucide--loader-2] w-3.5 h-3.5 animate-spin"
          : "icon-[lucide--download] w-3.5 h-3.5"}
      ></span>
      {busy === "export" ? "Compiling…" : "Export .v1.json"}
    </button>

    {#if onSaveAndPlay}
      <button
        type="button"
        onclick={onSaveAndPlay}
        disabled={busy !== null}
        aria-busy={busy === "play"}
        title="Save & Play Full Module in Adventure Mode"
        data-testid="canvas-save-play-adventure-v1"
        class="h-8 bg-theme-primary border border-theme-primary px-2.5 shadow-sm transition-all hover:brightness-110 text-theme-on-primary flex items-center gap-1.5 text-xs font-semibold cursor-pointer focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none disabled:cursor-not-allowed"
      >
        <span
          aria-hidden="true"
          class={busy === "play"
            ? "icon-[lucide--loader-2] w-3.5 h-3.5 animate-spin"
            : "icon-[lucide--play] w-3.5 h-3.5"}
        ></span>
        {busy === "play" ? "Saving…" : "Save & Play Full Module"}
      </button>
    {/if}

    {#if error}
      <span
        role="alert"
        class="rounded border border-theme-danger bg-theme-danger/10 px-2 py-1 text-xs text-theme-text"
      >
        {error}
      </span>
    {/if}
  </div>
{/if}
