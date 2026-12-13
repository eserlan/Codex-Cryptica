// @vitest-environment node
import { describe, expect, it } from "vitest";
import { itemDrafts } from "./generator-page-drafts-items";
import { expectDraftCatalogue } from "./test-fixtures/generator-draft-assertions";

describe("item drafts", () => {
  it("owns ordinary, minor magical and artifact examples", () => {
    expectDraftCatalogue(itemDrafts, [
      "item",
      "minor-magic-item",
      "artifact-generator",
    ]);
  });

  it.each(["item", "minor-magic-item", "artifact-generator"] as const)(
    "keeps %s mechanics out of its visible description",
    (slug) => {
      const draft = itemDrafts[slug];
      expect(draft.type).toBe("item");
      expect(draft.summary).toBe("");
      expect(draft.content).toContain("### Description");
      expect(draft.content).not.toContain("### Magical");
      expect(draft.content).not.toContain("### Artifact Powers");
      expect(draft.lore).toBeTruthy();
    },
  );
});
