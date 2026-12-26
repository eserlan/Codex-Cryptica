<script lang="ts">
  export interface PendingGuestExportInfo {
    title?: string;
    canExport: boolean;
  }

  let {
    guestReturnHref,
    pendingGuestExport = null,
    onExitGuestAndPlay,
    onExportPendingGuest,
    mainElement = $bindable<HTMLElement | undefined>(undefined),
  }: {
    guestReturnHref: string;
    pendingGuestExport?: PendingGuestExportInfo | null;
    onExitGuestAndPlay?: () => void | Promise<void>;
    onExportPendingGuest?: () => void | Promise<void>;
    mainElement?: HTMLElement | undefined;
  } = $props();

  let exitingGuest = $state(false);
  let exportingGuest = $state(false);
  let guestActionError = $state<string | null>(null);
  let guestStatusMessage = $state<string | null>(null);

  const actionsDisabled = $derived(exitingGuest || exportingGuest);
  const canExportPending = $derived(
    Boolean(pendingGuestExport?.canExport && onExportPendingGuest),
  );
  const exitIconClass = $derived(
    exitingGuest
      ? "icon-[lucide--loader-2] h-4 w-4 shrink-0 animate-spin"
      : "icon-[lucide--log-out] h-4 w-4 shrink-0",
  );
  const exitLabel = $derived(
    exitingGuest ? "Switching…" : "Exit guest view & play locally",
  );
  const exportIconClass = $derived(
    exportingGuest
      ? "icon-[lucide--loader-2] h-4 w-4 shrink-0 animate-spin"
      : "icon-[lucide--download] h-4 w-4 shrink-0",
  );
  const exportLabel = $derived(
    exportingGuest ? "Exporting…" : "Export .v1.json",
  );

  async function handleExitGuestAndPlay(): Promise<void> {
    if (!onExitGuestAndPlay || actionsDisabled) return;
    exitingGuest = true;
    guestActionError = null;
    guestStatusMessage = null;
    try {
      await onExitGuestAndPlay();
    } catch {
      guestActionError =
        "Unable to exit guest view right now. Please try again.";
    } finally {
      exitingGuest = false;
    }
  }

  async function handleExportPending(): Promise<void> {
    if (!onExportPendingGuest || !canExportPending || actionsDisabled) return;
    exportingGuest = true;
    guestActionError = null;
    guestStatusMessage = null;
    try {
      await onExportPendingGuest();
      guestStatusMessage = "Downloaded Adventure JSON (.v1.json).";
    } catch {
      guestActionError =
        "Unable to export Adventure JSON right now. Please try again.";
    } finally {
      exportingGuest = false;
    }
  }
</script>

<header
  class="flex shrink-0 items-center justify-between gap-3 border-b border-theme-border bg-theme-surface px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))]"
  data-testid="solo-library-header"
>
  <h1 class="font-header truncate text-lg font-bold text-theme-text">
    Solo Adventures
  </h1>
</header>
<main
  id="solo-adventure-main"
  tabindex="-1"
  bind:this={mainElement}
  class="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 px-4 py-8 focus:outline-none"
>
  <section
    class="space-y-4 rounded-xl border border-theme-border bg-theme-surface p-6"
    data-testid="solo-adventure-guest-notice"
  >
    <p class="text-base text-theme-text">
      Solo adventures are not available in guest mode. Exit guest view to play
      in your own local browser workspace — no account needed.
    </p>
    {#if pendingGuestExport?.title}
      <p class="text-sm text-theme-text">
        Ready to launch:
        <strong class="font-semibold text-theme-text">
          {pendingGuestExport.title}
        </strong>
      </p>
    {/if}
    <div class="flex flex-wrap items-center gap-3">
      {#if onExitGuestAndPlay}
        <button
          type="button"
          class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
          data-testid="solo-guest-exit-local"
          aria-busy={exitingGuest}
          disabled={actionsDisabled}
          onclick={() => void handleExitGuestAndPlay()}
        >
          <span aria-hidden="true" class={exitIconClass}></span>
          <span>{exitLabel}</span>
        </button>
      {/if}
      {#if canExportPending}
        <button
          type="button"
          class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
          data-testid="solo-guest-export-v1"
          aria-busy={exportingGuest}
          disabled={actionsDisabled}
          onclick={() => void handleExportPending()}
        >
          <span aria-hidden="true" class={exportIconClass}></span>
          <span>{exportLabel}</span>
        </button>
      {/if}
      <a
        href={guestReturnHref}
        class="inline-flex min-h-11 items-center gap-2 rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        data-testid="solo-guest-return"
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--arrow-left] h-4 w-4 shrink-0"
        ></span>
        <span>Return</span>
      </a>
    </div>
    {#if guestStatusMessage}
      <p
        role="status"
        aria-live="polite"
        data-testid="solo-guest-status"
        class="text-sm text-theme-text"
      >
        {guestStatusMessage}
      </p>
    {/if}
    {#if guestActionError}
      <p
        role="alert"
        data-testid="solo-guest-error"
        class="rounded-md border border-theme-danger bg-theme-danger/10 px-3 py-2 text-sm text-theme-text"
      >
        {guestActionError}
      </p>
    {/if}
  </section>
</main>
