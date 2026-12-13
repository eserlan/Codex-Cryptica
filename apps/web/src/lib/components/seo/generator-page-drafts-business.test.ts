// @vitest-environment node
import { describe, expect, it } from "vitest";
import { businessToOutput } from "generator-engine/business-state";
import { businessDrafts } from "./generator-page-drafts-business";
import { expectDraftCatalogue } from "./test-fixtures/generator-draft-assertions";

describe("business draft", () => {
  it("uses the existing business renderer and retains the editable document", () => {
    expectDraftCatalogue(businessDrafts, ["business"]);
    expect(businessDrafts.business.title).toBe("The Crooked Compass");
    expect(businessDrafts.business).toEqual(
      businessToOutput(businessDrafts.business.business!),
    );
    expect(businessDrafts.business.content).toContain(
      "## Suppliers and Dependencies",
    );
  });

  it("does not mark the example business as player owned", () => {
    expect(businessDrafts.business.business?.options.playersOwn).toBe(false);
    expect(businessDrafts.business.lore).toBe("");
  });
});
