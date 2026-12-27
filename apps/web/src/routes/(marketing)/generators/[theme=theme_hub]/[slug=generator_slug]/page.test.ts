import { describe, it, expect } from "vitest";
import { load, entries } from "./+page.server";
import { entries as generatorEntries } from "../../[slug=generator_slug]/+page.server";
import { VALID_HUB_THEMES } from "../../../../../params/theme_hub";

describe("Themed Generator Route", () => {
  describe("load", () => {
    it("loads a valid theme + slug combination with server-loaded data", () => {
      const res = load({
        params: { theme: "lancer", slug: "npc" },
      } as any) as any;
      expect(res.theme).toBe("lancer");
      expect(res.slug).toBe("npc");
      expect(res.meta?.canonicalPath).toBe("/generators/npc");
      expect(res.guide?.summary).toBeTruthy();
      expect(res.initialDraft?.title).toBe("Mara Reed");
      expect(res.themeBootstrapConfig).toEqual({
        mode: "force",
        themeId: "lancer",
      });
      expect(res.initialFormDefaults?.npc?.theme).toBe("Classic Fantasy");
    });

    it("loads the World Generator from a sci-fi hub", () => {
      const res = load({
        params: { theme: "sci-fi", slug: "world" },
      } as any) as any;

      expect(res).toMatchObject({
        theme: "sci-fi",
        slug: "world",
        meta: { canonicalPath: "/generators/world" },
        initialDraft: { title: "Khepri IV" },
        initialFormDefaults: { world: { genre: "Hard Sci-Fi" } },
      });
      expect(res.guide?.summary).toBeTruthy();
    });

    it("throws 404 for an unknown theme", () => {
      expect(() =>
        load({ params: { theme: "unknown-theme", slug: "npc" } } as any),
      ).toThrow();
    });

    it("throws 404 for an unknown slug", () => {
      expect(() =>
        load({
          params: { theme: "fantasy", slug: "unknown-generator" },
        } as any),
      ).toThrow();
    });
  });

  describe("entries", () => {
    it("returns a cross-product of all themes and slugs", () => {
      const res = (entries as any)();
      expect(res).toHaveLength(
        Array.from(VALID_HUB_THEMES).length *
          (generatorEntries as any)().length,
      );
    });

    it("includes lancer + npc", () => {
      const res = (entries as any)();
      expect(res).toContainEqual({ theme: "lancer", slug: "npc" });
    });

    it("includes space western + nation", () => {
      const res = (entries as any)();
      expect(res).toContainEqual({ theme: "space-western", slug: "nation" });
    });

    it("includes fantasy + settlement", () => {
      const res = (entries as any)();
      expect(res).toContainEqual({ theme: "fantasy", slug: "settlement" });
    });
  });
});
