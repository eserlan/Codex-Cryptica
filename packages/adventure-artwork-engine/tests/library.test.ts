import { test, expect } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import { selectIllustration } from "../src/library";
const tavern = { type: "location", title: "River Tavern" };
test("stable compatible results and no speculative cross-category matches", () => {
  const pick = selectIllustration(seedArtwork, tavern, "fantasy");
  expect(pick?.primaryCues).toContain("tavern");
  // The neutral workspace ranks genre-neutral art first, then borrows fantasy.
  expect(
    selectIllustration(seedArtwork, tavern, "workspace")?.genres,
  ).toContain("neutral");
  expect(selectIllustration(seedArtwork, tavern, "default")).toEqual(
    selectIllustration(seedArtwork, tavern, "workspace"),
  );
  expect(selectIllustration(seedArtwork, tavern, "Classic Fantasy")).toEqual(
    pick,
  );
  expect(
    selectIllustration(
      seedArtwork,
      { type: "npc", title: "Town Guard" },
      "fantasy",
    )?.type,
  ).toBe("npc");
  for (const type of ["creature", "item", "note"])
    expect(
      selectIllustration(seedArtwork, { ...tavern, type }, "fantasy"),
    ).toBeNull();
  expect(selectIllustration(seedArtwork, tavern, "western")).toBeNull();
  expect(
    selectIllustration(
      seedArtwork,
      { type: "location", title: "Mystery" },
      "fantasy",
    ),
  ).toBeNull();
});
