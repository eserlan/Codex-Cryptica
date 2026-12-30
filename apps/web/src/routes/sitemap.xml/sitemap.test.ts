import { describe, it, expect, vi } from "vitest";
import { HUB_THEME_SLUGS } from "#lib/content/hub-themes.js";
import { GET } from "./+server";

const { RA_SLUGS } = vi.hoisted(() => ({
  RA_SLUGS: [
    "lore-oracle-not-the-author",
    "worldbuilding-tool-without-ai",
    "worldbuilding-ai-needs-your-lore",
    "drafts-are-not-canon",
    "ai-campaign-prep-without-losing-your-voice",
    "ai-slop-is-context-failure",
    "revising-your-lore-with-the-oracle",
  ],
}));

vi.mock("#lib/config/seo-pages.js", () => ({
  solutions: {
    "test-sol": { slug: "test-sol" },
  },
  featuresConfig: {
    "test-feat": { slug: "test-feat" },
  },
  importsConfig: {
    "test-import": { slug: "test-import" },
  },
}));

vi.mock("#lib/config/seo-comparisons.js", () => ({
  comparisons: {
    "test-comp": { slug: "test-comp" },
  },
}));

vi.mock("#lib/content/blog-content.js", () => ({
  loadLocalBlogArticles: vi.fn().mockReturnValue([
    { slug: "test-blog-post", publishedAt: "2026-06-01T12:00:00.000Z" },
    ...RA_SLUGS.map((slug) => ({
      slug,
      publishedAt: "2026-06-06T16:00:00.000Z",
    })),
  ]),
}));

describe("Sitemap.xml API Endpoint", () => {
  it("should return a valid XML response with all routes", async () => {
    const response = await GET();
    expect(response).toBeDefined();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/xml");

    const xml = await response.text();
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain("<urlset");
    expect(xml).toContain("https://codexcryptica.com/tools");
    expect(xml).toContain("https://codexcryptica.com/migrations");
    expect(xml).toContain("https://codexcryptica.com/generators");
    expect(xml).toContain("https://codexcryptica.com/generators/faction");
    // Regression check for #2850: these generator slugs previously drifted
    // out of the hand-maintained sitemap slug list and went undiscovered.
    expect(xml).toContain("https://codexcryptica.com/generators/puzzle");
    expect(xml).toContain(
      "https://codexcryptica.com/generators/faction-roster",
    );
    expect(xml).toContain(
      "https://codexcryptica.com/generators/dark-fantasy-faction",
    );
    expect(xml).toContain(
      "https://codexcryptica.com/generators/urban-fantasy-faction",
    );
    expect(xml).toContain("https://codexcryptica.com/generators/constellation");
    expect(xml).toContain("https://codexcryptica.com/generators/encounter");
    for (const retiredSlug of [
      "fantasy-name-generator",
      "rpg-npc-generator",
      "vampire-clan-generator",
      "cyberpunk-nomad-clan-generator",
      "quest-hook-generator",
      "dnd-npc-generator",
      "faction-generator",
    ]) {
      expect(xml).not.toContain(
        `https://codexcryptica.com/tools/${retiredSlug}`,
      );
    }
    expect(xml).toContain("https://codexcryptica.com/solutions/test-sol");
    expect(xml).toContain("https://codexcryptica.com/vs/test-comp");
    expect(xml).toContain("https://codexcryptica.com/features/test-feat");
    expect(xml).toContain("https://codexcryptica.com/import/test-import");
    expect(xml).toContain("https://codexcryptica.com/generators/npc");
    expect(xml).toContain(
      "https://codexcryptica.com/generators/adventure-generator",
    );
    expect(xml).toContain("https://codexcryptica.com/generators/random");
    for (const theme of HUB_THEME_SLUGS) {
      expect(xml).toContain(
        `<loc>https://codexcryptica.com/generators/${theme}</loc>`,
      );
    }
    expect(xml).not.toContain(
      "https://codexcryptica.com/generators/adventure-idea-generator",
    );
    expect(xml).not.toContain("https://codexcryptica.com/llms.txt");
    expect(xml).not.toContain("https://codexcryptica.com/llms-full.txt");
    expect(xml).toContain("https://codexcryptica.com/blog/test-blog-post");
    // Responsible AI pillar page
    expect(xml).toContain(
      "https://codexcryptica.com/responsible-ai-worldbuilding",
    );
    // All seven RA series articles
    for (const slug of RA_SLUGS) {
      expect(xml).toContain(`https://codexcryptica.com/blog/${slug}`);
    }
    expect(xml).toContain(
      "https://codexcryptica.com/resources/castle-floorplans",
    );
    expect(xml).toContain(
      "https://codexcryptica.com/resources/magic-system-evaluation-worksheet",
    );
    expect(xml).toContain("https://codexcryptica.com/publications");
    expect(xml).toContain("https://codexcryptica.com/topics/puzzles");
    expect(xml).toContain("https://codexcryptica.com/topics/pirates");
    expect(xml).toContain("https://codexcryptica.com/topics/solo-rpg");
    expect(xml).toContain("https://codexcryptica.com/topics/dnd");
    expect(xml).toContain("https://codexcryptica.com/topics/magic-systems");
    expect(xml).not.toContain(
      "https://codexcryptica.com/answers/how-do-i-find-a-tabletop-rpg-group-to-play-with",
    );
    expect(xml).not.toContain(
      "https://codexcryptica.com/answers/which-dice-do-i-roll-in-dnd-and-when",
    );
    expect(xml).not.toContain(
      "https://codexcryptica.com/answers/where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
    );
    expect(xml).toContain(
      "https://codexcryptica.com/answers/how-do-you-make-travel-interesting-in-a-tabletop-rpg",
    );
  });
});
