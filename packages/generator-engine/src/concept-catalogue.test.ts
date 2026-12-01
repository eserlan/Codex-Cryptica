import { describe, expect, it } from "vitest";
import { CONCEPT_DIMENSIONS, type GenreFamily } from "./concept-catalogue";

describe("concept catalogue", () => {
  it("preserves dimension and entry order for random draws", () => {
    expect(Object.keys(CONCEPT_DIMENSIONS)).toEqual([
      "situation",
      "conflictSource",
      "distinctiveElement",
      "stakeKind",
    ]);
    expect(
      Object.values(CONCEPT_DIMENSIONS).map((entries) => [
        entries.length,
        entries[0].id,
        entries[entries.length - 1].id,
      ]),
    ).toEqual([
      [19, "someone-not-who-they-claim", "disputed-succession-tampering"],
      [16, "personal-rivalry", "curse-or-spirit"],
      [13, "unusual-trade", "buried-square"],
      [12, "a-life", "forgotten-massacre"],
    ]);
  });

  it("has complete entries without duplicate ids or unknown families", () => {
    const families: readonly GenreFamily[] = [
      "pre-industrial",
      "gothic",
      "modern",
      "space",
      "post-apocalyptic",
    ];
    const entries = Object.values(CONCEPT_DIMENSIONS).flat();
    expect(new Set(entries.map((item) => item.id)).size).toBe(entries.length);
    for (const item of entries) {
      expect(item.id.trim()).not.toBe("");
      expect(item.label.trim()).not.toBe("");
      expect(item.guidance.trim()).not.toBe("");
      for (const family of item.families ?? []) {
        expect(families).toContain(family);
      }
    }
  });

  it("retains shared-family and dark eligibility metadata", () => {
    expect(
      CONCEPT_DIMENSIONS.stakeKind.find((item) => item.id === "sealed-cargo"),
    ).toMatchObject({ families: ["pre-industrial", "space"] });
    expect(
      Object.values(CONCEPT_DIMENSIONS)
        .flat()
        .filter((item) => item.dark)
        .map((item) => item.id),
    ).toEqual(["buried-square", "forgotten-massacre"]);
  });
});
