import { it, expect } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import {
  attributeDemand,
  effectiveQuality,
  type ClassifiedArtworkDemand,
  validClassifiedDemand,
} from "../src/demand-telemetry";
import type { ArtworkAsset } from "../src/catalogue";
const portrait: ArtworkAsset = {
  ...seedArtwork.find((a) => a.type === "npc")!,
  id: "test-innkeeper",
  genres: ["science-fiction"],
  primaryCues: ["innkeeper"],
  demographicCues: [],
  excludes: [],
};
const sample: ClassifiedArtworkDemand = {
  type: "npc",
  genre: "science-fiction",
  knownCues: ["innkeeper"],
  demographicCues: [],
  unmappedCues: [],
  resolutionStatus: "catalogue-match",
  catalogueVersion: "a".repeat(64),
  matcherVersion: 8,
  matchedAssetId: portrait.id,
  outcome: "exact",
  gap: "none",
  candidateQuality: "exact",
  selectionSource: "catalogue",
  selectedAssetType: "npc",
  displayStatus: "not-observed",
};
const generated = {
  origin: "public-generator",
  signalKind: "generated",
} as const;
it("preserves the assessment and discounts a reviewed genre substitution", () => {
  const cyberpunk = {
    ...sample,
    genre: "cyberpunk" as const,
    outcome: "partial" as const,
    candidateQuality: "partial" as const,
  };
  expect(validClassifiedDemand(sample, portrait)).toBe(true);
  expect(validClassifiedDemand(cyberpunk, portrait)).toBe(true);
  const broader = attributeDemand(cyberpunk, portrait, {
    ...generated,
    requestedGenre: "cyberpunk",
  });
  expect(broader).toMatchObject({
    outcome: "partial",
    genre: "cyberpunk",
    requestedGenre: "cyberpunk",
    matchedGenre: "science-fiction",
  });
  expect(effectiveQuality(broader!)).toBe("partial");
  expect(
    effectiveQuality(
      attributeDemand(sample, portrait, {
        ...generated,
        requestedGenre: "science-fiction",
      })!,
    ),
  ).toBe("exact");
  // A reviewed cyberpunk substitution is valid for NPC artwork.
  expect(
    attributeDemand(sample, portrait, {
      ...generated,
      requestedGenre: "cyberpunk",
    }),
  ).toMatchObject({ matchedGenre: "science-fiction" });
  expect(
    attributeDemand(sample, portrait, {
      ...generated,
      requestedGenre: "western",
    }),
  ).toBeNull();
  expect(
    attributeDemand(sample, portrait, { ...generated, requestedGenre: null }),
  ).toBeNull();
  expect(
    attributeDemand(sample, portrait, {
      ...generated,
      signalKind: "encountered",
      requestedGenre: "science-fiction",
    }),
  ).toBeNull();
});
it("rejects a fallback asset that is not reviewed for the subject type", () => {
  const scene = {
    ...sample,
    type: "scene" as const,
    genre: "cyberpunk" as const,
  };
  expect(
    validClassifiedDemand(
      { ...scene, selectedAssetType: "location" },
      { ...portrait, type: "location" },
    ),
  ).toBe(false);
});
it("never guesses a genre from the order of tags or ranks private and delivery signals", () => {
  const adventure = {
    origin: "adventure",
    signalKind: "encountered",
    requestedGenre: null,
  } as const;
  const hit = attributeDemand(
    sample,
    { ...portrait, genres: ["fantasy", "science-fiction"] },
    adventure,
  )!;
  expect(hit.matchedGenre).toBe("science-fiction");
  expect(effectiveQuality({ ...hit, displayStatus: "loaded" })).toBe(
    "excluded",
  );
  expect(
    effectiveQuality({ ...hit, outcome: "fallback", gap: "catalogue-gap" }),
  ).toBe("fallback");
  expect(
    effectiveQuality({ ...hit, outcome: "fallback", gap: "vocabulary-gap" }),
  ).toBe("excluded");
  expect(effectiveQuality({ ...hit, selectionSource: "private" })).toBe(
    "excluded",
  );
  expect(
    attributeDemand({ ...sample, displayStatus: "failed" }, portrait, {
      ...generated,
      requestedGenre: "science-fiction",
    }),
  ).toBeNull();
});

it("preserves npcIdentity only for eligible public-generator NPC observations and strips it from adventure", () => {
  const npcIdentity = {
    version: 1 as const,
    nationality: { status: "explicit" as const, values: ["filipino"] },
    culturalHeritage: { status: "unspecified" as const, values: [] },
    complexion: { status: "unspecified" as const, value: null },
    hairColour: { status: "unspecified" as const, values: [] },
    hairTexture: { status: "unspecified" as const, value: null },
  };
  const withIdentity = { ...sample, npcIdentity };
  expect(
    attributeDemand(withIdentity, portrait, {
      origin: "public-generator",
      signalKind: "generated",
      requestedGenre: "science-fiction",
    })?.npcIdentity,
  ).toEqual(npcIdentity);

  const adventureRow = attributeDemand(withIdentity, portrait, {
    origin: "adventure",
    signalKind: "encountered",
    requestedGenre: null,
  });
  expect(adventureRow).not.toBeNull();
  expect(adventureRow?.npcIdentity).toBeUndefined();
});
