import { it, expect } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import {
  readyArtworkCatalogue,
  effectiveQuality,
} from "../src/demand-telemetry";
import { generatorDemand } from "../src/generator-demand";
import { replayArtworkDemand } from "../src/demand-replay";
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

it("resolves theme ids including workspace and preserves moodCues/timeCues through replay", async () => {
  const tavern = seedArtwork.find((a) => a.id === "loc-fantasy-tavern-01")!;
  const monster: ArtworkAsset = {
    id: "mon-fantasy-wolf-01",
    version: 1,
    type: "monster",
    genres: ["fantasy"],
    primaryCues: ["wolf"],
    settingCues: ["forest"],
    moodCues: [],
    timeCues: [],
    demographicCues: [],
    excludes: [],
    file: "mon-fantasy-wolf-01.webp",
    review: { status: "approved" },
  };
  const ready = await readyArtworkCatalogue([tavern, monster]);

  // Workspace theme id resolves to neutral (not dropped as unmapped).
  const [neutralRow] = generatorDemand(ready, "workspace", [
    { type: "location", fields: ["tavern"] },
  ]);
  expect(neutralRow).toMatchObject({
    genre: "neutral",
    requestedGenre: "neutral",
  });

  // Location mood/time cues stay in knownCues so replay reproduces "partial", not "exact".
  const [locRow] = generatorDemand(ready, "fantasy", [
    { type: "location", fields: ["tavern", "ominous", "night"] },
  ]);
  expect(locRow.outcome).toBe("partial");
  expect(locRow.knownCues).toEqual(
    expect.arrayContaining(["tavern", "ominous", "night"]),
  );
  const locReplay = replayArtworkDemand(
    [{ ...locRow, signature: "a".repeat(64), observationCount: 1 }],
    [tavern],
    ready,
  );
  expect(locReplay.rejected).toBe(0);
  expect(locReplay.rows[0]?.current.candidateQuality).toBe("partial");

  // NPC mood/time cues stay in knownCues so replay reproduces "partial", not "exact".
  const npcAsset: ArtworkAsset = {
    ...portrait,
    genres: ["fantasy"],
    primaryCues: ["innkeeper"],
    demographicCues: [],
    excludes: [],
  };
  const readyWithNpc = await readyArtworkCatalogue([tavern, monster, npcAsset]);
  const [npcRow] = generatorDemand(readyWithNpc, "fantasy", [
    { type: "npc", fields: ["bartender", "ominous", "night"] },
  ]);
  expect(npcRow.outcome).toBe("partial");
  expect(npcRow.knownCues).toEqual(
    expect.arrayContaining(["innkeeper", "ominous", "night"]),
  );
  const npcReplay = replayArtworkDemand(
    [{ ...npcRow, signature: "c".repeat(64), observationCount: 1 }],
    [npcAsset],
    readyWithNpc,
  );
  expect(npcReplay.rejected).toBe(0);
  expect(npcReplay.rows[0]?.current.candidateQuality).toBe("partial");

  // Monster clears mood/time cues during live projection so live matches replay.
  const [monRow] = generatorDemand(ready, "fantasy", [
    { type: "monster", fields: ["wolf", "forest", "ominous", "night"] },
  ]);
  expect(monRow.outcome).toBe("exact");
  expect(monRow.knownCues).toEqual(["forest", "wolf"]);
  const monReplay = replayArtworkDemand(
    [{ ...monRow, signature: "b".repeat(64), observationCount: 1 }],
    [monster],
    ready,
  );
  expect(monReplay.rejected).toBe(0);
  expect(monReplay.rows[0]?.current.candidateQuality).toBe("exact");
});

it("preserves npcIdentity on npc subjects, strips it from location/monster, and distinguishes distinct identities", async () => {
  const ready = await readyArtworkCatalogue([]);
  const idA = {
    version: 1 as const,
    nationality: { status: "explicit" as const, values: ["filipino"] },
    culturalHeritage: { status: "unspecified" as const, values: [] },
    complexion: { status: "unspecified" as const, value: null },
    hairColour: { status: "unspecified" as const, values: [] },
    hairTexture: { status: "unspecified" as const, value: null },
  };
  const idB = {
    ...idA,
    nationality: { status: "explicit" as const, values: ["korean"] },
  };
  const rows = generatorDemand(ready, "Fantasy", [
    { type: "npc", fields: ["guard"], npcIdentity: idA },
    { type: "npc", fields: ["guard"], npcIdentity: idB },
    { type: "location", fields: ["tavern"], npcIdentity: idA },
    { type: "monster", fields: ["wolf"], npcIdentity: idA },
  ]);
  expect(rows).toHaveLength(3);
  expect(rows.find((r) => r.type === "npc")?.npcIdentity).toEqual(idA);
  expect(rows.find((r) => r.type === "location")?.npcIdentity).toBeUndefined();
  expect(rows.find((r) => r.type === "monster")?.npcIdentity).toBeUndefined();
});
