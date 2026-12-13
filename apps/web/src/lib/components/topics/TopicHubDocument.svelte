<script lang="ts">
  import type { Snippet } from "svelte";
  import SeoHead from "#lib/components/seo/SeoHead.svelte";
  import { buildAbsoluteUrl } from "#lib/seo/site.js";
  import type { TopicHubBaseConfig } from "#lib/content/topics/types.js";
  import TopicHubShell from "./TopicHubShell.svelte";
  import TopicHubHeader from "./TopicHubHeader.svelte";
  import TopicPrimaryAction from "./TopicPrimaryAction.svelte";
  import TopicRelatedList from "./TopicRelatedList.svelte";

  let {
    config,
    jsonLd,
    relatedHeading,
    children,
  }: {
    config: TopicHubBaseConfig<string>;
    jsonLd: string[];
    relatedHeading: string;
    children: Snippet;
  } = $props();

  const canonical = $derived(buildAbsoluteUrl(config.canonicalPath));
</script>

<SeoHead
  title={config.metaTitle}
  description={config.description}
  canonicalUrl={canonical}
  image={config.ogImage}
  imageAlt={config.ogImageAlt}
  imageWidth={config.heroImage?.width}
  imageHeight={config.heroImage?.height}
  type="website"
  {jsonLd}
/>

<TopicHubShell slug={config.slug} canonicalPath={config.canonicalPath}>
  <TopicHubHeader
    title={config.title}
    label={config.label}
    leadParagraph={config.leadParagraph}
    heroImage={config.heroImage}
  />

  <TopicPrimaryAction slug={config.slug} action={config.primaryAction} />

  {@render children()}

  <TopicRelatedList
    slug={config.slug}
    heading={relatedHeading}
    topics={config.relatedTopics}
  />
</TopicHubShell>
