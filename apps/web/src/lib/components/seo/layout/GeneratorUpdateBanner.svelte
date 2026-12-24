<script lang="ts">
  import { untrack } from "svelte";
  import {
    createVersionUpdateWatcher,
    type VersionUpdateWatcher,
    type VersionUpdateWatcherOptions,
  } from "./generator-update-check";

  let {
    checkSignal = 0,
    reload = () => {
      window.location.reload();
    },
    watcherOptions = undefined,
  }: {
    checkSignal?: number;
    reload?: () => void;
    watcherOptions?: Omit<
      Partial<VersionUpdateWatcherOptions>,
      "onUpdateAvailable"
    >;
  } = $props();

  let updateAvailable = $state(false);
  let dismissed = $state(false);
  const visible = $derived(updateAvailable && !dismissed);

  let watcher: VersionUpdateWatcher | null = null;
  let hasObservedSignal = false;
  let lastObservedSignal = untrack(() => checkSignal);

  $effect(() => {
    const options = untrack(() => watcherOptions);
    const activeWatcher = createVersionUpdateWatcher({
      ...options,
      onUpdateAvailable: () => {
        updateAvailable = true;
      },
    });
    watcher = activeWatcher;
    return () => {
      if (watcher === activeWatcher) {
        watcher = null;
      }
      activeWatcher.destroy();
    };
  });

  $effect(() => {
    const currentSignal = checkSignal;
    if (!hasObservedSignal) {
      hasObservedSignal = true;
      lastObservedSignal = currentSignal;
      return;
    }
    if (currentSignal !== lastObservedSignal) {
      lastObservedSignal = currentSignal;
      untrack(() => {
        void watcher?.checkIfEligible();
      });
    }
  });
</script>

{#if visible}
  <div
    role="status"
    aria-live="polite"
    aria-atomic="true"
    data-testid="generator-update-banner"
    class="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 right-4 z-40 flex items-center justify-between gap-3 rounded-xl border border-theme-primary/50 bg-theme-surface px-4 py-3 text-theme-text shadow-xl sm:left-auto sm:right-6 sm:max-w-sm"
  >
    <div class="flex min-w-0 items-center gap-2.5">
      <span
        class="icon-[lucide--refresh-cw] h-4 w-4 shrink-0 text-theme-primary"
        aria-hidden="true"
      ></span>
      <p class="font-body text-sm leading-snug text-theme-text">
        A newer version is available. Reload when you're ready.
      </p>
    </div>
    <div class="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        class="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-theme-primary px-3.5 font-body text-xs font-semibold text-theme-on-primary transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        onclick={reload}
      >
        <span class="icon-[lucide--refresh-cw] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Reload
      </button>
      <button
        type="button"
        class="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border border-theme-text/75 text-theme-text transition hover:bg-theme-text/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        aria-label="Dismiss update notice"
        title="Dismiss"
        onclick={() => {
          dismissed = true;
        }}
      >
        <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
      </button>
    </div>
  </div>
{/if}
