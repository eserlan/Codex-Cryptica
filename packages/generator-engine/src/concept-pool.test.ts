import { describe, expect, it } from "vitest";
import { CONCEPT_DIMENSIONS } from "./concept-catalogue";
import { conceptPool, genreFamily } from "./concept-pool";

describe("concept eligibility", () => {
  it.each([
    ["Classic Fantasy", "pre-industrial", "river-mill"],
    ["Gothic Horror", "gothic", "night-bathhouse"],
    ["Vampire / Urban Noir", "gothic", "night-bathhouse"],
    ["Vampire / Gothic Noir", "gothic", "night-bathhouse"],
    ["Cyberpunk / Corporate", "modern", "machine-market"],
    ["Space Western", "space", "orbital-hatch"],
    ["Post-Apocalyptic", "post-apocalyptic", "scrap-shrine"],
  ])("includes only fitting entries for %s", (genre, family, id) => {
    expect(genreFamily(genre)).toBe(family);
    const pool = conceptPool("distinctiveElement", genre, "Grounded");
    expect(pool.map((item) => item.id)).toContain(id);
    expect(
      pool.every(
        (item) => !item.families || item.families.includes(genreFamily(genre)!),
      ),
    ).toBe(true);
  });

  it("excludes family-specific entries from unknown genres", () => {
    expect(genreFamily("Custom Genre")).toBeUndefined();
    const pool = conceptPool("stakeKind", "Custom Genre", "Grounded");
    expect(pool.length).toBeGreaterThan(0);
    expect(pool.every((item) => !item.families)).toBe(true);
    expect(pool.some((item) => item.id === "sealed-cargo")).toBe(false);
  });

  it.each([
    ["Classic Fantasy", "Hopeful"],
    ["Optimistic Exploration Sci-Fi", "Bleak"],
  ])("blocks dark entries for %s / %s", (genre, tone) => {
    expect(
      conceptPool("stakeKind", genre, tone).some((item) => item.dark),
    ).toBe(false);
  });

  it("keeps dark entries for other tones without changing the catalogue", () => {
    const pool = conceptPool("stakeKind", "Cosmic Horror", "Bleak");
    expect(pool.some((item) => item.dark)).toBe(true);
    pool.pop();
    expect(CONCEPT_DIMENSIONS.stakeKind).toHaveLength(12);
    expect(conceptPool("stakeKind", "Cosmic Horror", "Bleak")).toHaveLength(9);
  });
});
