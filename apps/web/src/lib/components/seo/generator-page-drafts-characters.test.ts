// @vitest-environment node
import { describe, expect, it } from "vitest";
import { characterDrafts } from "./generator-page-drafts-characters";
import { expectDraftCatalogue } from "./test-fixtures/generator-draft-assertions";

describe("character and creature drafts", () => {
  it("owns the character and species examples used by the catalogue", () => {
    expectDraftCatalogue(characterDrafts, [
      "origin-generator",
      "personality",
      "bbeg-generator",
      "alien-race",
      "creature",
    ]);
    expect(characterDrafts.personality.kind).toBe("personality");
    expect(characterDrafts["alien-race"].type).toBe("creature");
    expect(characterDrafts.creature.status).toBe("draft");
  });

  it.each([
    ["origin-generator", "### The Full Truth"],
    ["bbeg-generator", "### Weakness / Vulnerability"],
    ["creature", "### Secret Weaknesses"],
  ] as const)("keeps %s hidden details in GM notes", (slug, heading) => {
    expect(characterDrafts[slug].content).not.toContain(heading);
    expect(characterDrafts[slug].lore).toContain(heading);
  });
});
