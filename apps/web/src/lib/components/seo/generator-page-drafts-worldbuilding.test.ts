// @vitest-environment node
import { describe, expect, it } from "vitest";
import { worldbuildingDrafts } from "./generator-page-drafts-worldbuilding";
import { expectDraftCatalogue } from "./test-fixtures/generator-draft-assertions";

describe("language and magic-system drafts", () => {
  it("retains the structured profiles alongside their authored text", () => {
    expectDraftCatalogue(worldbuildingDrafts, [
      "language-generator",
      "magic-system",
    ]);
    const language = worldbuildingDrafts["language-generator"];
    expect(language.kind).toBe("language");
    expect(language.languageProfileVersion).toBe(1);
    expect(language.languageProfile.phonology.consonants).toContain("sh");
    expect(worldbuildingDrafts["magic-system"].magicSystem).toBeDefined();
    expect(worldbuildingDrafts["magic-system"].status).toBe("draft");
  });

  it("keeps the magic system's hidden loopholes in GM notes", () => {
    const draft = worldbuildingDrafts["magic-system"];
    expect(draft.content).toContain("## Limits, Costs & Hard Prohibitions");
    expect(draft.content).not.toContain(
      "### Hidden Truths, Loopholes & Escalation",
    );
    expect(draft.lore).toContain("### Hidden Truths, Loopholes & Escalation");
  });
});
