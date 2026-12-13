<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import type { TopicWorkflowStep } from "#lib/content/topics/types.js";
  import { classifyDiscoveryTarget } from "#lib/services/analytics/discovery-tracking.js";
  import { trackDiscoveryClick } from "#lib/actions/trackDiscoveryClick.js";
  import { TOPIC_LAYOUT } from "./topic-layout.js";

  let {
    slug,
    heading,
    intro,
    workflow,
    containerClass = "mb-12 border border-theme-border bg-theme-surface p-6",
    textured = false,
  }: {
    slug: string;
    heading: string;
    intro: string;
    workflow: TopicWorkflowStep[];
    containerClass?: string;
    textured?: boolean;
  } = $props();

  const cleanBase = basePath();
</script>

<!-- Workflow: ordered practical steps from premise to table-ready materials. -->
<section
  class={containerClass}
  style:background-image={textured ? "var(--bg-texture-overlay)" : undefined}
  aria-labelledby="{slug}-workflow"
>
  <h2
    id="{slug}-workflow"
    class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text"
  >
    {heading}
  </h2>
  <p class="mb-6 leading-relaxed text-theme-text {TOPIC_LAYOUT.measure}">
    {intro}
  </p>
  <ol class="{TOPIC_LAYOUT.ruled} gap-y-6">
    {#each workflow as item (item.step)}
      <li class="flex gap-4">
        <span
          aria-hidden="true"
          class="flex h-8 w-8 shrink-0 items-center justify-center border border-theme-primary font-mono text-sm text-theme-text"
        >
          {item.step}
        </span>
        <div>
          <h3 class="font-header text-base font-bold text-theme-text">
            {item.title}
          </h3>
          <p class="mt-1 text-base leading-relaxed text-theme-text">
            {item.description}
            <a
              href="{cleanBase}{item.recommendedResource.href}"
              class="font-bold text-theme-text underline decoration-theme-primary/40 underline-offset-4 transition-colors hover:decoration-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
              use:trackDiscoveryClick={{
                sourceKind: "topic",
                sourceId: slug,
                placement: "topic_workflow",
                ...classifyDiscoveryTarget(item.recommendedResource.href),
              }}>{item.recommendedResource.title}</a
            >.
          </p>
        </div>
      </li>
    {/each}
  </ol>
</section>
