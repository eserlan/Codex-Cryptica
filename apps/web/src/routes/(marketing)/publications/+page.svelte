<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import SeoHead from "#lib/components/seo/SeoHead.svelte";
  import { buildAbsoluteUrl } from "#lib/seo/site.js";
  import {
    ARTICLES,
    SUPPLEMENTS,
    type Article,
    type Supplement,
  } from "#lib/content/publications/publications.js";
  import { buildPublicationsJsonLd } from "#lib/content/publications/json-ld.js";

  const cleanBase = basePath();

  const DESCRIPTION =
    "Tabletop RPG supplements from Codex Cryptica Publishing, and articles on worldbuilding written for other sites.";

  const dateFormat = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
</script>

{#snippet card(
  item: Supplement | Article,
  facts: string,
  linkLabel: string,
  note?: string,
)}
  <li
    class="flex flex-col items-start rounded-xl border border-theme-border bg-theme-surface p-5 shadow-md"
    style:background-image="var(--bg-texture-overlay)"
  >
    {#if item.series}
      <p class="font-mono text-xs text-theme-text">{item.series}</p>
    {/if}
    <h3 class="mt-1 font-header text-lg font-bold text-theme-text">
      {item.title}
    </h3>
    <p class="mt-1 text-sm text-theme-text">{facts}</p>
    <p class="mt-3 text-base leading-relaxed text-theme-text">
      {item.description}
    </p>
    {#if note}
      <p class="mt-3 text-sm leading-relaxed text-theme-text">{note}</p>
    {/if}
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      class="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-theme-text underline decoration-theme-primary/40 underline-offset-4 transition-colors hover:decoration-theme-primary"
    >
      {linkLabel}<span class="sr-only">: {item.title} (opens in a new tab)</span
      >
      <span class="icon-[lucide--external-link] h-3.5 w-3.5" aria-hidden="true"
      ></span>
    </a>
  </li>
{/snippet}

<SeoHead
  title="Publications | Codex Cryptica"
  description={DESCRIPTION}
  canonicalUrl={buildAbsoluteUrl("/publications")}
  jsonLd={[buildPublicationsJsonLd(SUPPLEMENTS, ARTICLES)]}
/>

<div
  class="bg-theme-bg text-theme-text font-body selection:bg-theme-primary selection:text-theme-bg"
  style:background-image="var(--bg-texture-overlay)"
>
  <div class="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-20 lg:px-8">
    <nav aria-label="Breadcrumb" class="mb-8">
      <a
        href="{cleanBase}/explore"
        class="inline-flex items-center gap-2 font-mono text-xs text-theme-text underline-offset-4 hover:underline"
      >
        <span class="icon-[lucide--arrow-left] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Explore
      </a>
    </nav>

    <div class="mb-12 max-w-2xl">
      <h1
        class="mb-4 font-header text-3xl font-bold tracking-tight text-theme-text sm:text-5xl"
      >
        Publications
      </h1>
      <p class="text-lg leading-relaxed text-theme-text">
        Supplements you can bring to the table, and articles written for other
        sites by the developer behind Codex Cryptica.
      </p>
    </div>

    <section class="mb-14" aria-labelledby="supplements">
      <h2
        id="supplements"
        class="font-header text-xl font-bold text-theme-text"
      >
        Supplements
      </h2>
      <ul class="mt-6 grid list-none gap-6 lg:grid-cols-2">
        {#each SUPPLEMENTS as item (item.id)}
          {@render card(
            item,
            [...item.details, item.price].join(" · "),
            `Get it on ${item.storeName}`,
            item.aiDisclosure,
          )}
        {/each}
      </ul>
    </section>

    <section aria-labelledby="articles">
      <h2 id="articles" class="font-header text-xl font-bold text-theme-text">
        Articles
      </h2>
      <ul class="mt-6 grid list-none gap-6 lg:grid-cols-2">
        {#each ARTICLES as item (item.id)}
          {@render card(
            item,
            `${item.siteName} · ${dateFormat.format(new Date(item.publishedOn))}`,
            `Read on ${item.siteName}`,
          )}
        {/each}
      </ul>
    </section>
  </div>
</div>
