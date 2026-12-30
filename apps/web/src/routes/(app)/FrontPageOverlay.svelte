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
    class="absolute inset-0 z-40 flex flex-col overflow-y-auto md:block md:p-6 bg-theme-bg/96 backdrop-blur-sm"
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
    <div class="max-w-7xl mx-auto w-full flex-1">
      {#key vault.activeVaultId}
        <FrontPage onClose={dismissFrontPageOverlay} />
      {/key}
    </div>
    <!-- Sticky "Enter your world" footer — mobile-only, so the overlay is always dismissible (#1298).
         `sticky`, not `fixed`: the overlay's backdrop blur makes it the containing block for fixed
         children, so a fixed bar scrolls away with the content. The phone activity bar below the
         overlay already covers the safe area. -->
    <div
      class="md:hidden sticky bottom-0 z-50 shrink-0 bg-theme-bg/90 p-3 backdrop-blur-sm border-t border-theme-border/40"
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
