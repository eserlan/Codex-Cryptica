import { expect, it } from "vitest";
import { resolveLibraryArt } from "./library-artwork";
const subject = { type: "location", title: "Tavern" };
it("respects manual choices, off, missing matches and order", async () => {
  const art = await resolveLibraryArt(
    subject,
    "fantasy",
    "illustrations-first",
  );
  expect(art.asset?.type).toBe("location");
  expect(
    (await resolveLibraryArt(subject, "fantasy", "off")).glyph,
  ).toBeUndefined();
  expect(
    (await resolveLibraryArt(subject, "fantasy", "silhouettes-only")).glyph,
  ).toBeTruthy();
  expect(
    (
      await resolveLibraryArt(
        { ...subject, silhouette: "generic-humanoid-unknown" },
        "fantasy",
        "off",
      )
    ).glyph?.id,
  ).toBe("generic-humanoid-unknown");
  expect(
    (
      await resolveLibraryArt(
        { illustrationId: art.asset!.id },
        "western",
        "off",
      )
    ).asset,
  ).toBe(art.asset);
  expect(
    await resolveLibraryArt(
      { illustrationId: "https://example.org/bad" },
      "fantasy",
      "off",
    ),
  ).toEqual({});
  expect(
    await resolveLibraryArt({ type: "item" }, "fantasy", "illustrations-only"),
  ).toEqual({});
  expect(
    await resolveLibraryArt(
      { ...subject, image: "local" },
      "fantasy",
      "illustrations-first",
    ),
  ).toEqual({});
});

it("prefers a relevant silhouette over stock, then tries an illustration for a generic glyph", async () => {
  const hit = await resolveLibraryArt(
    { type: "character", title: "Vampire", labels: ["vampire"] },
    "fantasy",
    "silhouettes-first",
  );
  expect(hit.glyph?.tags).toContain("vampire");
  expect(hit.asset).toBeUndefined();
  const fallback = await resolveLibraryArt(
    { type: "tavern", title: "Green Lion" },
    "fantasy",
    "silhouettes-first",
  );
  expect(fallback.asset?.type).toBe("location");
});

it("shows a silhouette, not a human portrait, for an ancestry without art", async () => {
  // The catalogue has an untagged (human) noble and a tiefling warlock, but no tiefling noble.
  const tiefling = await resolveLibraryArt(
    { type: "dnd-npc", title: "Kava", labels: ["tiefling", "noble"] },
    "fantasy",
    "illustrations-first",
  );
  expect(tiefling.asset).toBeUndefined();
  expect(tiefling.glyph?.tags).toContain("noble");
  const human = await resolveLibraryArt(
    { type: "dnd-npc", title: "Kava", labels: ["human", "noble"] },
    "fantasy",
    "illustrations-first",
  );
  expect(human.asset?.primaryCues).toContain("noble");
});
