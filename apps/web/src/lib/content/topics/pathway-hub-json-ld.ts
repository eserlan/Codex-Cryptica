import {
  buildTopicBreadcrumbJsonLd,
  buildTopicCollectionJsonLd,
  type TopicCollectionLink,
} from "./json-ld";
import type { TopicPathwayHubConfig } from "./pathway-hub-types";

/** Every distinct guide, example, or generator linked from the pathways and tools sections. */
function listPathwayHubLinks(
  config: TopicPathwayHubConfig,
): TopicCollectionLink[] {
  const seen = new Set<string>();
  return [
    ...config.pathways.flatMap((pathway) => pathway.links),
    ...config.generators,
  ].filter((link) => !seen.has(link.href) && seen.add(link.href));
}

/** Builds schema.org `CollectionPage` + `ItemList` JSON-LD for a pathway topic hub. */
export function buildPathwayHubJsonLd(config: TopicPathwayHubConfig): string {
  return buildTopicCollectionJsonLd(config, listPathwayHubLinks(config));
}

export { buildTopicBreadcrumbJsonLd as buildPathwayHubBreadcrumbJsonLd };
