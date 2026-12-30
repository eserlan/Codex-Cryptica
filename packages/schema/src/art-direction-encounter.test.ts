import { describe, expect, it } from "vitest";
import { resolveArtDirectionBrief } from "./art-direction-brief";
import {
  isEditorialSentence,
  resolveEntityArtCategory,
} from "./art-direction-encounter";

describe("resolveEntityArtCategory", () => {
  it.each([
    [{ type: "note", labels: ["Encounter"] }],
    [{ type: "event", kind: "encounter" }],
    [{ type: "note", text: "An optional, system-neutral social encounter." }],
    [{ type: "note", text: "- **Encounter Type**: Mixed" }],
  ])("recognises an encounter: %o", (source) => {
    expect(resolveEntityArtCategory(source)).toBe("encounter");
  });

  it("leaves other entries alone", () => {
    expect(
      resolveEntityArtCategory({
        type: "note",
        text: "Travellers encounter storms here.",
      }),
    ).toBe("note");
    expect(
      resolveEntityArtCategory({ type: "npc", labels: ["encounter"] }),
    ).toBe("character");
    expect(resolveEntityArtCategory({ type: "homebrew" })).toBeUndefined();
  });

  it("frames an encounter as a landscape scene with figures", () => {
    const brief = resolveArtDirectionBrief({
      category: "encounter",
      theme: "fantasy",
    });
    expect(brief.camera?.aspectRatio).toBe("3:2");
    expect(brief.camera?.angle).toBe("eye-level");
    expect(brief.figureInFrame).toBe(true);
    expect(brief.themeLayer).not.toContain("ruins");
  });
});

describe("isEditorialSentence", () => {
  it("separates notes about play from the scene", () => {
    expect(isEditorialSentence("No outcome is predetermined.")).toBe(true);
    expect(isEditorialSentence("Two buyers want the same oats.")).toBe(false);
  });
});
