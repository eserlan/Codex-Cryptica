import { safeJsonLd } from "#lib/utils/json-ld.js";
import { buildAbsoluteUrl } from "#lib/seo/site.js";
import type { FloorplanResource } from "./castle-floorplans";
import type { EvaluationDimensionDefinition } from "./magic-system-evaluation-worksheet";

/**
 * `CollectionPage` wrapping an `ItemList` of external `WebPage` items: this
 * page curates outbound links rather than hosting the plans itself, so the
 * listed items point at the original publishers, not at Codex Cryptica.
 */
export function buildCastleFloorplansJsonLd(
  resources: FloorplanResource[],
): string {
  return safeJsonLd({
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Great Castle Floorplans for RPGs and Worldbuilding",
    url: buildAbsoluteUrl("/resources/castle-floorplans"),
    mainEntity: {
      "@type": "ItemList",
      itemListElement: resources.map((resource, index) => ({
        "@type": "ListItem",
        position: index + 1,
        item: {
          "@type": "WebPage",
          name: resource.name,
          url: resource.url,
          description: resource.description,
        },
      })),
    },
  });
}

export function buildCastleFloorplansBreadcrumbJsonLd(): string {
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
        name: "Castle Floorplans",
        item: buildAbsoluteUrl("/resources/castle-floorplans"),
      },
    ],
  });
}

export function buildMagicWorksheetJsonLd(
  dimensions: readonly EvaluationDimensionDefinition[],
): string {
  return safeJsonLd({
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: "Magic System Evaluation Worksheet",
    description:
      "A free, reusable, copyable and print-friendly ten-dimension self-assessment worksheet for evaluating hard, soft, or hybrid magic systems against your own design goals.",
    url: buildAbsoluteUrl("/resources/magic-system-evaluation-worksheet"),
    isAccessibleForFree: true,
    inLanguage: "en-GB",
    mainEntity: {
      "@type": "ItemList",
      name: "Ten Magic System Evaluation Dimensions",
      itemListElement: dimensions.map((dimension) => ({
        "@type": "ListItem",
        position: dimension.number,
        name: dimension.title,
        description: dimension.coreQuestion,
      })),
    },
  });
}

export function buildMagicWorksheetBreadcrumbJsonLd(): string {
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
        name: "Magic System Evaluation Worksheet",
        item: buildAbsoluteUrl("/resources/magic-system-evaluation-worksheet"),
      },
    ],
  });
}
