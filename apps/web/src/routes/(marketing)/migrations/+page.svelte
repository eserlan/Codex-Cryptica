<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  const cleanBase = basePath();
  import { importsConfig } from "#lib/config/seo-pages.js";
  import { IMPORT_GUIDES } from "#lib/config/import-guides.js";
  import { safeJsonLd } from "#lib/utils/json-ld.js";

  const importers = Object.values(importsConfig);

  const pageUrl = "https://codexcryptica.com/migrations";

  const breadcrumbSchema = safeJsonLd({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: "https://codexcryptica.com",
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Migration Hub",
        item: pageUrl,
      },
    ],
  });
</script>

<svelte:head>
  <title>Migration Hub | Import Your Campaign into Codex Cryptica</title>
  <meta
    name="description"
    content="Every way to bring your campaign into Codex Cryptica: Obsidian, World Anvil, Kanka, LegendKeeper, Scabard, Chronica, and Thread Weaver Engine exports, all converted and previewed offline in your browser. Or turn any notes into a CIF JSON file with AI."
  />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href={pageUrl} />
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html `<scr` +
    `ipt type="application/ld+json">${breadcrumbSchema}</scr` +
    `ipt>`}
</svelte:head>

<div
  class="min-h-screen bg-theme-bg text-theme-text font-body flex flex-col"
  style:background-image="var(--bg-texture-overlay)"
>
  <div class="max-w-6xl mx-auto px-4 sm:px-6 py-16 flex-grow w-full">
    <div class="text-center mb-14">
      <div
        class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-micro font-mono font-medium bg-theme-primary/10 border border-theme-primary/20 text-theme-text mb-4"
      >
        <span class="icon-[lucide--folder-input] w-3.5 h-3.5" aria-hidden="true"
        ></span>
        Migration Hub
      </div>
      <h1
        class="font-header font-extrabold text-3xl md:text-5xl tracking-wide text-theme-text mb-4"
      >
        Bring Your Campaign Into Codex Cryptica
      </h1>
      <p
        class="text-base md:text-lg text-theme-text/90 leading-relaxed max-w-2xl mx-auto"
      >
        Every export below is parsed and previewed entirely in your browser.
        Nothing is uploaded anywhere. Pick the tool you're migrating from.
      </p>
    </div>

    <ul class="grid grid-cols-1 md:grid-cols-2 gap-5">
      {#each importers as importer (importer.slug)}
        <li>
          <a
            href="{cleanBase}/import/{importer.slug}"
            class="group block h-full rounded-2xl border border-theme-border/60 bg-theme-surface/35 p-6 hover:border-theme-primary/60 hover:bg-theme-surface/55 transition-colors"
          >
            <span
              class="block font-header text-lg font-bold mb-2 group-hover:text-theme-primary transition-colors"
              >{importer.h1}</span
            >

            <span class="block text-base text-theme-text leading-relaxed mb-4"
              >{importer.subheading}</span
            >

            <span
              class="inline-flex items-center gap-1.5 text-xs font-bold text-theme-text"
            >
              {importer.ctaText}
              <span
                class="icon-[lucide--arrow-right] w-3.5 h-3.5 transition-transform group-hover:translate-x-1"
                aria-hidden="true"
              ></span>
            </span>
          </a>
        </li>
      {/each}
    </ul>

    <section class="mt-14" aria-labelledby="ai-guides-heading">
      <h2
        id="ai-guides-heading"
        class="font-header text-2xl font-bold text-theme-text mb-2"
      >
        Coming from anywhere else?
      </h2>
      <p class="text-base text-theme-text/90 max-w-2xl mb-6">
        Let the AI assistant you already use write the import file. Whatever you
        give it goes to that provider; the import itself runs on your device.
      </p>
      <ul class="grid grid-cols-1 md:grid-cols-2 gap-5">
        {#each IMPORT_GUIDES as guide (guide.href)}
          <li>
            <a
              href="{cleanBase}{guide.href}"
              class="group flex h-full flex-col rounded-2xl border border-theme-primary/35 bg-theme-surface/45 p-6 hover:border-theme-primary/60 hover:bg-theme-surface/55 transition-colors"
            >
              <span
                class="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-theme-text mb-1.5"
              >
                <span class="{guide.icon} w-3.5 h-3.5" aria-hidden="true"
                ></span>
                {guide.eyebrow}
              </span>
              <span
                class="block font-header text-lg font-bold mb-2 group-hover:text-theme-primary transition-colors"
                >{guide.title}</span
              >
              <span class="block text-base text-theme-text leading-relaxed mb-4"
                >{guide.summary}</span
              >
              <span
                class="mt-auto inline-flex items-center gap-1.5 text-xs font-bold text-theme-text"
              >
                {guide.ctaText}
                <span
                  class="icon-[lucide--arrow-right] w-3.5 h-3.5 transition-transform group-hover:translate-x-1"
                  aria-hidden="true"
                ></span>
              </span>
            </a>
          </li>
        {/each}
      </ul>
    </section>
  </div>
</div>
