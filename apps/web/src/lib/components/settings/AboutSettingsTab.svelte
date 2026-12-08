<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import { VERSION, CODENAME, PATREON_URL } from "#lib/config/index.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import { isLiveSessionGuest } from "../layout/live-session";
</script>

<div
  role="tabpanel"
  id="settings-panel-about"
  aria-labelledby="settings-tab-about"
  class="space-y-8 max-w-3xl mx-auto"
>
  <section>
    <h3
      class="text-sm font-bold text-chrome-accent uppercase font-header mb-4 tracking-widest border-b border-chrome-border pb-2"
    >
      Manifest
    </h3>
    <div class="grid grid-cols-2 gap-4 font-body text-meta">
      <div>
        <div class="text-chrome-muted uppercase mb-1 font-header">Software</div>
        <div class="text-chrome-text">Codex Cryptica</div>
      </div>
      <div>
        <div class="text-chrome-muted uppercase mb-1 font-header">Version</div>
        <div class="text-chrome-text">{VERSION}</div>
      </div>
      <div>
        <div class="text-chrome-muted uppercase mb-1 font-header">Codename</div>
        <div class="text-chrome-text">
          {CODENAME}
        </div>
      </div>
      <div>
        <div class="text-chrome-muted uppercase mb-1 font-header">
          Architecture
        </div>
        <div class="text-chrome-text">Local-First / Svelte 5</div>
      </div>
      <div>
        <div class="text-chrome-muted uppercase mb-1 font-header">License</div>
        <div class="text-chrome-text">Polyform Noncommercial License 1.0.0</div>
      </div>
    </div>

    <div class="mt-6">
      <button
        onclick={() => (onboardingStore.showChangelog = true)}
        data-testid="show-changelog-button"
        class="w-full p-4 bg-chrome-accent/10 border border-chrome-accent/30 hover:border-chrome-accent text-chrome-accent transition-all rounded group flex items-center justify-between"
      >
        <div class="flex items-center gap-3">
          <span class="icon-[lucide--sparkles] w-5 h-5" aria-hidden="true"
          ></span>
          <span class="text-sm font-bold uppercase font-header tracking-widest"
            >What's New in Codex</span
          >
        </div>
        <span
          class="icon-[lucide--chevron-right] w-4 h-4 group-hover:translate-x-1 transition-transform"
          aria-hidden="true"
        ></span>
      </button>

      <a
        href="{basePath()}/changelog"
        target="_blank"
        rel="noopener noreferrer"
        class="mt-3 flex items-center justify-between p-4 bg-chrome-surface border border-chrome-border hover:border-chrome-accent transition-all rounded group"
      >
        <div class="flex items-center gap-3">
          <span
            class="icon-[lucide--history] w-5 h-5 text-chrome-muted group-hover:text-chrome-accent transition-colors"
            aria-hidden="true"
          ></span>
          <span
            class="text-sm font-bold uppercase font-header tracking-widest text-chrome-muted group-hover:text-chrome-text transition-colors"
            >Full Chronology</span
          >
        </div>
        <span
          class="icon-[lucide--external-link] w-4 h-4 text-chrome-muted group-hover:text-chrome-accent group-hover:translate-x-1 transition-all"
          aria-hidden="true"
        ></span>
      </a>
    </div>
  </section>

  <section>
    <h3
      class="text-sm font-bold text-chrome-accent uppercase font-header mb-4 tracking-widest border-b border-chrome-border pb-2"
    >
      Resources
    </h3>
    <div class="flex flex-col gap-3">
      <!-- Same-tab links leave the shared view, so live players are not offered them (#5513). -->
      {#if !isLiveSessionGuest()}
        <a
          href="{basePath()}/generators"
          class="flex items-center justify-between p-3 min-h-11 bg-chrome-surface border border-chrome-border hover:border-chrome-accent transition-all rounded group"
        >
          <span class="text-sm text-chrome-text font-semibold">Generators</span>
          <span
            class="icon-[lucide--chevron-right] w-4 h-4 text-chrome-muted group-hover:text-chrome-accent"
            aria-hidden="true"
          ></span>
        </a>
        <a
          href="{basePath()}/explore"
          class="flex items-center justify-between p-3 min-h-11 bg-chrome-surface border border-chrome-border hover:border-chrome-accent transition-all rounded group"
        >
          <span class="text-sm text-chrome-text font-semibold">Explore</span>
          <span
            class="icon-[lucide--chevron-right] w-4 h-4 text-chrome-muted group-hover:text-chrome-accent"
            aria-hidden="true"
          ></span>
        </a>
      {/if}
      {#if PATREON_URL}
        <a
          href={PATREON_URL}
          target="_blank"
          rel="noopener noreferrer"
          class="flex items-center justify-between p-3 min-h-11 bg-chrome-surface border border-chrome-border hover:border-chrome-accent transition-all rounded group"
        >
          <span class="text-sm text-chrome-text font-semibold"
            >Support on Patreon</span
          >
          <span
            class="icon-[lucide--external-link] w-4 h-4 text-chrome-muted group-hover:text-chrome-accent"
            aria-hidden="true"
          ></span>
        </a>
      {/if}
    </div>
  </section>

  <section>
    <h3
      class="text-sm font-bold text-chrome-accent uppercase font-header mb-4 tracking-widest border-b border-chrome-border pb-2"
    >
      Legal Compliance
    </h3>
    <div class="flex flex-col gap-3">
      <a
        href="{basePath()}/privacy"
        target="_blank"
        rel="noopener noreferrer"
        class="flex items-center justify-between p-3 bg-chrome-surface border border-chrome-border hover:border-chrome-accent transition-all rounded group"
      >
        <span
          class="text-sm text-chrome-text uppercase tracking-widest font-bold font-header"
          >Privacy Policy</span
        >
        <span
          class="icon-[lucide--external-link] w-4 h-4 text-chrome-muted group-hover:text-chrome-accent"
          aria-hidden="true"
        ></span>
      </a>
      <a
        href="{basePath()}/terms"
        target="_blank"
        rel="noopener noreferrer"
        class="flex items-center justify-between p-3 bg-chrome-surface border border-chrome-border hover:border-chrome-accent transition-all rounded group"
      >
        <span
          class="text-sm text-chrome-text uppercase tracking-widest font-bold font-header"
          >Terms of Service</span
        >
        <span
          class="icon-[lucide--external-link] w-4 h-4 text-chrome-muted group-hover:text-chrome-accent"
          aria-hidden="true"
        ></span>
      </a>
    </div>
  </section>

  <section class="pt-4 text-center">
    <div
      class="text-micro font-header text-chrome-muted uppercase tracking-[0.5em] mb-2"
    >
      Secure Connection Protocol Active
    </div>
    <div class="text-nano font-header text-chrome-muted uppercase">
      No telemetry detected // User privacy prioritized
    </div>
  </section>
</div>
