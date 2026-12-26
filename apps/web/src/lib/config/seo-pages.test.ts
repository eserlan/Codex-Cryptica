import { describe, expect, it } from "vitest";
import { comparisons } from "./seo-comparisons";
import { solutions, type SEOPageData } from "./seo-pages";

const LEGACY_TOOL_PATHS = [
  "/tools/fantasy-name-generator",
  "/tools/rpg-npc-generator",
  "/tools/vampire-clan-generator",
  "/tools/cyberpunk-nomad-clan-generator",
  "/tools/quest-hook-generator",
  "/tools/dnd-npc-generator",
  "/tools/faction-generator",
] as const;

function collectLegacyToolLinks(
  pages: Record<string, SEOPageData>,
): Array<{ slug: string; field: string; href: string }> {
  const hits: Array<{ slug: string; field: string; href: string }> = [];
  for (const [slug, page] of Object.entries(pages)) {
    const candidates: Array<[string, string | undefined]> = [
      ["secondaryCtaHref", page.secondaryCtaHref],
      ...(page.relatedLinks ?? []).map((link, index): [string, string] => [
        `relatedLinks[${index}].href`,
        link.href,
      ]),
    ];
    for (const [field, href] of candidates) {
      if (!href) continue;
      if (
        LEGACY_TOOL_PATHS.some(
          (legacy) =>
            href === legacy ||
            href.startsWith(`${legacy}?`) ||
            href.startsWith(`${legacy}#`),
        )
      ) {
        hits.push({ slug, field, href });
      }
    }
  }
  return hits;
}

describe("solution page secondary CTAs", () => {
  it("send the name generator CTA to the canonical route (#4392)", () => {
    expect(solutions["ai-worldbuilding-tool"].secondaryCtaHref).toBe(
      "/generators/fantasy-names",
    );
  });

  it("never link any of the 7 retired legacy /tools/* wrapper paths in solutions or comparisons", () => {
    expect(collectLegacyToolLinks(solutions)).toEqual([]);
    expect(collectLegacyToolLinks(comparisons)).toEqual([]);
  });
});
