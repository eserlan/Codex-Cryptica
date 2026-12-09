<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import type { TopicHubConfig } from "#lib/content/topics/types.js";
  import {
    buildTopicJsonLd,
    buildTopicBreadcrumbJsonLd,
  } from "#lib/content/topics/json-ld.js";
  import { classifyDiscoveryTarget } from "#lib/services/analytics/discovery-tracking.js";
  import { trackDiscoveryClick } from "#lib/actions/trackDiscoveryClick.js";
  import { TOPIC_LAYOUT } from "./topic-layout.js";
  import TopicHubDocument from "./TopicHubDocument.svelte";
  import TopicInlineExampleCard from "./TopicInlineExampleCard.svelte";
  import TopicToolsSection from "./TopicToolsSection.svelte";
  import TopicWorkflowSection from "./TopicWorkflowSection.svelte";

  let { config }: { config: TopicHubConfig } = $props();

  // A bare "/" base would make every link protocol-relative ("//answers/...").
  const cleanBase = basePath();
</script>

{#snippet thesis()}
  <section class="mb-12" aria-labelledby="{config.slug}-thesis">
    <h2
      id="{config.slug}-thesis"
      class="mb-4 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
    >
      {config.copy.thesisHeading}
    </h2>
    {#if config.copy.thesisIntro}
      <p class="mb-6 leading-relaxed text-theme-text {TOPIC_LAYOUT.measure}">
        {config.copy.thesisIntro}
      </p>
    {/if}
    <div class={TOPIC_LAYOUT.ruled}>
      {#each config.thesisPoints as point (point.title)}
        <div class="border-l border-theme-border pl-5">
          <h3 class="font-header text-base font-bold text-theme-text">
            {point.title}
          </h3>
          <p class="mt-1 leading-relaxed text-theme-text">{point.summary}</p>
        </div>
      {/each}
    </div>
  </section>
{/snippet}

<TopicHubDocument
  {config}
  jsonLd={[buildTopicJsonLd(config), buildTopicBreadcrumbJsonLd(config)]}
  relatedHeading={config.copy.relatedHeading}
>
  <!-- Standalone explanatory copy: the ideas that make this topic play differently. -->
  {@render thesis()}

  <!-- Learn: the strongest Answers and guides. -->
  <section class="mb-12" aria-labelledby="{config.slug}-learn">
    <h2
      id="{config.slug}-learn"
      class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
    >
      {config.copy.learnHeading}
    </h2>
    <p class="mb-6 leading-relaxed text-theme-text {TOPIC_LAYOUT.measure}">
      {config.copy.learnIntro}
    </p>
    <ul class={TOPIC_LAYOUT.cards}>
      {#each config.coreGuides as guide (guide.href)}
        <li class="border border-theme-border bg-theme-surface p-6">
          <p
            class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
          >
            {guide.focus}
          </p>
          <a
            href="{cleanBase}{guide.href}"
            class="font-header text-xl font-bold text-theme-text underline decoration-theme-primary/40 underline-offset-4 transition-colors hover:decoration-theme-text"
            use:trackDiscoveryClick={{
              sourceKind: "topic",
              sourceId: config.slug,
              placement: "topic_learn",
              ...classifyDiscoveryTarget(guide.href),
            }}>{guide.title}</a
          >
          <p class="mt-2 text-base leading-relaxed text-theme-text">
            {guide.description}
          </p>
        </li>
      {/each}
    </ul>
  </section>

  <!-- Examples: worked scores across genres. -->
  <section class="mb-12" aria-labelledby="{config.slug}-examples">
    <h2
      id="{config.slug}-examples"
      class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
    >
      {config.copy.examplesHeading}
    </h2>
    <p class="mb-6 leading-relaxed text-theme-text {TOPIC_LAYOUT.measure}">
      {config.copy.examplesIntro}
    </p>
    {#if config.inlineExample}
      <TopicInlineExampleCard
        example={config.inlineExample}
        highlightLabel={config.copy.exampleHighlightLabel}
      />
    {/if}
    {#if config.workedExamples.length > 0}
      <ul class={TOPIC_LAYOUT.cards}>
        {#each config.workedExamples as example (example.href)}
          <li class="border border-theme-border bg-theme-surface p-6">
            {#if example.image}
              <a
                href="{cleanBase}{example.href}"
                class="mb-4 block overflow-hidden border border-theme-border"
                use:trackDiscoveryClick={{
                  sourceKind: "topic",
                  sourceId: config.slug,
                  placement: "topic_example",
                  ...classifyDiscoveryTarget(example.href),
                }}
              >
                <img
                  src={example.image.src}
                  alt={example.image.alt}
                  width={example.image.width}
                  height={example.image.height}
                  loading="lazy"
                  decoding="async"
                  class="aspect-[16/9] w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
                />
              </a>
            {/if}
            <p
              class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
            >
              {example.genre}
            </p>
            <a
              href="{cleanBase}{example.href}"
              class="font-header text-xl font-bold text-theme-text underline decoration-theme-primary/40 underline-offset-4 transition-colors hover:decoration-theme-text"
              use:trackDiscoveryClick={{
                sourceKind: "topic",
                sourceId: config.slug,
                placement: "topic_example",
                ...classifyDiscoveryTarget(example.href),
              }}>{example.title}</a
            >

            <p class="mt-2 text-base leading-relaxed text-theme-text">
              {example.description}
            </p>

            <p class="mt-2 text-base leading-relaxed text-theme-text">
              <strong class="font-bold"
                >{config.copy.exampleHighlightLabel}</strong
              >
              {example.highlight}.
            </p>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <TopicToolsSection
    slug={config.slug}
    heading={config.copy.toolsHeading}
    intro={config.copy.toolsIntro}
    tools={config.generators}
  />

  <TopicWorkflowSection
    slug={config.slug}
    heading={config.copy.workflowHeading}
    intro={config.copy.workflowIntro}
    workflow={config.workflow}
  />
</TopicHubDocument>
