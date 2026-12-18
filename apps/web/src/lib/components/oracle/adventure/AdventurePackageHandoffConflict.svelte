<script lang="ts">
  import type { PendingPackageNotice } from "./adventure-pending-package.svelte.js";

  let {
    notice,
    readOnly,
    archiving,
    conflictError,
    onExport,
    onDismiss,
    onRetry,
    onArchiveAndStart,
  }: {
    notice: PendingPackageNotice;
    readOnly: boolean;
    archiving: boolean;
    conflictError: string | null;
    onExport: () => void;
    onDismiss: () => void;
    onRetry: () => void;
    onArchiveAndStart: () => void;
  } = $props();
</script>

{#if notice.kind === "guest-readonly"}
  <section
    class="rounded-md border border-theme-border bg-theme-surface p-3 space-y-2"
    data-testid="pending-package-guest-notice"
    aria-live="polite"
  >
    <h3 class="text-sm font-semibold text-theme-text">
      Prepared module ready: {notice.pkg.title}
    </h3>
    <p class="text-xs text-theme-text">
      Guest Vaults are read-only, so this adventure module was not written to
      Vault storage. Download it as <code>.adventure.v1.json</code> or dismiss to
      keep browsing.
    </p>
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        class="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-theme-text/75 px-3 py-1.5 text-xs font-semibold text-theme-text hover:border-theme-primary cursor-pointer"
        data-testid="pending-package-guest-export"
        onclick={onExport}
      >
        <span aria-hidden="true" class="icon-[lucide--download] h-4 w-4"></span>
        Export .v1.json
      </button>
      <button
        type="button"
        class="inline-flex min-h-10 items-center rounded-md border border-theme-text/75 px-3 py-1.5 text-xs text-theme-text hover:border-theme-primary cursor-pointer"
        data-testid="pending-package-dismiss"
        onclick={onDismiss}
      >
        Dismiss
      </button>
    </div>
  </section>
{:else if notice.kind === "save-error"}
  <section
    class="rounded-md border border-theme-danger bg-theme-danger/10 p-3 space-y-2"
    data-testid="pending-package-save-error"
    role="alert"
  >
    <h3 class="text-sm font-semibold text-theme-text">
      Could not save prepared module: {notice.pkg.title}
    </h3>
    <p class="text-xs text-theme-text">{notice.error}</p>
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        class="inline-flex min-h-10 items-center rounded-md border border-theme-text/75 px-3 py-1.5 text-xs font-semibold text-theme-text hover:border-theme-primary cursor-pointer"
        onclick={onRetry}
      >
        Retry Save
      </button>
      <button
        type="button"
        class="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-theme-text/75 px-3 py-1.5 text-xs text-theme-text hover:border-theme-primary cursor-pointer"
        onclick={onExport}
      >
        <span aria-hidden="true" class="icon-[lucide--download] h-4 w-4"></span>
        Export .v1.json
      </button>
      <button
        type="button"
        class="inline-flex min-h-10 items-center rounded-md border border-theme-text/75 px-3 py-1.5 text-xs text-theme-text hover:border-theme-primary cursor-pointer"
        onclick={onDismiss}
      >
        Dismiss
      </button>
    </div>
  </section>
{:else}
  <section
    class="rounded-md border border-theme-border bg-theme-surface p-3 space-y-2"
    data-testid="pending-package-conflict-choice"
  >
    <h3 class="text-sm font-semibold text-theme-text">
      Module saved to library: {notice.pkg.title}
    </h3>
    <p class="text-xs text-theme-text">
      You already have an active adventure running. Keep your current session or
      archive it to start the new module.
    </p>
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        class="inline-flex min-h-10 items-center rounded-md border border-theme-text/75 px-3 py-1.5 text-xs font-semibold text-theme-text hover:border-theme-primary cursor-pointer disabled:cursor-not-allowed"
        data-testid="pending-package-stay-here"
        disabled={archiving}
        onclick={onDismiss}
      >
        Save to library &amp; stay here
      </button>
      <button
        type="button"
        class="inline-flex min-h-10 items-center rounded-md border border-theme-text/75 px-3 py-1.5 text-xs font-semibold text-theme-text hover:border-theme-primary cursor-pointer disabled:cursor-not-allowed"
        data-testid="pending-package-archive-start"
        disabled={archiving || readOnly}
        onclick={onArchiveAndStart}
      >
        {archiving
          ? "Archiving…"
          : "Archive active adventure & start new module"}
      </button>
    </div>
    {#if readOnly}
      <p class="text-xs text-theme-text">
        This tab is read-only. Switch to the controlling tab to archive the
        active adventure.
      </p>
    {/if}
    {#if conflictError}
      <p role="alert" class="text-xs text-theme-text">{conflictError}</p>
    {/if}
  </section>
{/if}
