<script lang="ts">
  import { goToFrontPage } from "./app-header-actions";
  import { isLiveSessionGuest } from "./live-session";
</script>

{#snippet mark()}
  <span
    aria-hidden="true"
    class="icon-[lucide--book-open] w-5 h-5 text-chrome-accent"
  >
  </span>
  <!-- Short mark again from md to lg, where the right cluster is crowded and
       the header Create needs the room (#5454). -->
  <span class="hidden sm:inline md:hidden lg:inline">Codex Cryptica</span>
  <span class="sm:hidden md:inline lg:hidden text-chrome-accent">CC</span>
{/snippet}

<h1
  class="text-lg md:text-xl font-bold text-chrome-text font-sans tracking-wide flex items-center gap-2 md:gap-3 shrink-0 transition-colors"
  data-testid="header-title"
>
  <!-- A live player's brand is just the name: Leave is the one way out of a
       session (#5513). -->
  {#if isLiveSessionGuest()}
    <span class="flex items-center gap-2 md:gap-3">
      {@render mark()}
    </span>
  {:else}
    <button
      type="button"
      class="touch-target relative z-[70] flex items-center gap-2 md:gap-3 text-inherit hover:text-chrome-accent transition-colors cursor-pointer text-left"
      onclick={goToFrontPage}
      aria-label="Codex Cryptica (CC), go to front page"
      title="Go to front page"
      data-testid="header-front-page-button"
    >
      {@render mark()}
    </button>
  {/if}
</h1>
