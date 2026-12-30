import { describe, it, expect } from "vitest";
import { load, entries } from "./+page.server";

describe("Generators SvelteKit Route", () => {
  describe("load", () => {
    it("should successfully load valid generator pages with server-loaded data", () => {
      const res = load({ params: { slug: "npc" } } as any) as any;
      expect(res).toBeDefined();
      expect(res.slug).toBe("npc");
      expect(res.meta?.canonicalPath).toBe("/generators/npc");
      expect(res.guide?.summary).toBeTruthy();
      expect(res.initialDraft?.title).toBe("Mara Reed");
      expect(res.themeBootstrapConfig).toEqual({
        mode: "fallback",
        themeId: "fantasy",
        allowStored: true,
      });
      expect(res.initialFormDefaults?.npc?.theme).toBe("Classic Fantasy");
    });

    it("should throw error for invalid generator slugs", () => {
      expect(() =>
        load({ params: { slug: "invalid-generator" } } as any),
      ).toThrow();
    });
  });

  describe("entries", () => {
    it("should return the list of valid generator slugs", () => {
      const res = (entries as any)();
      expect(res).toBeDefined();
      expect(res).toEqual([
        { slug: "npc" },
        { slug: "settlement" },
        { slug: "magic-item" },
        { slug: "minor-magic-item" },
        { slug: "artifact-generator" },
        { slug: "faction" },
        { slug: "faction-roster" },
        { slug: "quest" },
        { slug: "rumour" },
        { slug: "puzzle" },
        { slug: "item" },
        { slug: "tavern" },
        { slug: "social-hub" },
        { slug: "kingdom" },
        { slug: "nation" },
        { slug: "vampire-clan" },
        { slug: "nomad-clan" },
        { slug: "dark-fantasy-faction" },
        { slug: "urban-fantasy-faction" },
        { slug: "names" },
        { slug: "fantasy-names" },
        { slug: "dnd-npc" },
        { slug: "pantheon-generator" },
        { slug: "god-generator" },
        { slug: "ship-generator" },
        { slug: "language-generator" },
        { slug: "news-sheet-generator" },
        { slug: "dungeon-generator" },
        { slug: "adventure-generator" },
        { slug: "adventure-idea-generator" },
        { slug: "one-shot-adventure-generator" },
        { slug: "plot-twist-generator" },
        { slug: "bbeg-generator" },
        { slug: "comic-book-event-generator" },
        { slug: "origin-generator" },
        { slug: "villain-scheme-generator" },
        { slug: "world" },
        { slug: "council-vote" },
        { slug: "secret-society" },
        { slug: "star-system" },
        { slug: "constellation" },
        { slug: "alien-race" },
        { slug: "creature" },
        { slug: "encounter" },
        { slug: "heist" },
        { slug: "holiday" },
        { slug: "personality" },
        { slug: "tome" },
        { slug: "point-crawl" },
        { slug: "business" },
        { slug: "mystery-investigation" },
        { slug: "magic-system" },
      ]);
    });
  });
});
