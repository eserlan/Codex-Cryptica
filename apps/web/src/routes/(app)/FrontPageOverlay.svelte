<script lang="ts">
  import { fade } from "svelte/transition";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import type { PageComponents } from "./page-components.svelte.js";
  let {
    FrontPage,
    visible = true,
  }: { FrontPage: PageComponents["FrontPage"]; visible?: boolean } = $props();
  const dismissFrontPageOverlay = () => onboardingStore.dismissWorldPage();
</script>

{#if visible}
  <div
    data-testid="front-page-overlay"
    class="absolute inset-0 z-40 overflow-y-auto p-4 md:p-6 bg-theme-bg/96 backdrop-blur-sm"
    style:background-image="var(--bg-texture-overlay)"
    role="button"
    tabindex="0"
    aria-label="Dismiss front page"
    onclick={(event) => {
      if (event.currentTarget === event.target) {
        dismissFrontPageOverlay();
      }
    }}
    onkeydown={(event) => {
      if (
        (event.key === "Enter" || event.key === " ") &&
        event.target === event.currentTarget
      ) {
        event.preventDefault();
        dismissFrontPageOverlay();
      }
    }}
    transition:fade
  >
    <div class="max-w-7xl mx-auto w-full pb-20 md:pb-0">
      {#key vault.activeVaultId}
        <FrontPage onClose={dismissFrontPageOverlay} />
      {/key}
    </div>
    <!-- Sticky "Enter your world" footer — mobile-only, so the overlay is always dismissible (#1298) -->
    <div
      class="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-theme-bg/90 backdrop-blur-sm border-t border-theme-border/40"
      style="padding: 0.75rem 0.75rem calc(0.75rem + env(safe-area-inset-bottom))"
    >
      <button
        class={[
          /* ui-check-ignore: Existing +page.svelte contrast preserved by this behaviour-only extraction. */
          "w-full flex items-center justify-center gap-2 rounded-xl bg-theme-primary text-theme-bg font-bold uppercase tracking-wider text-sm py-3 transition active:scale-95",
        ]}
        onclick={dismissFrontPageOverlay}
        data-testid="enter-world-button"
      >
        Enter your world
        <span aria-hidden="true" class="icon-[lucide--arrow-right] h-4 w-4"
        ></span>
      </button>
    </div>
  </div>
{/if}
