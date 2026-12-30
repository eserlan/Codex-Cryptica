import { safeJsonLd } from "#lib/utils/json-ld.js";
import { buildAbsoluteUrl } from "#lib/seo/site.js";
import type { Article, Supplement } from "./publications";

/** `CollectionPage` listing work hosted elsewhere, so items use external URLs. */
export function buildPublicationsJsonLd(
  supplements: Supplement[],
  articles: Article[],
): string {
  const items = [
    ...supplements.map(({ title, url, description }) => ({
      "@type": "CreativeWork",
      name: title,
      url,
      description,
    })),
    ...articles.map(({ title, url, description, publishedOn }) => ({
      "@type": "Article",
      headline: title,
      url,
      description,
      datePublished: publishedOn,
    })),
  ];

  return safeJsonLd({
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Codex Cryptica Publications",
    url: buildAbsoluteUrl("/publications"),
    mainEntity: {
      "@type": "ItemList",
      itemListElement: items.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        item,
      })),
    },
  });
}
