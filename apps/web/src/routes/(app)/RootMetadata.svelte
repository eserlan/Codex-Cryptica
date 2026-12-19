<script lang="ts">
  import { building } from "$app/env";
  import { page } from "$app/state";
  import { SCHEMA_ORG } from "#lib/config/index.js";
  import { safeJsonLd } from "#lib/utils/json-ld.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  let { isGuestMode }: { isGuestMode: boolean } = $props();
  const title =
    "Codex Cryptica — Local-First RPG Campaign Manager & Worldbuilding Tool";
  const description =
    "Codex Cryptica is a free, local-first RPG campaign manager and worldbuilding tool for GMs: private Markdown notes, visual lore graphs, timelines, offline prep, and optional AI — all in your browser.";
  const image =
    "https://assets.codexcryptica.com/screenshots/living-lore-graph.png";
  const imageAlt =
    "Codex Cryptica campaign vault showing an interactive knowledge graph and note editor";
  const schemaOrgString = $derived(safeJsonLd(SCHEMA_ORG));
</script>

<svelte:head>
  {#if !isGuestMode && (building || !page.url.searchParams.has("demo"))}
    <title>{title}</title>
    <meta name="description" content={description} />
    <link rel="canonical" href="https://codexcryptica.com/" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Codex Cryptica" />
    <meta property="og:title" content={title} />
    <meta property="og:description" content={description} />

    <meta property="og:url" content="https://codexcryptica.com/" />

    <meta property="og:image" content={image} />
    <meta property="og:image:alt" content={imageAlt} />
    <meta property="og:image:width" content="1600" />
    <meta property="og:image:height" content="1000" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content={title} />
    <meta name="twitter:description" content={description} />
    <meta name="twitter:image" content={image} />
    <meta name="twitter:image:alt" content={imageAlt} />
  {/if}
  {#if !isGuestMode && onboardingStore.isLandingPageVisible && (building || !page.url.searchParams.has("demo"))}
    {@html `<scr` +
      `ipt type="application/ld+json">${schemaOrgString}</scr` +
      `ipt>`}
  {/if}
</svelte:head>
