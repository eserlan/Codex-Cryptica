import { describe, expect, it } from "vitest";
import {
  decodeEntityLinkId,
  getExcerpt,
  parseWikilinkParts,
  stripExcerptSyntax,
  stripWikilinks,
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

  describe("parseWikilinkParts & decodeEntityLinkId", () => {
    it("parses target and alias parts", () => {
      expect(parseWikilinkParts("The Salt Road")).toEqual({
        target: "The Salt Road",
        display: "The Salt Road",
      });
      expect(parseWikilinkParts("Captain Thorne|Thorne")).toEqual({
        target: "Captain Thorne",
        display: "Thorne",
      });
    });

    it("decodes valid entity link fragments and rejects malformed ones", () => {
      expect(decodeEntityLinkId("#codex-entity-thorne-1")).toBe("thorne-1");
      expect(decodeEntityLinkId("#codex-entity-%E0%A4%A")).toBeUndefined();
      expect(decodeEntityLinkId("https://example.com")).toBeUndefined();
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

    it("preserves wikilinks and heading markers inside inline code, fenced blocks, quoted fences, and indented code", () => {
      const input = [
        "Prose [[The Salt Road]] and `[[InlineCode]]`.",
        "",
        "```md",
        "## HeadingInFence",
        "[[FencedCode]]",
        "```",
        "",
        "> ~~~",
        "> [[QuotedFence]]",
        "> ~~~",
        "",
        "    ## HeadingInIndent",
        "    [[IndentedCode]]",
      ].join("\n");
      const cleaned = stripExcerptSyntax(input);
      expect(cleaned).toBe(
        "Prose The Salt Road and `[[InlineCode]]`. `## HeadingInFence [[FencedCode]]` `[[QuotedFence]]` `## HeadingInIndent [[IndentedCode]]`",
      );
      expect(stripExcerptSyntax(cleaned)).toBe(cleaned);
    });

    it("preserves inline markdown emphasis while stripping wikilinks inside it", () => {
      expect(
        stripExcerptSyntax(
          "The **moon** breaks over [[The Salt Road|the city]].",
        ),
      ).toBe("The **moon** breaks over the city.");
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
