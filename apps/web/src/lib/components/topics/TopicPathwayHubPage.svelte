<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import type { TopicPathwayHubConfig } from "#lib/content/topics/pathway-hub-types.js";
  import {
    buildPathwayHubBreadcrumbJsonLd,
    buildPathwayHubJsonLd,
  } from "#lib/content/topics/pathway-hub-json-ld.js";
  import { classifyDiscoveryTarget } from "#lib/services/analytics/discovery-tracking.js";
  import { trackDiscoveryClick } from "#lib/actions/trackDiscoveryClick.js";
  import { TOPIC_LAYOUT } from "./topic-layout.js";
  import TopicHubDocument from "./TopicHubDocument.svelte";
  import TopicInlineExampleCard from "./TopicInlineExampleCard.svelte";
  import TopicToolsSection from "./TopicToolsSection.svelte";
  import TopicWorkflowSection from "./TopicWorkflowSection.svelte";

  let { config }: { config: TopicPathwayHubConfig } = $props();

  // A bare "/" base would make every link protocol-relative ("//answers/...").
  const cleanBase = basePath();

  const cardLinkClass =
    "font-header text-xl font-bold text-theme-text underline decoration-theme-primary/40 underline-offset-4 transition-colors hover:decoration-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text";
  const roundedSurfaceCard =
    "rounded-xl border border-theme-border bg-theme-surface p-6";
</script>

<TopicHubDocument
  {config}
  jsonLd={[
    buildPathwayHubJsonLd(config),
    buildPathwayHubBreadcrumbJsonLd(config),
  ]}
  relatedHeading={config.relatedHeading}
>
  <nav aria-label={config.pathwaysNavLabel} class="mb-12">
    <ul class="flex list-none flex-wrap gap-2">
      {#each config.pathways as pathway (pathway.id)}
        <li>
          <a
            href="#{config.slug}-{pathway.id}"
            class="inline-flex min-h-[32px] items-center gap-2 border border-theme-text px-3 py-1 font-mono text-xs text-theme-text transition-colors hover:border-theme-primary hover:text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
          >
            <span class="icon-[lucide--compass] h-3.5 w-3.5" aria-hidden="true"
            ></span>
            <span>{pathway.heading}</span>
          </a>
        </li>
      {/each}
    </ul>
  </nav>

  <!-- Hard, soft and hybrid magic framed against author intent. -->
  <section class="mb-14" aria-labelledby="{config.slug}-intent">
    <h2
      id="{config.slug}-intent"
      class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
    >
      {config.intentSpectrum.heading}
    </h2>
    <p class="mb-4 leading-relaxed text-theme-text {TOPIC_LAYOUT.measure}">
      {config.intentSpectrum.intro}
    </p>
    <p
      class="mb-6 border-l-2 border-theme-primary pl-4 text-base leading-relaxed text-theme-text {TOPIC_LAYOUT.measure}"
    >
      {config.intentSpectrum.note}
    </p>
    <ul class="grid list-none grid-cols-1 gap-4 lg:grid-cols-3">
      {#each config.intentSpectrum.kinds as kind (kind.id)}
        <li
          class="{roundedSurfaceCard} shadow-sm"
          style:background-image="var(--bg-texture-overlay)"
          data-testid="magic-kind-{kind.id}"
        >
          <p
            class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
          >
            {kind.tagline}
          </p>
          <h3 class="font-header text-xl font-bold text-theme-text">
            {kind.name}
          </h3>
          <dl
            class="mt-4 space-y-3 border-t border-theme-border pt-4 text-base"
          >
            <div>
              <dt class="font-header text-sm font-bold text-theme-text">
                Author intent
              </dt>
              <dd class="mt-0.5 leading-relaxed text-theme-text">
                {kind.intent}
              </dd>
            </div>
            <div>
              <dt class="font-header text-sm font-bold text-theme-text">
                What players know
              </dt>
              <dd class="mt-0.5 leading-relaxed text-theme-text">
                {kind.predictability}
              </dd>
            </div>
            <div>
              <dt class="font-header text-sm font-bold text-theme-text">
                How tension holds
              </dt>
              <dd class="mt-0.5 leading-relaxed text-theme-text">
                {kind.tension}
              </dd>
            </div>
            <div>
              <dt class="font-header text-sm font-bold text-theme-text">
                Common pitfall
              </dt>
              <dd class="mt-0.5 leading-relaxed text-theme-text">
                {kind.pitfall}
              </dd>
            </div>
          </dl>
        </li>
      {/each}
    </ul>
  </section>

  <!-- Curated pathways: Creation, Evaluation & Mechanics, World Consequences. -->
  <section class="mb-14" aria-labelledby="{config.slug}-pathways">
    <h2
      id="{config.slug}-pathways"
      class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
    >
      {config.pathwaysHeading}
    </h2>
    <p class="mb-8 leading-relaxed text-theme-text {TOPIC_LAYOUT.measure}">
      {config.pathwaysIntro}
    </p>

    {#each config.pathways as pathway (pathway.id)}
      <section
        id="{config.slug}-{pathway.id}"
        class="mb-12 scroll-mt-8 last:mb-0"
        aria-labelledby="{config.slug}-{pathway.id}-heading"
        data-testid="pathway-{pathway.id}"
      >
        <h3
          id="{config.slug}-{pathway.id}-heading"
          class="mb-1 font-header text-2xl font-bold text-theme-text"
        >
          {pathway.heading}
        </h3>
        <p class="mb-2 font-mono text-xs text-theme-text">
          “{pathway.question}”
        </p>
        <p class="mb-5 leading-relaxed text-theme-text {TOPIC_LAYOUT.measure}">
          {pathway.intro}
        </p>
        <ul class={TOPIC_LAYOUT.cards}>
          {#each pathway.links as link (link.href)}
            <li
              class={roundedSurfaceCard}
              style:background-image="var(--bg-texture-overlay)"
            >
              <p
                class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
              >
                {link.badge}
              </p>
              <a
                href="{cleanBase}{link.href}"
                class={cardLinkClass}
                use:trackDiscoveryClick={{
                  sourceKind: "topic",
                  sourceId: config.slug,
                  placement: `topic_pathway_${pathway.id}`,
                  ...classifyDiscoveryTarget(link.href),
                }}>{link.title}</a
              >
              <p class="mt-2 text-base leading-relaxed text-theme-text">
                {link.description}
              </p>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </section>

  <!-- Original worked example showing creation, intent, mechanics and society. -->
  {#if config.inlineExample}
    <section class="mb-14" aria-labelledby="{config.slug}-examples">
      <h2
        id="{config.slug}-examples"
        class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
      >
        {config.examplesHeading}
      </h2>
      <p class="mb-6 leading-relaxed text-theme-text {TOPIC_LAYOUT.measure}">
        {config.examplesIntro}
      </p>
      <TopicInlineExampleCard
        example={config.inlineExample}
        highlightLabel={config.exampleHighlightLabel}
      />
    </section>
  {/if}

  <TopicToolsSection
    slug={config.slug}
    heading={config.toolsHeading}
    intro={config.toolsIntro}
    tools={config.generators}
    sectionClass="mb-14"
    cardClass={roundedSurfaceCard}
    textured
  />

  <TopicWorkflowSection
    slug={config.slug}
    heading={config.workflowHeading}
    intro={config.workflowIntro}
    workflow={config.workflow}
    containerClass="mb-12 {roundedSurfaceCard}"
    textured
  />
</TopicHubDocument>
