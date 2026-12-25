import { describe, expect, it } from "vitest";
import { HUB_THEME_SLUGS } from "#lib/content/hub-themes.js";
import { themeConfig } from "./theme-config";
import {
  generatorCardUrl,
  hubCanonicalUrl,
  hubStructuredData,
} from "./theme-hub-metadata";

describe("theme hub metadata", () => {
  it.each(HUB_THEME_SLUGS)(
    "describes the collection, ordered cards and breadcrumbs for %s",
    (theme) => {
      const config = themeConfig[theme];
      const url = `https://codexcryptica.com/generators/${theme}`;
      const [collection, list, breadcrumbs] = hubStructuredData(
        theme,
        config,
      ).map((json) => JSON.parse(json));
      expect(hubCanonicalUrl(theme)).toBe(url);
      expect(collection).toEqual({
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: config.metaTitle,
        description: config.metaDescription,
        url,
        inLanguage: "en",
      });
      expect(list).toMatchObject({
        "@type": "ItemList",
        numberOfItems: config.cards.length,
        url,
      });
      expect(list.itemListElement).toEqual(
        config.cards.map((card, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: card.label,
          description: card.summary,
          url: `https://codexcryptica.com/generators/${card.slug}`,
        })),
      );
      expect(
        breadcrumbs.itemListElement.map((item: { item: string }) => item.item),
      ).toEqual([
        "https://codexcryptica.com",
        "https://codexcryptica.com/generators",
        url,
      ]);
    },
  );

  it("points card URLs to canonical generator routes and strips trailing prefix slashes", () => {
    expect(generatorCardUrl("/codex", "ship-generator")).toBe(
      "/codex/generators/ship-generator",
    );
    expect(generatorCardUrl("/codex", "random")).toBe(
      "/codex/generators/random",
    );
    expect(generatorCardUrl("", "npc")).toBe("/generators/npc");
    expect(generatorCardUrl("/", "star-system")).toBe(
      "/generators/star-system",
    );
    expect(generatorCardUrl("/codex/", "star-system")).toBe(
      "/codex/generators/star-system",
    );
  });

  it("safely serialises hostile content without closing a script tag", () => {
    const config = {
      ...themeConfig.fantasy,
      metaTitle: "</script><script>alert(1)</script>",
    };
    const [collection] = hubStructuredData("fantasy", config);
    expect(collection).not.toContain("</script>");
    expect(JSON.parse(collection).name).toBe(config.metaTitle);
  });
});
