<script lang="ts">
  import { tick } from "svelte";
  import { artworkPreferences } from "#lib/services/adventure/artwork/artwork-preferences.js";
  import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
  import { basePath } from "#lib/utils/base-path.js";
  import type { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
  import {
    runConfirmedFullGmSwitch,
    type SoloSwitchMode,
  } from "./solo-full-gm-handoff.js";
  import SoloFullGmSwitchDialog from "./SoloFullGmSwitchDialog.svelte";

  let {
    controller,
    overlayHost,
    getScrollTop,
    onCloseRestore,
    onNavigateToFullGm,
  }: {
    controller: SoloAdventureSessionController;
    overlayHost?: HTMLElement;
    getScrollTop?: () => number;
    onCloseRestore?: (savedScrollTop: number) => void;
    onNavigateToFullGm?: (url: string) => void | Promise<void>;
  } = $props();

  let menuOpen = $state(false);
  let dialogOpen = $state(false);
  let switching = $state(false);
  let waitingForTurn = $state(false);
  let navigating = $state(false);
  let errorMessage = $state<string | null>(null);
  let triggerButton = $state<HTMLButtonElement>();
  let firstMenuItem = $state<HTMLButtonElement>();
  let illustrations = $state(artworkPreferences.enabled);
  let illustrationsSaved = $state(true);
  let savedScrollTop = 0;
  let confirmToken = 0;

  $effect(() =>
    artworkPreferences.subscribe((enabled) => (illustrations = enabled)),
  );

  function toggleMenu(): void {
    menuOpen = !menuOpen;
    if (menuOpen) {
      void tick().then(() => firstMenuItem?.focus());
    }
  }

  function dismissMenu(restoreTrigger = false): void {
    menuOpen = false;
    if (restoreTrigger) {
      void tick().then(() => triggerButton?.focus());
    }
  }

  function handleMenuFocusOut(event: FocusEvent): void {
    const container = event.currentTarget as HTMLElement;
    const next = event.relatedTarget as Node | null;
    if (!container.contains(next)) menuOpen = false;
  }

  function handleDropdownKey(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismissMenu(true);
    }
  }

  function openSwitchDialog(): void {
    savedScrollTop = getScrollTop ? getScrollTop() : 0;
    menuOpen = false;
    errorMessage = null;
    waitingForTurn = false;
    navigating = false;
    dialogOpen = true;
  }

  function handleStay(): void {
    if (navigating) return;
    confirmToken += 1;
    controller.cancelPendingSwitch();
    dialogOpen = false;
    switching = false;
    waitingForTurn = false;
    navigating = false;
    errorMessage = null;
    const restoreTop = savedScrollTop;
    void tick().then(() => {
      onCloseRestore?.(restoreTop);
      triggerButton?.focus();
    });
  }

  async function handleConfirm(mode: SoloSwitchMode): Promise<void> {
    if (navigating || (switching && mode !== "cancel")) return;
    const token = ++confirmToken;
    switching = true;
    errorMessage = null;
    try {
      const result = await runConfirmedFullGmSwitch({
        switchFn: (navigate, opts) =>
          controller.switchToFullAiGm(navigate, opts),
        base: basePath(),
        mode,
        onNavigate: onNavigateToFullGm,
        onWaitingChange: (waiting) => {
          if (token === confirmToken) waitingForTurn = waiting;
        },
        onNavigateStart: () => {
          if (token === confirmToken) navigating = true;
        },
      });
      if (token === confirmToken && !result.ok && !result.cancelled) {
        errorMessage =
          result.error ??
          "Couldn't open full AI GM right now. Your adventure is still open and saved.";
      }
    } finally {
      if (token === confirmToken) {
        waitingForTurn = false;
        navigating = false;
        switching = false;
      }
    }
  }
</script>

<div class="relative" onfocusout={handleMenuFocusOut}>
  <button
    bind:this={triggerButton}
    type="button"
    data-testid="solo-secondary-menu-trigger"
    class="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-theme-text/75 bg-theme-bg text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    aria-haspopup="menu"
    aria-expanded={menuOpen}
    aria-controls="solo-secondary-menu"
    aria-label="Adventure options"
    onclick={toggleMenu}
  >
    <span aria-hidden="true" class="icon-[lucide--more-vertical] h-4 w-4"
    ></span>
  </button>

  {#if menuOpen}
    <div
      id="solo-secondary-menu"
      role="menu"
      aria-label="Adventure options"
      data-testid="solo-secondary-menu"
      tabindex="-1"
      class="absolute right-0 z-40 mt-2 w-56 rounded-lg border border-theme-border bg-theme-surface p-1 shadow-xl"
      onkeydown={handleDropdownKey}
    >
      <button
        bind:this={firstMenuItem}
        type="button"
        role="menuitem"
        data-testid="solo-menu-open-full-gm"
        class="flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-primary"
        onclick={openSwitchDialog}
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--sliders-horizontal] h-4 w-4 shrink-0"
        ></span>
        <span>Open in full AI GM</span>
      </button>
      {#if featureFlags.isEnabled("adventureArtwork")}
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={illustrations}
          data-testid="solo-menu-illustrations"
          class="flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-primary"
          onclick={() =>
            (illustrationsSaved =
              artworkPreferences.setEnabled(!illustrations))}
        >
          <span
            aria-hidden="true"
            class={[
              "h-4 w-4 shrink-0",
              illustrations
                ? "icon-[lucide--square-check]"
                : "icon-[lucide--square]",
            ]}
          ></span>
          <span>Show illustrations</span>
        </button>
        {#if !illustrationsSaved}
          <p role="status" class="px-3 pb-2 text-xs text-theme-text">
            This may not be remembered after you close the app.
          </p>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<SoloFullGmSwitchDialog
  open={dialogOpen}
  busy={controller.isTurnInFlight}
  {switching}
  {waitingForTurn}
  {navigating}
  {errorMessage}
  {overlayHost}
  onStay={handleStay}
  onConfirm={(mode) => void handleConfirm(mode)}
/>
