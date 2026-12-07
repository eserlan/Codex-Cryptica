import { describe, expect, it } from "vitest";
import {
  getExcerpt,
  stripExcerptSyntax,
  stripWikilinks,
  stripWikilinksOutsideCode,
} from "./wikilink";

describe("wikilink helpers", () => {
  describe("stripWikilinks", () => {
    it("replaces [[Target]] with Target and [[Target|Alias]] with Alias", () => {
      expect(stripWikilinks("Smuggles goods along [[The Salt Road]].")).toBe(
        "Smuggles goods along The Salt Road.",
      );
      expect(
        stripWikilinks("Meet [[Captain Thorne|Thorne]] at [[The Docks]]."),
      ).toBe("Meet Thorne at The Docks.");
    });

    it("falls back to Target when alias is empty and strips empty wikilinks", () => {
      expect(stripWikilinks("Visit [[The Salt Road|]].")).toBe(
        "Visit The Salt Road.",
      );
      expect(stripWikilinks("See [[|Only Alias]].")).toBe("See Only Alias.");
      expect(stripWikilinks("Empty [[]] link.")).toBe("Empty  link.");
    });

    it("leaves unclosed brackets untouched (negative)", () => {
      expect(stripWikilinks("Broken [[The Salt Road link")).toBe(
        "Broken [[The Salt Road link",
      );
      expect(stripWikilinks("")).toBe("");
    });

    it("handles triple-bracketed links without swallowing outer brackets", () => {
      expect(stripWikilinks("[[[The Salt Road]]]")).toBe("[The Salt Road]");
    });
  });

  describe("stripWikilinksOutsideCode", () => {
    it("strips prose wikilinks while preserving inline code and fenced code blocks", () => {
      const input =
        "Walk [[The Salt Road]] or use `[[LiteralCode]]`.\n\n```\n[[FencedCode]]\n```";
      expect(stripWikilinksOutsideCode(input)).toBe(
        "Walk The Salt Road or use `[[LiteralCode]]`.\n\n```\n[[FencedCode]]\n```",
      );
    });
  });

  describe("stripExcerptSyntax & getExcerpt", () => {
    it("strips leading markdown headings, embeds, and wikilinks", () => {
      const input =
        "## Overview\n\n![[banner.png]]\nSmuggles goods along [[The Salt Road|the old road]] to [[Oakhaven]].";
      expect(stripExcerptSyntax(input)).toBe(
        "Overview Smuggles goods along the old road to Oakhaven.",
      );
    });

    it("truncates long cleaned excerpts with an ellipsis", () => {
      const input = `## Title\n\n[[${"A".repeat(40)}]] ${"word ".repeat(30)}`;
      const excerpt = getExcerpt(input, 50);
      expect(excerpt.startsWith("Title ")).toBe(true);
      expect(excerpt.endsWith("…")).toBe(true);
      expect(excerpt.length).toBeLessThanOrEqual(51);
    });
  });
});
