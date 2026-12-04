<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import { PATREON_URL } from "#lib/config/index.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { isLiveSessionGuest } from "./live-session";
</script>

<footer
  class="px-6 py-4 bg-chrome-surface border-t border-chrome-border hidden md:flex md:flex-row justify-between items-center gap-4"
  data-testid="app-footer"
>
  <div class="text-micro font-sans text-chrome-muted uppercase tracking-widest">
    © 2026 Codex Cryptica // Local-First Intelligence
  </div>
  <div class="flex gap-6">
    {#if PATREON_URL}
      <a
        href={PATREON_URL}
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex items-center text-chrome-muted hover:text-chrome-text transition-colors"
        aria-label="Support Codex Cryptica on Patreon"
        title="Support on Patreon"
      >
        <span class="icon-[mdi--patreon] h-3.5 w-3.5" aria-hidden="true"></span>
      </a>
    {/if}
    <!-- These leave the shared view in the same tab, so a live player is not
         offered them; Leave is their way out (#5513). -->
    {#if !isLiveSessionGuest()}
      <a
        href="{basePath()}/generators"
        class="text-micro font-sans text-chrome-muted hover:text-chrome-text transition-colors uppercase tracking-widest"
        >Generators</a
      >
      <a
        href="{basePath()}/explore"
        class="text-micro font-sans text-chrome-muted hover:text-chrome-text transition-colors uppercase tracking-widest"
        >Explore</a
      >
    {/if}
    <button
      type="button"
      onclick={() => modalUIStore.openSettings("help")}
      class="text-micro font-sans text-chrome-muted hover:text-chrome-text transition-colors uppercase tracking-widest cursor-pointer"
      >Help</button
    >
    <a
      href="{basePath()}/privacy"
      target="_blank"
      rel="noopener noreferrer"
      class="text-micro font-sans text-chrome-muted hover:text-chrome-text transition-colors uppercase tracking-widest"
      >Privacy</a
    >
    <a
      href="{basePath()}/terms"
      target="_blank"
      rel="noopener noreferrer"
      class="text-micro font-sans text-chrome-muted hover:text-chrome-text transition-colors uppercase tracking-widest"
      >Terms</a
    >
  </div>
</footer>
