<script lang="ts">
  /**
   * The public site's shell: wordmark, navigation, main landmark, footer.
   *
   * Rendered once by `(marketing)/+layout.svelte`, so every public page gets
   * it. Before this existed the route-group layout rendered nothing shared and
   * three partial shells had grown around the gap: SEOPageLayout's header,
   * SEOGeneratorLayout's near-identical copy, and a bare MarketingFooter
   * imported by a handful of pages. Ten of thirty pages had no chrome at all.
   *
   * Follows docs/design/public-shell-grammar.md, with one deliberate omission:
   * the shell does **not** constrain content width. Every page still owns its
   * container, because wrapping thirty pages in a new max-width at once would
   * reflow all of them in a single commit. Widths converge on the grammar's
   * three tokens page by page in phase 3, where each can be looked at.
   */
  import { resolve } from "$app/paths";
  import { basePath } from "#lib/utils/base-path.js";
  import { page } from "$app/state";
  import { DISCORD_URL, GITHUB_URL } from "#lib/config/index.js";
  import MarketingFooter from "./MarketingFooter.svelte";
  import ReportProblemButton from "#lib/components/feedback/ReportProblemButton.svelte";
  import { feedbackAreaFor } from "feedback-engine";
  import { lightboxStore } from "#lib/stores/ui/lightbox.svelte.js";
  import { PhoneChrome } from "#lib/stores/ui/phone-chrome.svelte.js";
  import {
    MARKETING_NAV,
    PUBLIC_LAYOUT,
    shellCtaHref,
    shellFooterLinks,
    runShellCtaHandler,
  } from "./marketing-shell";

  // On a phone the header slides away while the reader scrolls down. The page
  // itself scrolls here, so it slides over the text instead of taking its space
  // out of the page, which would make the text jump.
  const chrome = new PhoneChrome();
  $effect(() => chrome.watch(document) ?? undefined);
  $effect(() => {
    void page.url.pathname;
    chrome.show();
  });

  let hasOpenedLightbox = $state(false);
  $effect(() => {
    if (lightboxStore.state.show) {
      hasOpenedLightbox = true;
    }
  });

  let {
    onCtaClick,
    footerLinks,
    children,

    /** Extra work on the header CTA, e.g. the generator pages' action tracking. */
    /**
     * Page-specific footer links, rendered before the standard set. Defaults to
     * the path-derived set, preserving what SEOPageLayout used to pass.
     */
  }: {
    onCtaClick?: () => void;
    footerLinks?: { href: string; label: string }[];
    children?: import("svelte").Snippet;
  } = $props();

  const cleanBase = $derived(basePath());
  const logoHref = $derived(
    shellCtaHref(resolve(""), page.url.pathname, "logo"),
  );
  const ctaHref = $derived(shellCtaHref(resolve(""), page.url.pathname, "nav"));
  const isCurrent = (href: string) =>
    page.url.pathname.startsWith(`${cleanBase}${href}`) ? "page" : undefined;
</script>

<div class="min-h-screen flex flex-col bg-theme-bg">
  <!-- chrome-shield: opts this header into the neutral chrome palette so world
       themes cannot bleed into site navigation. See app.css and #2578. -->
  <header
    class="site-header chrome-shield w-full border-b border-theme-border/60 bg-theme-surface/40 backdrop-blur-md py-4 sticky top-0 z-50"
    class:folded={chrome.hidden}
    onfocusin={() => chrome.show()}
    data-testid="shell-header"
    {@attach chrome.bar}
  >
    <!-- Same canvas and gutters as full-width page content, so the wordmark
         and the page edge line up. Narrower pages sit centred beneath it. -->
    <div
      class="{PUBLIC_LAYOUT.canvas.full} {PUBLIC_LAYOUT.padding
        .canvas} flex items-center justify-between gap-4"
      data-testid="shell-header-inner"
    >
      <a
        href={logoHref}
        class="flex items-center gap-2 group min-w-0"
        id="logo-link"
        data-testid="shell-wordmark"
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--castle] text-theme-primary w-6 h-6 shrink-0 transition-transform group-hover:rotate-12"
        ></span>
        <span
          class="font-header font-bold text-sm uppercase tracking-[0.2em] text-theme-text group-hover:text-theme-primary transition-colors whitespace-nowrap truncate"
        >
          <!-- Non-breaking space: prettier collapses a leading literal space
               inside the span, which rendered the wordmark as "CodexCryptica". -->
          Codex
          <span class="hidden sm:inline">Cryptica</span>
        </span>
      </a>

      <nav
        aria-label="Site"
        class="hidden md:mr-auto md:ml-8 md:flex items-center gap-6 text-sm font-header text-theme-text"
        data-testid="shell-nav"
      >
        {#each MARKETING_NAV as item (item.href)}
          <a
            href="{cleanBase}{item.href}"
            class="hover:text-theme-primary transition-colors"
            aria-current={isCurrent(item.href)}>{item.label}</a
          >
        {/each}
      </nav>

      <div class="flex items-center gap-1 sm:gap-2 shrink-0">
        {#if DISCORD_URL}
          <a
            href={DISCORD_URL}
            target="_blank"
            rel="noopener noreferrer"
            class="hidden sm:inline-flex items-center justify-center min-w-[24px] min-h-[24px] p-2 rounded-lg text-theme-muted hover:text-theme-primary hover:bg-theme-surface/60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-accent"
            aria-label="Discord Community"
            title="Discord Community"
            data-testid="shell-discord-link"
          >
            <span
              class="icon-[lucide--message-square] w-4 h-4"
              aria-hidden="true"
            ></span>
          </a>
        {/if}
        {#if GITHUB_URL}
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            class="hidden sm:inline-flex items-center justify-center min-w-[24px] min-h-[24px] p-2 rounded-lg text-theme-muted hover:text-theme-primary hover:bg-theme-surface/60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-accent"
            aria-label="GitHub Repository"
            title="GitHub Repository"
            data-testid="shell-github-link"
          >
            <span class="icon-[lucide--github] w-4 h-4" aria-hidden="true"
            ></span>
          </a>
        {/if}
        <a
          href="{cleanBase}/my-stuff"
          class="inline-flex items-center justify-center min-w-[24px] min-h-[24px] p-2 rounded-lg text-theme-muted hover:text-theme-primary hover:bg-theme-surface/60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-accent"
          aria-label="My Stuff"
          title="My Stuff"
          data-testid="shell-my-stuff-link"
        >
          <span class="icon-[lucide--bookmark] w-4 h-4" aria-hidden="true"
          ></span>
        </a>
        <a
          href={ctaHref}
          class="min-h-[24px] px-3 sm:px-5 py-2.5 bg-theme-primary text-theme-bg font-bold font-header text-xs rounded-lg hover:brightness-110 active:brightness-95 shadow-sm transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-accent"
          id="nav-cta-btn"
          data-testid="shell-cta"
          onclick={() => {
            onCtaClick?.();
            runShellCtaHandler();
          }}
        >
          Open Codex
        </a>
        <a
          href="{cleanBase}/generators"
          class="md:hidden inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-2 rounded-lg text-theme-muted hover:text-theme-primary hover:bg-theme-bg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-accent font-header text-xs"
          aria-label="Generators"
          title="Generators"
          aria-current={isCurrent("/generators")}
          data-testid="shell-generators-link"
        >
          <span aria-hidden="true" class="icon-[lucide--sparkles] w-4 h-4 block"
          ></span>
          <span class="hidden sm:inline">Generators</span>
        </a>
        <a
          href="{cleanBase}/explore"
          class="md:hidden inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-2 rounded-lg text-theme-muted hover:text-theme-primary hover:bg-theme-bg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-accent font-header text-xs"
          aria-label="Explore Codex Cryptica"
          title="Explore"
          data-testid="shell-explore-link"
        >
          <span aria-hidden="true" class="icon-[lucide--compass] w-4 h-4 block"
          ></span>
          <span class="hidden sm:inline">Explore</span>
        </a>
      </div>
    </div>
  </header>

  <main class="flex-grow w-full">
    {#if children}
      {@render children()}
    {/if}
  </main>

  <MarketingFooter
    extraLinks={footerLinks ?? shellFooterLinks(page.url.pathname)}
  />
  <div class="flex justify-center px-4 pb-6">
    <ReportProblemButton
      area={feedbackAreaFor({ pathname: page.url.pathname, surface: "public" })}
    />
  </div>

  {#if hasOpenedLightbox}
    {#await import("#lib/components/ui/ImageLightboxBase.svelte") then { default: ImageLightboxBase }}
      {#if ImageLightboxBase}
        <ImageLightboxBase
          bind:show={lightboxStore.state.show}
          imageUrl={lightboxStore.state.imageUrl}
          title={lightboxStore.state.title}
          originRect={lightboxStore.state.originRect}
        />
      {/if}
    {/await}
  {/if}
</div>

<style>
  @media (max-width: 767.98px) {
    /* Same pace as the app's bars, see PhoneTopBar.svelte. */
    .site-header {
      transition:
        transform 260ms cubic-bezier(0.3, 0.7, 0.2, 1),
        opacity 260ms ease-out;
    }

    .site-header.folded {
      transform: translateY(-100%);
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .site-header {
      transition: none;
    }
  }
</style>
