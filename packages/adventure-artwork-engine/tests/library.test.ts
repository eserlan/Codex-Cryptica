import { test, expect } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import { selectIllustration } from "../src/library";
const tavern = { type: "location", title: "River Tavern" };
test("stable compatible results and no speculative cross-category matches", () => {
  const pick = selectIllustration(seedArtwork, tavern, "workspace");
  expect(pick?.primaryCues).toContain("tavern");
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
