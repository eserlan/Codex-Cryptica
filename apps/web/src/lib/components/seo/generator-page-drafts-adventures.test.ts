// @vitest-environment node
import { describe, expect, it } from "vitest";
import { adventureDrafts } from "./generator-page-drafts-adventures";
import { expectDraftCatalogue } from "./test-fixtures/generator-draft-assertions";

describe("adventure hooks and challenges", () => {
  it("owns the standalone events, hooks and investigation examples", () => {
    expectDraftCatalogue(adventureDrafts, [
      "quest",
      "rumour",
      "puzzle",
      "plot-twist-generator",
      "comic-book-event-generator",
      "villain-scheme-generator",
      "encounter",
      "heist",
      "mystery-investigation",
    ]);
    expect(adventureDrafts.quest.type).toBe("event");
    expect(adventureDrafts.rumour.kind).toBe("rumour");
    expect(adventureDrafts.heist.status).toBe("draft");
  });

  it.each([
    ["puzzle", "### GM-Only Solution"],
    ["mystery-investigation", "## GM-Only Fixed Truth"],
    ["heist", "### The Hidden Factor"],
  ] as const)("keeps %s answers out of its player setup", (slug, heading) => {
    expect(adventureDrafts[slug].content).not.toContain(heading);
    expect(adventureDrafts[slug].lore).toContain(heading);
  });
});
