import { describe, expect, it } from "vitest";
import { findGeneratorLayoutRule } from "./generator-document-layout-rules";

describe("generator reading layout rules", () => {
  it("uses catalogue order for overlapping ordinary labels", () => {
    expect(findGeneratorLayoutRule(["rpg-location", "rpg-ship"])?.label).toBe(
      "rpg-ship",
    );
    expect(
      findGeneratorLayoutRule(["npc-generator", "table-card"])?.label,
    ).toBe("table-card");
  });

  it("gives nation then magic-system privacy precedence", () => {
    expect(
      findGeneratorLayoutRule([
        "table-card",
        "magic-system",
        "nation-generator",
      ])?.label,
    ).toBe("nation-generator");
    expect(
      findGeneratorLayoutRule(["npc-generator", "magic-system"])
        ?.unrecognizedLoreToRail,
    ).toBe(true);
    expect(findGeneratorLayoutRule(["table-card", "magic-system"])?.label).toBe(
      "magic-system",
    );
  });

  it("leaves unknown and missing labels without a routing rule", () => {
    expect(findGeneratorLayoutRule([])).toBeUndefined();
    expect(findGeneratorLayoutRule(["invented-generator"])).toBeUndefined();
  });

  it("retains puzzle's explicit narrative allowlist and private solution", () => {
    const rule = findGeneratorLayoutRule(["puzzle-generator"]);
    expect(rule?.documentSections?.has("Clues")).toBe(true);
    expect(rule?.documentSections?.has("GM-Only Solution")).toBe(false);
    expect(rule?.railSections.has("GM-Only Solution")).toBe(true);
  });
});
