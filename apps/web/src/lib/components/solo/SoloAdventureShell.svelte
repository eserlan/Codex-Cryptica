<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { basePath } from "#lib/utils/base-path.js";
  import {
    deriveSoloLibraryActions,
    type SoloAdventureAction,
    type SoloAdventureCapabilities,
    type SoloAdventureShellStatus,
  } from "./solo-adventure-menu.js";

  let {
    status = "ready",
    isGuest = false,
    guestReturnHref = `${basePath()}/play`,
    playHubHref = `${basePath()}/play`,
    errorMessage = null,
    noticeMessage = null,
    onRetry,
    capabilities = {},
    activeTitle = "Solo adventure",
    activeView,
    libraryFooter,
    showStartForm = false,
    startView,
    onCloseStartForm,
    showChooser = false,
    chooserView,
    onCloseChooser,
    onExitSession,
  }: {
    status?: SoloAdventureShellStatus;
    isGuest?: boolean;
    guestReturnHref?: string;
    playHubHref?: string;
    errorMessage?: string | null;
    noticeMessage?: string | null;
    onRetry?: () => void;
    capabilities?: SoloAdventureCapabilities;
    activeTitle?: string;
    activeView?: Snippet<[{ onExit: () => Promise<void> }]>;
    libraryFooter?: Snippet;
    showStartForm?: boolean;
    startView?: Snippet;
    onCloseStartForm?: () => void;
    showChooser?: boolean;
    chooserView?: Snippet;
    onCloseChooser?: () => void;
    onExitSession?: () => void | Promise<void>;
  } = $props();

  let exiting = $state(false);
  let exitError = $state<string | null>(null);
  let mainElement = $state<HTMLElement>();
  let subpageHeadingElement = $state<HTMLHeadingElement>();
  let wasChooserOpen = false;
  let wasStartFormOpen = false;
  let wasPlaying = false;

  function focusLibraryDestination(preferredSelector?: string): void {
    void tick().then(() => {
      const preferred = preferredSelector
        ? mainElement?.querySelector<HTMLElement>(preferredSelector)
        : null;
      if (preferred) {
        preferred.focus();
        return;
      }
      const firstAction = mainElement?.querySelector<HTMLElement>(
        '[data-testid="solo-adventure-menu"] button',
      );
      if (firstAction) {
        firstAction.focus();
      } else {
        mainElement?.focus({ preventScroll: true });
      }
    });
  }

  $effect(() => {
    const open = showChooser && Boolean(chooserView);
    if (open && !wasChooserOpen) {
      wasChooserOpen = true;
      void tick().then(() =>
        (subpageHeadingElement ?? mainElement)?.focus({ preventScroll: true }),
      );
    } else if (!open && wasChooserOpen) {
      wasChooserOpen = false;
      if (status !== "playing" && !showStartForm) {
        focusLibraryDestination('[data-testid="solo-action-choose-adventure"]');
      }
    }
  });

  $effect(() => {
    const open = status !== "playing" && showStartForm && Boolean(startView);
    if (open && !wasStartFormOpen) {
      wasStartFormOpen = true;
      void tick().then(() =>
        (subpageHeadingElement ?? mainElement)?.focus({ preventScroll: true }),
      );
    } else if (!open && wasStartFormOpen) {
      wasStartFormOpen = false;
      if (status !== "playing" && !showChooser) {
        focusLibraryDestination('[data-testid="solo-action-start-new"]');
      }
    }
  });

  $effect(() => {
    const playing = status === "playing";
    if (playing) {
      wasPlaying = true;
      return;
    }
    if (wasPlaying) {
      wasPlaying = false;
      if (!showStartForm && !showChooser) {
        focusLibraryDestination();
      }
    }
  });

  const actions = $derived(deriveSoloLibraryActions(capabilities));

  async function handleExitToLibrary(): Promise<void> {
    if (exiting) return;
    exiting = true;
    exitError = null;
    try {
      await onExitSession?.();
      await tick();
      const firstAction = mainElement?.querySelector<HTMLElement>(
        '[data-testid="solo-adventure-menu"] button',
      );
      if (firstAction) {
        firstAction.focus();
      } else {
        mainElement?.focus();
      }
    } catch {
      exitError =
        "Unable to return to your solo library right now. Your progress is still saved.";
    } finally {
      exiting = false;
    }
  }

  function actionClasses(action: SoloAdventureAction): string {
    return action.primary
      ? "flex min-h-11 w-full items-start gap-3 rounded-lg bg-theme-primary px-4 py-3 text-left text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      : "flex min-h-11 w-full items-start gap-3 rounded-lg border border-theme-text/75 bg-theme-surface px-4 py-3 text-left text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary";
  }
</script>

{#snippet guestNotice()}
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
        Solo adventures are not available in guest mode.
      </p>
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
    </section>
  </main>
{/snippet}

{#snippet activeShell()}
  <!-- One screen tall, so only the story scrolls and the composer stays put. -->
  <div class="flex h-[100dvh] min-h-0 flex-col overflow-hidden">
    <header
      class="flex shrink-0 items-center gap-2 border-b border-theme-border bg-theme-surface px-3 py-2 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:gap-3 sm:px-4"
      data-testid="solo-active-header"
    >
      <button
        type="button"
        class="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-md border border-theme-text/75 bg-theme-bg px-2.5 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed sm:px-3"
        data-testid="solo-exit-to-library"
        aria-label="Solo library"
        title="Solo library"
        disabled={exiting}
        onclick={() => void handleExitToLibrary()}
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--arrow-left] h-4 w-4 shrink-0"
        ></span>
        <span class="hidden sm:inline">Solo library</span>
      </button>
      <h1
        class="font-header min-w-0 flex-1 truncate text-base font-bold text-theme-text sm:text-lg"
      >
        {activeTitle}
      </h1>
    </header>
    {#if exitError}
      <p
        role="alert"
        data-testid="solo-exit-error"
        class="border-b border-theme-danger bg-theme-surface px-4 py-2 text-sm text-theme-text"
      >
        {exitError}
      </p>
    {/if}
    <main
      id="solo-adventure-main"
      tabindex="-1"
      bind:this={mainElement}
      class="flex min-h-0 flex-1 flex-col focus:outline-none"
    >
      {@render activeView?.({ onExit: handleExitToLibrary })}
    </main>
  </div>
{/snippet}

{#snippet libraryHeader()}
  <header
    class="flex shrink-0 items-center justify-between gap-3 border-b border-theme-border bg-theme-surface px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))]"
    data-testid="solo-library-header"
  >
    <h1 class="font-header truncate text-lg font-bold text-theme-text">
      Solo Adventures
    </h1>
    <a
      href={playHubHref}
      class="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md border border-theme-text/75 bg-theme-bg px-3 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      data-testid="solo-back-to-play"
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--arrow-left] h-4 w-4 shrink-0"
      ></span>
      <span>Back to Play</span>
    </a>
  </header>
{/snippet}

{#snippet actionMenu()}
  <nav aria-label="Solo adventure actions" data-testid="solo-adventure-menu">
    <ul class="space-y-3">
      {#each actions as action (action.id)}
        <li>
          <button
            type="button"
            class={actionClasses(action)}
            data-testid="solo-action-{action.id}"
            onclick={action.onSelect}
          >
            <span
              aria-hidden="true"
              class="{action.icon} mt-0.5 h-5 w-5 shrink-0"
            ></span>
            <span class="min-w-0 flex-1">
              <span class="block text-base font-bold leading-snug">
                {action.label}
              </span>
              <span class="mt-0.5 block text-sm leading-snug">
                {action.description}
              </span>
              {#if action.meta}
                <span class="mt-1 block truncate text-xs">
                  {action.meta}
                </span>
              {/if}
            </span>
          </button>
        </li>
      {/each}
    </ul>
  </nav>
{/snippet}

{#snippet emptyLibrary()}
  <section
    class="space-y-4 rounded-xl border border-theme-border bg-theme-surface p-6"
    data-testid="solo-adventure-empty"
  >
    <h2 class="font-header text-base font-bold text-theme-text">
      No solo adventures are ready here yet
    </h2>
    <p class="text-sm leading-relaxed text-theme-text">
      Your solo adventure library will live in this view, with progress saved on
      this device.
    </p>
    <a
      href={playHubHref}
      class="inline-flex min-h-11 items-center gap-2 rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--arrow-left] h-4 w-4 shrink-0"
      ></span>
      <span>Back to Play</span>
    </a>
  </section>
{/snippet}

{#snippet libraryBody()}
  <main
    id="solo-adventure-main"
    tabindex="-1"
    bind:this={mainElement}
    class="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6 focus:outline-none sm:py-10"
  >
    {#if noticeMessage && status !== "loading"}
      <p
        role="alert"
        data-testid="solo-library-notice"
        class="rounded-xl border border-theme-danger bg-theme-surface px-4 py-3 text-sm text-theme-text"
      >
        {noticeMessage}
      </p>
    {/if}
    {#if status === "loading"}
      <section
        role="status"
        aria-live="polite"
        data-testid="solo-adventure-loading"
        class="flex items-center gap-3 rounded-xl border border-theme-border bg-theme-surface p-6 text-theme-text"
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--loader-2] h-5 w-5 shrink-0 animate-spin motion-reduce:animate-none"
        ></span>
        <span class="text-sm font-medium">Loading your solo library…</span>
      </section>
    {:else if status === "error"}
      <section
        role="alert"
        data-testid="solo-adventure-error"
        class="space-y-4 rounded-xl border border-theme-danger bg-theme-surface p-6 text-theme-text"
      >
        <p class="text-base font-medium">
          {errorMessage || "Unable to open your solo library right now."}
        </p>
        <div class="flex flex-wrap gap-3">
          {#if onRetry}
            <button
              type="button"
              class="inline-flex min-h-11 items-center justify-center rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
              onclick={onRetry}
            >
              Try again
            </button>
          {/if}
          <a
            href={playHubHref}
            class="inline-flex min-h-11 items-center gap-2 rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          >
            Back to Play
          </a>
        </div>
      </section>
    {:else if actions.length > 0}
      {@render actionMenu()}
      {@render libraryFooter?.()}
    {:else}
      {@render emptyLibrary()}
      {@render libraryFooter?.()}
    {/if}
  </main>
{/snippet}

{#snippet subpageShell(
  heading: string,
  headerTestId: string,
  backTestId: string,
  onBack: (() => void) | undefined,
  body: Snippet,
)}
  <header
    class="flex shrink-0 items-center gap-3 border-b border-theme-border bg-theme-surface px-3 py-2 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:px-4"
    data-testid={headerTestId}
  >
    <button
      type="button"
      class="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md border border-theme-text/75 bg-theme-bg px-3 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      data-testid={backTestId}
      onclick={() => onBack?.()}
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--arrow-left] h-4 w-4 shrink-0"
      ></span>
      <span>Solo library</span>
    </button>
    <h1
      bind:this={subpageHeadingElement}
      tabindex="-1"
      class="font-header min-w-0 flex-1 truncate text-base font-bold text-theme-text focus:outline-none sm:text-lg"
    >
      {heading}
    </h1>
  </header>
  <main
    id="solo-adventure-main"
    tabindex="-1"
    bind:this={mainElement}
    class="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6 focus:outline-none sm:py-10"
  >
    {@render body()}
  </main>
{/snippet}

{#if isGuest}
  {@render guestNotice()}
{:else if status === "playing"}
  {@render activeShell()}
{:else if showStartForm && startView}
  {@render subpageShell(
    "Start a new adventure",
    "solo-start-header",
    "solo-start-back",
    onCloseStartForm,
    startView,
  )}
{:else if showChooser && chooserView}
  {@render subpageShell(
    "Choose an adventure",
    "solo-chooser-header",
    "solo-chooser-back",
    onCloseChooser,
    chooserView,
  )}
{:else}
  {@render libraryHeader()}
  {@render libraryBody()}
{/if}
