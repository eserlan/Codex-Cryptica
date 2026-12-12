import { it, expect } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import {
  readyArtworkCatalogue,
  effectiveQuality,
} from "../src/demand-telemetry";
import { generatorDemand } from "../src/generator-demand";
import type { ArtworkAsset } from "../src/catalogue";
const portrait: ArtworkAsset = {
  ...seedArtwork.find((a) => a.type === "npc")!,
  genres: ["science-fiction"],
  primaryCues: ["innkeeper"],
  demographicCues: [],
  excludes: [],
};
const person = { type: "npc", fields: ["bartender"] } as const;
it("distinguishes requested genre while preserving the matched catalogue assessment", async () => {
  const ready = await readyArtworkCatalogue([portrait]);
  for (const [genre, quality] of [
    ["Cyberpunk", "partial"],
    ["Sci-Fi", "exact"],
  ]) {
    const [row] = generatorDemand(ready, genre, [person, person]);
    expect(row).toMatchObject({
      origin: "public-generator",
      signalKind: "generated",
      matchedGenre: "science-fiction",
      matchedAssetId: portrait.id,
      knownCues: ["innkeeper"],
    });
    expect(effectiveQuality(row)).toBe(quality);
  }
});
it("bounds distinct reviewed subjects and separates unavailable from evaluated misses", async () => {
  const ready = await readyArtworkCatalogue([]);
  const subjects = [
    person,
    person,
    { type: "location", fields: ["city"] },
    { type: "monster", fields: ["wolf"] },
    { type: "npc", fields: ["merchant"] },
  ] as const;
  const rows = generatorDemand(ready, "Classic Fantasy", subjects);
  expect(rows.map((x) => x.type)).toEqual(["npc", "location", "monster"]);
  expect(
    rows.every((x) => x.matchedGenre === null && x.outcome === "catalogue-gap"),
  ).toBe(true);
  expect(generatorDemand({ status: "failed" }, "Fantasy", subjects)).toEqual(
    [],
  );
  expect(generatorDemand(ready, "Unknown Fantasy", subjects)).toEqual([]);
  // Each themed genre records demand under its own name, never a neighbour's.
  for (const [label, genre] of [
    ["Western", "western"],
    ["Steampunk", "steampunk"],
    ["Post-Apocalyptic", "post-apocalyptic"],
    ["Pirate", "pirate"],
    ["Superhero / Comic Book", "superhero"],
    ["Lancer", "mecha"],
  ] as const)
    for (const row of generatorDemand(ready, label, subjects)) {
      expect(row).toMatchObject({
        genre,
        requestedGenre: genre,
        matchedGenre: null,
        outcome: "catalogue-gap",
      });
    }
  expect(
    generatorDemand(ready, "Fantasy", [
      { type: "npc", fields: ["Mira the merchant"] },
      { type: "monster", fields: ["large"] },
    ]),
  ).toEqual([]);
});
it("preserves a generic fallback and excludes private or conflicting display selections", async () => {
  const ready = await readyArtworkCatalogue([portrait]);
  const display = {
    theme: "Cyberpunk / Corporate",
    subject: { type: "npc", title: "Mira", labels: ["barkeep"] },
  };
  const [row] = generatorDemand(ready, display.theme, [
    { ...person, display, fields: ["bartender", "human"] },
  ]);
  expect(row).toMatchObject({
    outcome: "fallback",
    matchedGenre: "science-fiction",
    requestedGenre: "cyberpunk",
  });
  expect(effectiveQuality(row)).toBe("fallback");
  for (const change of [
    { image: "private.webp" },
    { illustrationId: "private" },
    { labels: [] },
  ])
    expect(
      generatorDemand(ready, display.theme, [
        {
          ...person,
          display: { ...display, subject: { ...display.subject, ...change } },
        },
      ]),
    ).toEqual([]);
  expect(
    generatorDemand(ready, "Fantasy", [
      { type: "npc", fields: ["unreviewed", "human"] },
    ]),
  ).toEqual([]);
});
