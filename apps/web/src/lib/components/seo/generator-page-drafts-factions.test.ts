// @vitest-environment node
import { describe, expect, it } from "vitest";
import { factionDrafts } from "./generator-page-drafts-factions";
import { expectDraftCatalogue } from "./test-fixtures/generator-draft-assertions";

describe("faction and political drafts", () => {
  it("owns faction examples, their roster and the council vote", () => {
    expectDraftCatalogue(factionDrafts, [
      "faction-roster",
      "dark-fantasy-faction",
      "urban-fantasy-faction",
      "council-vote",
      "secret-society",
    ]);
    expect(factionDrafts["faction-roster"].type).toBe("note");
    expect(factionDrafts["council-vote"].type).toBe("event");
    expect(factionDrafts["secret-society"].type).toBe("faction");
  });

  it.each(["dark-fantasy-faction", "urban-fantasy-faction"] as const)(
    "retains %s internal conflicts in GM notes",
    (slug) => {
      expect(factionDrafts[slug].lore).toContain("### Internal Conflict");
      expect(factionDrafts[slug].content).not.toContain(
        "### Internal Conflict",
      );
    },
  );

  it("keeps the council's vote estimate off the public proposal", () => {
    expect(factionDrafts["council-vote"].content).toContain("### The Proposal");
    expect(factionDrafts["council-vote"].content).not.toContain(
      "### Current Vote Estimate",
    );
    expect(factionDrafts["council-vote"].lore).toContain(
      "### Current Vote Estimate",
    );
  });
});
