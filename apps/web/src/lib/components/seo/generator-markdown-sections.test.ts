import { describe, expect, it } from "vitest";
import {
  deduplicateMarkdownSections,
  keepFirstOccurrence,
  splitMarkdownSections,
  updateMarkdownFence,
} from "./generator-markdown-sections";

describe("generator Markdown sections", () => {
  it("preserves preambles and heading levels with their section bodies", () => {
    expect(
      splitMarkdownSections(" Intro \n\n## One\nBody\n\n### Two\nMore "),
    ).toEqual([
      { heading: "", body: "Intro" },
      { heading: "One", body: "## One\nBody" },
      { heading: "Two", body: "### Two\nMore" },
    ]);
    expect(splitMarkdownSections("plain text")).toEqual([]);
    expect(splitMarkdownSections("  ")).toEqual([]);
  });

  it("ignores fenced headings only when requested", () => {
    const markdown = "## One\nBody\n```md\n### Literal\n```\n### Two\nMore";
    expect(splitMarkdownSections(markdown, true).map((s) => s.heading)).toEqual(
      ["One", "Two"],
    );
    expect(splitMarkdownSections(markdown).map((s) => s.heading)).toEqual([
      "One",
      "Literal",
      "Two",
    ]);
  });

  it("requires matching fences and rejects invalid backtick info strings", () => {
    expect(updateMarkdownFence("  ````md", null)).toBe("````");
    expect(updateMarkdownFence("```", "````")).toBe("````");
    expect(updateMarkdownFence("~~~~", "````")).toBe("````");
    expect(updateMarkdownFence("```` trailing", "````")).toBe("````");
    expect(updateMarkdownFence("`````", "````")).toBeNull();
    expect(updateMarkdownFence("```bad`info", null)).toBeNull();
    expect(updateMarkdownFence("text", "~~~")).toBe("~~~");
  });

  it("keeps the first nonempty heading across content and lore", () => {
    const seen = new Set<string>();
    expect(
      deduplicateMarkdownSections(
        "## Empty\n\n## Name\nFirst\n\n### NAME\nRepeat",
        seen,
      ),
    ).toBe("## Name\nFirst");
    expect(
      deduplicateMarkdownSections(
        "## Name\nDuplicate\n\n## Empty\nNow filled",
        seen,
      ),
    ).toBe("## Empty\nNow filled");
    expect(deduplicateMarkdownSections("  plain text  ", seen)).toBe(
      "  plain text  ",
    );
    expect(keepFirstOccurrence([{ heading: "", body: " " }], seen)).toEqual([]);
  });
});
