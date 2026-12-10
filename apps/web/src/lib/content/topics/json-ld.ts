import { safeJsonLd } from "#lib/utils/json-ld.js";
import { buildAbsoluteUrl } from "#lib/seo/site.js";
import type { TopicHubConfig } from "./types";

export interface TopicCollectionLink {
  title: string;
  href: string;
  description: string;
}

/**
 * `CollectionPage` + `ItemList` structured data shared across topic hubs.
 */
export function buildTopicCollectionJsonLd(
  meta: Pick<
    TopicHubConfig,
    "title" | "description" | "canonicalPath" | "structuredData"
  >,
  items: readonly TopicCollectionLink[],
): string {
  return safeJsonLd({
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: meta.title,
    headline: meta.title,
    description: meta.description,
    url: buildAbsoluteUrl(meta.canonicalPath),
    about: {
      "@type": "Thing",
      name: meta.structuredData.aboutName,
      description: meta.structuredData.aboutDescription,
    },
    mainEntity: {
      "@type": "ItemList",
      name: meta.structuredData.itemListName,
      description: meta.structuredData.itemListDescription,
      itemListElement: items.map((entry, index) => ({
        "@type": "ListItem",
        position: index + 1,
        item: {
          "@type": "WebPage",
          name: entry.title,
          url: buildAbsoluteUrl(entry.href),
          description: entry.description,
        },
      })),
    },
  });
}

/**
 * `CollectionPage` structured data representing a topic hub as an
 * authoritative collection of related guides, worked examples, and generation tools.
 */
export function buildTopicJsonLd(config: TopicHubConfig): string {
  return buildTopicCollectionJsonLd(config, [
    ...config.coreGuides,
    ...config.workedExamples,
    ...config.generators,
  ]);
}

/**
 * `BreadcrumbList` structured data for a topic hub: Home > Explore > Topics > hub.
 */
export function buildTopicBreadcrumbJsonLd(
  config: Pick<TopicHubConfig, "canonicalPath" | "structuredData">,
): string {
  return safeJsonLd({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: buildAbsoluteUrl("/"),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Explore",
        item: buildAbsoluteUrl("/explore"),
      },
      {
        "@type": "ListItem",
        position: 3,
        name: "Topics",
        item: buildAbsoluteUrl("/topics"),
      },
      {
        "@type": "ListItem",
        position: 4,
        name: config.structuredData.breadcrumbLabel,
        item: buildAbsoluteUrl(config.canonicalPath),
      },
    ],
  });
}
