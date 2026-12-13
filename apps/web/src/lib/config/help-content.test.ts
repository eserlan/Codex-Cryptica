import { describe, it, expect } from "vitest";
import { FEATURE_HINTS, HINT_KEYS } from "./help-content";
import type { CoachMark, FeatureHint, HelpArticle } from "./help-content";
import { loadHelpArticles } from "#lib/content/loader.js";
import { loadLocalBlogArticles } from "#lib/content/blog-content.js";

it("keeps the public help content types available", () => {
  const publicTypes: [HelpArticle, CoachMark, FeatureHint] = [
    { id: "article", title: "Article", labels: [], content: "Content" },
    {
      id: "coach-mark",
      icon: "help",
      title: "Coach mark",
      body: "Content",
      targetSelector: "body",
    },
    { id: "hint", title: "Hint", content: "Content" },
  ];

  expect(publicTypes).toHaveLength(3);
});

// T061: in-app generators feature hint is registered (US5)
describe("help-content feature hints", () => {
  it("includes the Lineage controls hint", () => {
    expect(FEATURE_HINTS["lineage-controls"]).toMatchObject({
      id: "lineage-controls",
      title: expect.any(String),
      content: expect.stringContaining("Drag to pan"),
    });
  });

  it("FEATURE_HINTS includes in-app-generators entry", () => {
    expect(FEATURE_HINTS["in-app-generators"]).toBeDefined();
    expect(FEATURE_HINTS["in-app-generators"].id).toBe("in-app-generators");
    expect(FEATURE_HINTS["in-app-generators"].title).toBeTruthy();
    expect(FEATURE_HINTS["in-app-generators"].content).toBeTruthy();
  });

  it("HINT_KEYS includes IN_APP_GENERATORS key", () => {
    expect(HINT_KEYS.IN_APP_GENERATORS).toBe("in-app-generators-hint-seen");
  });

  // T023 (143-cif-importer): CIF import help entry
  it("documents the Holiday & Festival generator modes and context", () => {
    expect(FEATURE_HINTS["holiday-generator"]).toMatchObject({
      id: "holiday-generator",
      title: "Holidays & Festivals",
      content: expect.stringContaining(
        "connected calendar of 6, 10, or 14 days",
      ),
    });
  });

  it("FEATURE_HINTS includes a cif-importer entry mentioning offline import and family links", () => {
    expect(FEATURE_HINTS["cif-importer"]).toBeDefined();
    expect(FEATURE_HINTS["cif-importer"].id).toBe("cif-importer");
    expect(FEATURE_HINTS["cif-importer"].title).toBeTruthy();
    expect(FEATURE_HINTS["cif-importer"].content).toContain("offline");
    expect(FEATURE_HINTS["cif-importer"].content).toContain("family");
  });

  it("FEATURE_HINTS includes a delve-structural-builder entry", () => {
    expect(FEATURE_HINTS["delve-structural-builder"]).toBeDefined();
    expect(FEATURE_HINTS["delve-structural-builder"].id).toBe(
      "delve-structural-builder",
    );
    expect(FEATURE_HINTS["delve-structural-builder"].title).toBeTruthy();
    expect(FEATURE_HINTS["delve-structural-builder"].content).toContain(
      "spatial canvas",
    );
  });

  // Constitution VII: the feature hint alone left /help silent on tables and
  // decks, and the nav entry now sits behind the menu on a phone — so the
  // article is the discovery path, not a nicety.
  it("documents roll tables and card decks as a full help article", () => {
    const article = loadHelpArticles().find(
      (a) => a.id === "random-tables-decks",
    );

    expect(article).toBeDefined();
    expect(article!.title).toBeTruthy();
    // The parts a hint has no room for.
    expect(article!.content).toContain("{creature}");
    expect(article!.content).toContain("/table");
    expect(article!.content).toContain("/deck");
    expect(article!.content).toMatch(/discard pile/i);
  });

  it("explains fixed truth, clue routes and player/GM content separation", () => {
    const article = loadHelpArticles().find(
      (a) => a.id === "mystery-investigation-generator",
    );

    expect(article).toBeDefined();
    expect(article!.content).toContain("Fixed Truth");
    expect(article!.content).toContain("two evidence routes");
    expect(article!.content).toContain(
      "player-facing case material in **Content**",
    );
    expect(article!.content).toContain("keep Lore in your GM notes");
    expect(article!.content).toContain("Copy Player Handout");
    expect(article!.content).toContain("Copy GM Case File");
  });

  it("documents magic-system-generator soft-magic optionality and GM secrecy", () => {
    const article = loadHelpArticles().find(
      (a) => a.id === "magic-system-generator",
    );

    expect(article).toBeDefined();
    expect(article!.content).toContain("System Design");
    expect(article!.content).toContain("AI Disabled");
    expect(article!.content).toContain("GM Reference");
  });

  it("clarifies that a personal API key does not keep Oracle prompts on-device", () => {
    const article = loadHelpArticles().find((a) => a.id === "gemini-api-key");

    expect(article).toBeDefined();
    expect(article!.content).toContain(
      "your prompts and the notes sent as context still leave your browser",
    );
    expect(article!.content).not.toContain("fully on your device");
  });

  it("lists the deterministic roll commands alongside the AI ones", () => {
    const commands = loadHelpArticles().find((a) => a.id === "chat-commands");

    expect(commands!.content).toContain("`/table [name]`");
    expect(commands!.content).toContain("`/deck [name] [count]`");
  });

  it("all blog links in help articles correspond to valid blog post slugs", () => {
    const blogArticles = loadLocalBlogArticles();
    const validSlugs = new Set(blogArticles.map((b) => b.slug));
    const helpArticles = loadHelpArticles();

    const blogLinkRegex = /\/blog\/([a-z0-9-]+)/g;

    for (const article of helpArticles) {
      const matches = [...article.content.matchAll(blogLinkRegex)];
      for (const match of matches) {
        const slug = match[1];
        expect(
          validSlugs.has(slug),
          `Help article '${article.id}' contains broken blog link '/blog/${slug}'`,
        ).toBe(true);
      }
    }
  });
});
