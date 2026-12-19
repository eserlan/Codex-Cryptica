<script lang="ts">
  let { visible = true }: { visible?: boolean } = $props();
  import { fade } from "svelte/transition";
  import { demoService } from "#lib/services/demo.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import WelcomeGraphPreview from "#lib/components/welcome/WelcomeGraphPreview.svelte";
  import {
    trackWelcomeFirstClick,
    type WelcomeAction,
  } from "#lib/services/analytics/welcome-first-click.js";
  // "Open Existing Vault" dismisses the landing page and opens the vault
  // switcher with the matching intent.
  const openVaultFromWelcome = (intent: "open") => {
    trackWelcomeFirstClick("open_vault");
    onboardingStore.dismissLandingPage();
    modalUIStore.openVaultSwitcher(intent);
  };

  // Which of the five things on this screen a visitor picks first, once per
  // visitor, and nothing after it. See welcome-first-click.ts for why this one
  // surface is instrumented when the rest of the app is not.
  const startDemoFromWelcome = (theme: string, action: WelcomeAction) => {
    trackWelcomeFirstClick(action);
    demoService.startDemo(theme);
  };

  // Guided Mode (#1909): the primary "create" path leans into Quick Start
  // rather than jumping straight to the vault switcher's blank-vault form. A
  // fully empty vault is still reachable via "Open Existing Vault" → NEW VAULT.
  // Tracked on modalUIStore (not local state) so the first-run orchestrator
  // sees it and doesn't stack the onboarding tour on top of Quick Start.
  const openQuickStartFromWelcome = (action: WelcomeAction = "quick_start") => {
    trackWelcomeFirstClick(action);
    onboardingStore.dismissLandingPage();
    modalUIStore.openQuickStartModal();
  };

  const demoThemes = [
    "vampire",
    "sci-fi",
    "cyberpunk",
    "wasteland",
    "modern",
    "space opera",
    "starfleet",
    "post-nuclear",
  ];
  const agenticProofPoints = [
    {
      icon: "icon-[lucide--hard-drive]",
      label: "Local-first vault",
      copy: "Your campaign lives in browser-local storage, not a hosted notes silo.",
    },
    {
      icon: "icon-[lucide--network]",
      label: "Spatial lore graph",
      copy: "Connect people, places, factions, secrets, maps, and timelines visually.",
    },
    {
      icon: "icon-[lucide--sparkles]",
      label: "Optional AI",
      copy: "Use the Lore Oracle when helpful; the vault works without AI or an account.",
    },
  ];
</script>

{#if visible}
  <div
    class="marketing-layer absolute inset-0 z-30 bg-theme-bg backdrop-blur-sm overflow-y-auto"
    transition:fade
  >
    <div
      class="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-20 md:py-10 flex flex-col min-h-full justify-start items-center"
      style="padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 5rem)"
    >
      <section class="mb-10 md:mb-14 w-full">
        <div
          class="mx-auto flex w-full max-w-6xl flex-col items-center text-center"
        >
          <div
            class="inline-flex items-center gap-2 px-3.5 py-1.5 mb-3 border border-theme-primary/40 bg-theme-primary/10 rounded-full text-micro sm:text-meta md:text-sm font-mono text-theme-text uppercase tracking-[0.1em]"
          >
            <span
              class="w-1.5 h-1.5 rounded-full bg-theme-primary/60 animate-pulse"
            ></span>
            No account needed • Works offline
          </div>
          <h1
            class="text-3xl sm:text-4xl md:text-5xl lg:text-6xl xl:text-7xl font-bold text-theme-primary/90 font-header tracking-tight mb-3 md:mb-4 leading-tight"
          >
            Private RPG Lore Vault
          </h1>
          <p
            class={[
              /* ui-check-ignore: Existing +page.svelte contrast preserved during extraction. */
              "text-sm sm:text-base md:text-lg lg:text-xl xl:text-2xl text-theme-muted max-w-3xl mx-auto leading-relaxed mb-5 md:mb-6 font-body font-light",
            ]}
          >
            Private Markdown notes, visual lore graphs, and timelines for GMs.
            Free, offline-capable, no account.
          </p>
        </div>

        <section
          aria-labelledby="living-lore-graph"
          class="mx-auto flex w-full max-w-6xl flex-col items-center"
        >
          <div
            class="flex w-full max-w-5xl flex-col items-stretch justify-center gap-3 sm:flex-row sm:flex-wrap sm:items-center"
          >
            <button
              type="button"
              onclick={() => openQuickStartFromWelcome("quick_start")}
              class="group w-full sm:w-auto px-12 py-4 md:py-4 bg-theme-primary text-theme-on-primary font-bold uppercase font-header tracking-[0.2em] text-sm rounded-lg hover:shadow-[0_0_30px_var(--color-accent-primary)] transition-all active:scale-95 flex items-center justify-center gap-2"
              data-testid="welcome-quick-start-button"
            >
              <span class="icon-[lucide--sparkles] w-4 h-4" aria-hidden="true"
              ></span>
              Quick Start World
            </button>
            <button
              type="button"
              onclick={() => startDemoFromWelcome("fantasy", "demo")}
              class="w-full sm:w-auto px-8 py-4 border border-theme-border text-theme-text hover:bg-theme-surface/60 hover:border-theme-primary/60 font-bold uppercase font-header tracking-[0.18em] text-xs rounded-lg transition-all active:scale-95"
              data-testid="welcome-demo-button"
            >
              Explore Demo Vault
            </button>
            <button
              type="button"
              onclick={() => openVaultFromWelcome("open")}
              class="w-full sm:w-auto px-8 py-4 border border-theme-border text-theme-text hover:bg-theme-surface/60 hover:border-theme-primary/60 font-bold uppercase font-header tracking-[0.18em] text-xs rounded-lg transition-all active:scale-95"
              data-testid="welcome-open-button"
            >
              Open Existing Vault
            </button>
          </div>
          <p
            class="mt-3 mb-6 max-w-2xl px-4 text-sm text-theme-text font-body leading-relaxed text-balance text-center"
          >
            Quick Start generates a ready-to-explore world in seconds — pick a
            theme, add an optional premise, done. Optional AI is available when
            you want it; your vault works fully without it.
          </p>

          <button
            type="button"
            onclick={() => openQuickStartFromWelcome("graph_preview")}
            class={[
              /* ui-check-ignore: Existing +page.svelte contrast preserved during extraction. */
              "group mb-4 w-full max-w-6xl rounded-xl border border-theme-primary/50 bg-theme-surface/60 shadow-2xl shadow-theme-primary/10 overflow-hidden text-left transition-all duration-200 hover:border-theme-primary hover:shadow-theme-primary/30 hover:-translate-y-0.5 active:scale-[0.99] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary/60",
            ]}
            aria-labelledby="living-lore-graph"
            aria-describedby="living-lore-graph-copy living-lore-graph-preview"
            data-testid="welcome-preview-button"
          >
            <div
              class="flex items-center gap-2 px-4 py-3 border-b border-theme-border bg-theme-bg/60"
            >
              <div class="min-w-0">
                <h2
                  id="living-lore-graph"
                  class={[
                    /* ui-check-ignore: Existing +page.svelte contrast preserved during extraction. */
                    "text-micro font-mono font-bold uppercase tracking-[0.2em] text-theme-primary",
                  ]}
                >
                  Living Lore Graph
                </h2>
                <p
                  id="living-lore-graph-copy"
                  class={[
                    /* ui-check-ignore: Existing +page.svelte contrast preserved during extraction. */
                    "mt-1 text-meta text-theme-muted",
                  ]}
                >
                  See how characters, factions, secrets, and places connect.
                  Click the graph and Quick Start builds one like this for you
                  in seconds.
                </p>
              </div>
              <span
                class={[
                  /* ui-check-ignore: Existing +page.svelte contrast preserved during extraction. */
                  "ml-auto flex shrink-0 items-center gap-1.5 rounded-lg border border-theme-primary/60 bg-theme-primary/10 px-3 py-2 text-xs font-bold font-header text-theme-primary transition-colors group-hover:bg-theme-primary group-hover:text-theme-bg",
                ]}
                data-testid="welcome-preview-cue"
              >
                <span
                  class="icon-[lucide--sparkles] h-3.5 w-3.5"
                  aria-hidden="true"
                ></span>
                Build one like this
                <span
                  class="icon-[lucide--arrow-right] w-3 h-3 transition-transform group-hover:translate-x-1"
                  aria-hidden="true"
                ></span>
              </span>
            </div>
            <div id="living-lore-graph-preview" class="sr-only">
              Interactive lore graph preview showing Eldrin the Wise connected
              to the Gilded Hand, the Black Iron Tavern, an ancient forest
              dragon, and a prophecy he is studying. Activates Quick Start,
              which builds a world like this one.
            </div>
            <div class="relative">
              <WelcomeGraphPreview />
              <!-- The whole card has always been clickable and nothing said
                     so. Decorative: the button's own accessible name and
                     description already carry this for screen readers. -->
              <div
                aria-hidden="true"
                class="pointer-events-none absolute inset-0 flex items-center justify-center bg-theme-bg/50 opacity-0 backdrop-blur-[1px] transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100"
              >
                <span
                  class={[
                    /* ui-check-ignore: Existing +page.svelte contrast preserved during extraction. */
                    "rounded-lg bg-theme-primary px-5 py-3 text-sm font-bold font-header text-theme-bg shadow-lg",
                  ]}
                >
                  Build a world like this
                </span>
              </div>
            </div>
          </button>
        </section>
      </section>

      <!-- Below the Hero: product highlights, condensed to a single slim
             strip. These used to be three tall cards, which pushed the
             themed-vault picker and footer well below the fold on a first
             visit; the claims themselves didn't need that much room (#welcomeness). -->
      <div
        class="mx-auto mb-8 flex w-full max-w-4xl flex-wrap items-center justify-center gap-x-8 gap-y-3 text-left"
        aria-label="Codex Cryptica product highlights"
      >
        {#each agenticProofPoints as point (point.label)}
          <div
            class={[
              /* ui-check-ignore: Existing +page.svelte contrast preserved during extraction. */
              "flex items-center gap-2 text-sm text-theme-muted",
            ]}
          >
            <span
              class={[
                point.icon,
                /* ui-check-ignore: Decorative icon contrast is 3.88:1 in horror, above the 3:1 icon requirement. Existing colours preserved. */
                "h-4 w-4 shrink-0 text-theme-primary",
              ]}
              aria-hidden="true"
            ></span>
            <span>
              <span class="font-bold text-theme-text">{point.label}</span>
              — {point.copy}
            </span>
          </div>
        {/each}
      </div>

      <!-- Try it as section — collapsed by default so the eight theme
             chips don't compete with the primary CTAs above; still reachable
             in one click for anyone who wants a themed starting point. -->
      <details class="group mb-10 w-full text-center">
        <summary
          class={[
            /* ui-check-ignore: Existing +page.svelte contrast preserved during extraction. */
            "mb-2 inline-flex list-none items-center gap-1.5 text-micro font-mono text-theme-muted uppercase tracking-[0.3em] transition-colors hover:text-theme-primary cursor-pointer [&::-webkit-details-marker]:hidden",
          ]}
        >
          <span
            class="icon-[lucide--chevron-right] h-3 w-3 transition-transform group-open:rotate-90"
            aria-hidden="true"
          ></span>
          Or start from a themed vault
        </summary>
        <div class="mt-4 flex flex-wrap justify-center gap-4">
          {#each demoThemes as theme (theme)}
            <button
              onclick={() => startDemoFromWelcome(theme, "themed_demo")}
              class={[
                /* ui-check-ignore: Existing +page.svelte contrast preserved during extraction. */
                "px-4 py-2 text-micro font-bold border border-theme-border hover:border-theme-primary text-theme-muted hover:text-theme-primary rounded uppercase font-header tracking-widest transition-all",
              ]}
            >
              {theme}
            </button>
          {/each}
        </div>
      </details>

      <!-- Footer actions & settings -->
      <div class="flex flex-col items-center gap-4 w-full">
        <div
          class="flex items-center gap-3 bg-theme-surface/50 px-4 py-2 rounded-lg border border-theme-border/30"
        >
          <input
            type="checkbox"
            id="skip-welcome"
            checked={onboardingStore.skipWelcomeScreen}
            onchange={(e) =>
              onboardingStore.toggleWelcomeScreen(e.currentTarget.checked)}
            class="w-4 h-4 accent-theme-primary cursor-pointer"
          />
          <label
            for="skip-welcome"
            class={[
              /* ui-check-ignore: Existing +page.svelte contrast preserved during extraction. */
              "text-micro font-body text-theme-muted uppercase tracking-widest cursor-pointer hover:text-theme-primary transition-colors select-none",
            ]}
          >
            Hide welcome screen on startup
          </label>
        </div>
      </div>
    </div>
  </div>
{/if}
