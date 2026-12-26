import { describe, expect, it } from "vitest";
import {
  STATIC_SITEMAP_ROUTES,
  configPageRoutes,
  contentRoute,
  escapeXml,
  generatorPageRoutes,
  hubThemeRoutes,
  importPageRoutes,
  nonSelfCanonicalGeneratorSlugs,
  renderSitemapDocument,
  renderSitemapUrl,
} from "./sitemap-routes";

describe("sitemap routes", () => {
  it("lists every static path once, each starting with a slash", () => {
    const paths = STATIC_SITEMAP_ROUTES.map((route) => route.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.every((path) => path.startsWith("/"))).toBe(true);
  });

  it("keeps retired /tools/* wrappers and llms text files out while retaining prep tools", () => {
    const paths = STATIC_SITEMAP_ROUTES.map((route) => route.path);
    for (const retiredPath of [
      "/tools/dnd-npc-generator",
      "/tools/faction-generator",
      "/tools/fantasy-name-generator",
      "/tools/rpg-npc-generator",
      "/tools/vampire-clan-generator",
      "/tools/cyberpunk-nomad-clan-generator",
      "/tools/quest-hook-generator",
    ]) {
      expect(paths).not.toContain(retiredPath);
    }
    expect(paths).toContain("/tools/idea-developer");
    expect(paths).toContain("/tools/session-prep-builder");
    expect(paths).toContain("/tools/magic-system-evaluator");
    expect(paths).not.toContain("/llms.txt");
    expect(paths).not.toContain("/llms-full.txt");
  });

  it("builds generated pages as monthly, priority 0.8", () => {
    expect(contentRoute("/vs/obsidian")).toEqual({
      path: "/vs/obsidian",
      changefreq: "monthly",
      priority: "0.8",
    });
  });

  it("escapes XML special characters in locations", () => {
    expect(escapeXml(`a&b<c>"d"'e'`)).toBe(
      "a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;",
    );
    const row = renderSitemapUrl({
      loc: "https://x.test/?a=1&b=2",
      changefreq: "weekly",
      priority: "0.5",
    });
    expect(row).toContain("<loc>https://x.test/?a=1&amp;b=2</loc>");
  });

  it("only writes lastmod when one is given", () => {
    const base = {
      loc: "https://x.test/",
      changefreq: "weekly" as const,
      priority: "1.0",
    };
    expect(renderSitemapUrl(base)).not.toContain("<lastmod>");
    expect(renderSitemapUrl({ ...base, lastmod: "2026-01-01" })).toContain(
      "<lastmod>2026-01-01</lastmod>",
    );
  });

  it("wraps rows in the urlset document with the stylesheet", () => {
    const xml = renderSitemapDocument(["  <url></url>"]);
    expect(xml).toContain(
      '<?xml-stylesheet type="text/xsl" href="/sitemap.xsl"?>',
    );
    expect(xml).toContain("<urlset");
    expect(xml).toContain("  <url></url>");
  });
});

describe("configPageRoutes", () => {
  it("maps solution and comparison slugs to their public paths", () => {
    const paths = configPageRoutes({
      solutions: { dm: {} },
      comparisons: { notion: {} },
    }).map((route) => route.path);
    expect(paths).toEqual(["/solutions/dm", "/vs/notion"]);
  });

  it("returns nothing for empty configs", () => {
    expect(configPageRoutes({ solutions: {}, comparisons: {} })).toEqual([]);
  });
});

describe("hubThemeRoutes", () => {
  it("maps theme slugs to /generators/<theme> routes", () => {
    expect(hubThemeRoutes(["fantasy", "sci-fi"]).map((r) => r.path)).toEqual([
      "/generators/fantasy",
      "/generators/sci-fi",
    ]);
  });

  it("handles empty iterables", () => {
    expect(hubThemeRoutes([])).toEqual([]);
    expect(hubThemeRoutes(new Set())).toEqual([]);
  });
});

describe("importPageRoutes", () => {
  it("maps importer config keys to /import/<slug> routes", () => {
    expect(
      importPageRoutes({ "obsidian-vault": {}, scabbard: {} }).map(
        (r) => r.path,
      ),
    ).toEqual(["/import/obsidian-vault", "/import/scabbard"]);
  });

  it("returns nothing for an empty object", () => {
    expect(importPageRoutes({})).toEqual([]);
  });
});

describe("nonSelfCanonicalGeneratorSlugs & generatorPageRoutes", () => {
  it("identifies generator slugs whose canonicalPath does not point to /generators/<slug>", () => {
    const excluded = nonSelfCanonicalGeneratorSlugs({
      "adventure-generator": {
        canonicalPath: "/generators/adventure-generator",
      },
      "adventure-idea-generator": {
        canonicalPath: "/generators/adventure-generator",
      },
    });
    expect([...excluded]).toEqual(["adventure-idea-generator"]);
    expect(nonSelfCanonicalGeneratorSlugs({})).toEqual(new Set());
  });

  it("emits generator routes while skipping excluded non-self-canonical slugs", () => {
    const excluded = new Set(["adventure-idea-generator"]);
    expect(
      generatorPageRoutes(
        ["adventure-generator", "adventure-idea-generator", "random"],
        excluded,
      ).map((r) => r.path),
    ).toEqual(["/generators/adventure-generator", "/generators/random"]);
    expect(generatorPageRoutes([])).toEqual([]);
  });
});
