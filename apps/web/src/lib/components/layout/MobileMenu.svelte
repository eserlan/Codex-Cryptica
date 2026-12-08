<script lang="ts">
  import { fly, fade } from "svelte/transition";
  import { basePath } from "#lib/utils/base-path.js";
  import { PATREON_URL } from "#lib/config/index.js";
  import VaultControls from "#lib/components/VaultControls.svelte";
  import GuidedModeToggle from "#lib/components/guided/GuidedModeToggle.svelte";
  import { goToFrontPage } from "./app-header-actions";
  import { isLiveSessionGuest } from "./live-session";

  let { isOpen = $bindable(false) } = $props();

  let closeButton = $state<HTMLButtonElement | null>(null);
  let lastFocusedElement = $state<HTMLElement | null>(null);

  const close = () => {
    isOpen = false;
  };

  // Accessibility: Focus management
  $effect(() => {
    if (isOpen) {
      lastFocusedElement = document.activeElement as HTMLElement;
      // Wait for transition/render
      setTimeout(() => {
        closeButton?.focus();
      }, 50);
    } else if (lastFocusedElement) {
      lastFocusedElement.focus();
    }
  });

  const handleKeydown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && isOpen) {
      close();
    }
  };
</script>

<svelte:window onkeydown={handleKeydown} />

{#if isOpen}
  <!-- Backdrop -->
  <div
    class="fixed inset-0 bg-black/80 z-[60] backdrop-blur-sm"
    transition:fade={{ duration: 200 }}
    onclick={close}
    role="presentation"
  ></div>

  <!-- Drawer -->
  <div
    class="fixed inset-y-0 left-0 w-[80%] max-w-xs bg-theme-surface border-r border-theme-border z-[70] flex flex-col shadow-2xl"
    transition:fly={{ x: -300, duration: 300 }}
    role="dialog"
    aria-modal="true"
    aria-label="Mobile Navigation"
  >
    <!-- Header -->
    <div
      class="p-4 border-b border-theme-border flex items-center justify-between bg-theme-bg/50"
    >
      <h2
        class="text-lg font-bold text-theme-text font-mono flex items-center gap-2"
      >
        <span class="icon-[lucide--menu] text-theme-primary" aria-hidden="true"
        ></span>
        MENU
      </h2>
      <button
        type="button"
        bind:this={closeButton}
        onclick={close}
        class="p-3 text-theme-muted hover:text-theme-primary transition-colors focus:outline-none focus:ring-2 focus:ring-theme-primary rounded min-w-[44px] min-h-[44px] flex items-center justify-center"
        aria-label="Close menu"
      >
        <span aria-hidden="true" class="icon-[heroicons--x-mark] w-6 h-6"
        ></span>
      </button>
    </div>

    <!-- Content -->
    <div class="flex-1 overflow-y-auto p-4 flex flex-col gap-6">
      <!-- Mode -->
      <div class="flex flex-col gap-2">
        <h3
          class="text-xs font-bold text-theme-muted uppercase font-header tracking-widest mb-2"
        >
          Mode
        </h3>
        <GuidedModeToggle />
      </div>

      <!-- Main Controls -->
      <div class="flex flex-col gap-2">
        <h3
          class="text-xs font-bold text-theme-muted uppercase font-header tracking-widest mb-2"
        >
          Vault
        </h3>
        <VaultControls orientation="vertical" />
      </div>

      <!-- Links -->
      <div class="flex flex-col gap-2 mt-auto">
        <h3
          class="text-xs font-bold text-theme-muted uppercase font-header tracking-widest mb-2"
        >
          Links
        </h3>
        {#if !isLiveSessionGuest()}
          <button
            type="button"
            class="flex min-h-11 w-full items-center gap-3 p-2 text-left text-sm font-mono text-theme-text hover:underline focus:outline-none focus:ring-1 focus:ring-theme-primary rounded cursor-pointer"
            onclick={() => {
              close();
              goToFrontPage();
            }}
            data-testid="mobile-menu-front-page"
          >
            <span class="icon-[lucide--book-open] w-4 h-4" aria-hidden="true"
            ></span>
            Front page
          </button>
        {/if}
        {#if PATREON_URL}
          <a
            href={PATREON_URL}
            target="_blank"
            rel="noopener noreferrer"
            class="flex items-center gap-3 p-2 text-sm font-mono text-theme-text hover:underline focus:outline-none focus:ring-1 focus:ring-theme-primary rounded"
          >
            <span class="icon-[lucide--heart] w-4 h-4" aria-hidden="true"
            ></span>
            Support on Patreon
          </a>
        {/if}
        <a
          href="{basePath()}/privacy"
          target="_blank"
          rel="noopener noreferrer"
          class="flex items-center gap-3 p-2 text-sm font-mono text-theme-text hover:underline focus:outline-none focus:ring-1 focus:ring-theme-primary rounded"
        >
          <span class="icon-[lucide--shield] w-4 h-4" aria-hidden="true"></span>
          Privacy
        </a>
        <a
          href="{basePath()}/terms"
          target="_blank"
          rel="noopener noreferrer"
          class="flex items-center gap-3 p-2 text-sm font-mono text-theme-text hover:underline focus:outline-none focus:ring-1 focus:ring-theme-primary rounded"
        >
          <span class="icon-[lucide--file-text] w-4 h-4" aria-hidden="true"
          ></span>
          Terms
        </a>
      </div>
    </div>

    <!-- Footer Info -->
    <div class="p-4 border-t border-theme-border bg-theme-bg/30">
      <div
        class="text-micro font-mono text-theme-muted uppercase tracking-widest text-center"
      >
        Codex Cryptica
      </div>
    </div>
  </div>
{/if}
