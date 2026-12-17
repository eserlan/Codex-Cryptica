<script lang="ts">
  import { resolve } from "$app/paths";
  import AppHeader from "#lib/components/layout/AppHeader.svelte";
  import SoloSessionBar from "#lib/components/solo/SoloSessionBar.svelte";
  import MobileDemoBanner from "#lib/components/layout/MobileDemoBanner.svelte";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  let {
    visible,
    coldWelcome,
    isMobileMenuOpen = $bindable(false),
    headerEl = $bindable<HTMLElement>(),
  }: {
    visible: boolean;
    coldWelcome: boolean;
    isMobileMenuOpen?: boolean;
    headerEl?: HTMLElement;
  } = $props();
</script>

{#if visible}
  {#if coldWelcome}
    <header
      class="chrome-shield w-full border-b border-chrome-border bg-chrome-surface/80 backdrop-blur-md py-3 sticky top-0 z-50 shrink-0"
      data-testid="cold-welcome-header"
    >
      <div
        class="max-w-7xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-4"
      >
        <a
          href={resolve("")}
          class="flex items-center gap-2 group min-w-0"
          data-testid="cold-welcome-wordmark"
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--castle] text-chrome-accent w-5 h-5 shrink-0 transition-transform group-hover:rotate-12"
          ></span>
          <span
            class="font-header font-bold text-sm uppercase tracking-[0.2em] text-chrome-text group-hover:text-chrome-accent transition-colors whitespace-nowrap truncate"
          >
            Codex Cryptica
          </span>
        </a>
        <nav
          aria-label="Explore"
          class="flex items-center gap-5 text-sm font-header text-chrome-text"
        >
          <a
            href={resolve("/(marketing)/explore")}
            class="hover:underline underline-offset-4 transition-colors"
          >
            Explore
          </a>
          <a
            href={resolve("/(marketing)/generators")}
            class="hover:underline underline-offset-4 transition-colors"
          >
            Generators
          </a>
        </nav>
      </div>
    </header>
  {:else}
    <AppHeader bind:isMobileMenuOpen bind:headerEl />
    {#if sessionModeStore.isDemoMode}
      <MobileDemoBanner />
    {/if}
    <SoloSessionBar />
  {/if}
{/if}
