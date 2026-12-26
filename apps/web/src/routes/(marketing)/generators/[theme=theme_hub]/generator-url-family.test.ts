import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { slugMeta } from "#lib/components/seo/generator-page-meta.js";
import { GENERATOR_SLUGS } from "#lib/components/seo/generator-slugs.js";
import { HUB_SLUG_TO_THEME_ID } from "#lib/components/seo/generator-theme-maps.js";
import { HUB_THEME_SLUGS } from "#lib/content/hub-themes.js";
import { themeConfig } from "./theme-config";
import {
  generatorCardUrl,
  hubOrigin,
  hubStructuredData,
} from "./theme-hub-metadata";

// Pre-existing alias tracked separately from #6378:
// `adventure-idea-generator` points its canonical to `/generators/adventure-generator`.
const ALLOWED_CANONICAL_ALIASES: Record<string, string> = {
  "adventure-idea-generator": "/generators/adventure-generator",
};

const THEMED_GENERATOR_URL_RE = new RegExp(
  `/generators/(?:${HUB_THEME_SLUGS.join("|")})/[^/?#]+`,
);

function findInvalidCardUrls(urls: readonly string[]): string[] {
  return urls.filter((url) => {
    const path = url.startsWith(hubOrigin) ? url.slice(hubOrigin.length) : url;
    return (
      THEMED_GENERATOR_URL_RE.test(path) ||
      path.includes("//") ||
      !/^\/generators\/[a-z0-9-]+$/.test(path)
    );
  });
}

function findInvalidSitemapLocs(locs: readonly string[]): string[] {
  return locs.filter((loc) => {
    if (!loc.startsWith(hubOrigin)) return true;
    const path = loc.slice(hubOrigin.length);
    return path.includes("//") || THEMED_GENERATOR_URL_RE.test(path);
  });
}

function findCanonicalMismatches(
  entries: ReadonlyArray<[string, { canonicalPath: string }]>,
  allowlist: Readonly<Record<string, string>> = ALLOWED_CANONICAL_ALIASES,
): string[] {
  const mismatches: string[] = [];
  for (const [slug, meta] of entries) {
    const expected = allowlist[slug] ?? `/generators/${slug}`;
    if (meta.canonicalPath !== expected) {
      mismatches.push(`${slug}: ${meta.canonicalPath} !== ${expected}`);
    }
  }
  return mismatches;
}

function readSitemapLocs(): string[] {
  const xml = readFileSync(join(process.cwd(), "static/sitemap.xml"), "utf8");
  return [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
}

describe("Generator URL family consolidation (#6378)", () => {
  it("emits only canonical /generators/<slug> card links and ItemList URLs across all 16 hubs", () => {
    for (const theme of HUB_THEME_SLUGS) {
      const config = themeConfig[theme];
      const cardUrls = config.cards.map((card) =>
        generatorCardUrl("", card.slug),
      );
      expect(findInvalidCardUrls(cardUrls), theme).toEqual([]);
      expect(cardUrls).toEqual(
        config.cards.map((card) => `/generators/${card.slug}`),
      );

      const [, itemListJson] = hubStructuredData(theme, config);
      const itemList = JSON.parse(itemListJson) as {
        itemListElement: Array<{ url: string }>;
      };
      const itemUrls = itemList.itemListElement.map((entry) => entry.url);
      expect(findInvalidCardUrls(itemUrls), `${theme} ItemList`).toEqual([]);
      expect(itemUrls).toEqual(
        config.cards.map((card) => `${hubOrigin}/generators/${card.slug}`),
      );
    }
  });

  it("maintains a 1:1 bijection between themeConfig.localStorageId and HUB_SLUG_TO_THEME_ID", () => {
    const mappedThemeIds = HUB_THEME_SLUGS.map((theme) => {
      const configId = themeConfig[theme].localStorageId;
      expect(configId, theme).toBe(HUB_SLUG_TO_THEME_ID[theme]);
      return configId;
    });
    expect(new Set(mappedThemeIds).size).toBe(HUB_THEME_SLUGS.length);
  });

  it("lists every primary generator slug and genre hub in sitemap.xml with zero aliases, duplicates, or themed URLs", () => {
    const locs = readSitemapLocs();
    expect(findInvalidSitemapLocs(locs)).toEqual([]);

    const locSet = new Set(locs);
    expect(locSet.size).toBe(locs.length);
    for (const slug of GENERATOR_SLUGS) {
      if (slug === "random" || slug in ALLOWED_CANONICAL_ALIASES) continue;
      expect(locSet.has(`${hubOrigin}/generators/${slug}`), slug).toBe(true);
    }
    for (const alias of Object.keys(ALLOWED_CANONICAL_ALIASES)) {
      expect(locSet.has(`${hubOrigin}/generators/${alias}`), alias).toBe(false);
    }
    for (const theme of HUB_THEME_SLUGS) {
      expect(locSet.has(`${hubOrigin}/generators/${theme}`), theme).toBe(true);
    }
  });

  it("keeps every slugMeta canonicalPath aligned with /generators/<slug> outside the explicit allowlist", () => {
    expect(findCanonicalMismatches(Object.entries(slugMeta))).toEqual([]);
  });

  it("rejects themed URLs, double-slash paths, and un-allowlisted canonical mismatches", () => {
    expect(
      findInvalidCardUrls([
        "https://codexcryptica.com/generators/superhero/origin-generator",
        "//generators/star-system",
      ]),
    ).toEqual([
      "https://codexcryptica.com/generators/superhero/origin-generator",
      "//generators/star-system",
    ]);

    expect(
      findInvalidSitemapLocs([
        "https://codexcryptica.com/generators/space-opera-resistance/star-system",
        "https://codexcryptica.com//generators/star-system",
      ]),
    ).toEqual([
      "https://codexcryptica.com/generators/space-opera-resistance/star-system",
      "https://codexcryptica.com//generators/star-system",
    ]);

    expect(
      findCanonicalMismatches([
        ["star-system", { canonicalPath: "/generators/fantasy/star-system" }],
      ]),
    ).toEqual([
      "star-system: /generators/fantasy/star-system !== /generators/star-system",
    ]);
  });
});
