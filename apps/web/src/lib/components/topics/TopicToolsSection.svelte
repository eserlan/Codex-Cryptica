<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import type { TopicToolLink } from "#lib/content/topics/types.js";
  import { classifyDiscoveryTarget } from "#lib/services/analytics/discovery-tracking.js";
  import { trackDiscoveryClick } from "#lib/actions/trackDiscoveryClick.js";
  import { TOPIC_LAYOUT } from "./topic-layout.js";

  let {
    slug,
    heading,
    intro,
    tools,
    sectionClass = "mb-12",
    cardClass = "border border-theme-border bg-theme-surface p-6",
    textured = false,
  }: {
    slug: string;
    heading: string;
    intro: string;
    tools: TopicToolLink[];
    sectionClass?: string;
    cardClass?: string;
    textured?: boolean;
  } = $props();

  const cleanBase = basePath();
</script>

<!-- Tools: live generators and helpers linked from the topic hub. -->
<section class={sectionClass} aria-labelledby="{slug}-tools">
  <h2
    id="{slug}-tools"
    class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
  >
    {heading}
  </h2>
  <p class="mb-6 leading-relaxed text-theme-text {TOPIC_LAYOUT.measure}">
    {intro}
  </p>
  <ul class={TOPIC_LAYOUT.cards}>
    {#each tools as tool (tool.href)}
      <li
        class={cardClass}
        style:background-image={textured
          ? "var(--bg-texture-overlay)"
          : undefined}
      >
        {#if tool.image}
          <a
            href="{cleanBase}{tool.href}"
            class="mb-4 block overflow-hidden border border-theme-border"
            use:trackDiscoveryClick={{
              sourceKind: "topic",
              sourceId: slug,
              placement: "topic_tool",
              ...classifyDiscoveryTarget(tool.href),
            }}
          >
            <img
              src={tool.image.src}
              alt={tool.image.alt}
              width={tool.image.width}
              height={tool.image.height}
              loading="lazy"
              decoding="async"
              class="aspect-[16/10] w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
            />
          </a>
        {/if}
        {#if tool.badge}
          <p
            class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
          >
            {tool.badge}
          </p>
        {/if}
        <a
          href="{cleanBase}{tool.href}"
          class="font-header text-xl font-bold text-theme-text underline decoration-theme-primary/40 underline-offset-4 transition-colors hover:decoration-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
          use:trackDiscoveryClick={{
            sourceKind: "topic",
            sourceId: slug,
            placement: "topic_tool",
            ...classifyDiscoveryTarget(tool.href),
          }}>{tool.title}</a
        >
        <p class="mt-2 text-base leading-relaxed text-theme-text">
          {tool.description}
        </p>
      </li>
    {/each}
  </ul>
</section>
