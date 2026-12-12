import { afterEach, describe, expect, it } from "bun:test";
import { seedArtwork } from "../src/catalogue/seed";
import type { ArtworkAsset } from "../src/catalogue";
import {
  ARTWORK_MATCHER_VERSION,
  readyArtworkCatalogue,
  validateDemandCatalogue,
} from "../src/demand-telemetry";
import { generatorDemand } from "../src/generator-demand";
import { replayArtworkDemand } from "../src/demand-replay";
import { prioritiseArtworkDemand } from "../src/demand-priority-rows";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  compileArtworkVocabulary,
  computeArtworkVocabularyFingerprint,
  resetActiveArtworkVocabulary,
  setActiveArtworkVocabulary,
} from "../src/vocabulary";

afterEach(() => resetActiveArtworkVocabulary());

async function remote() {
  const doc = structuredClone(BUNDLED_ARTWORK_VOCABULARY);
  doc.label = "remote";
  doc.entries.push({ word: "kobold", facets: ["ancestry"], synonyms: [] });
  doc.fingerprint = await computeArtworkVocabularyFingerprint(doc);
  return compileArtworkVocabulary(doc);
}

describe("vocabulary version on demand", () => {
  it("is absent from readiness under the bundled vocabulary", async () => {
    const ready = await validateDemandCatalogue(seedArtwork);
    expect(ready.status).toBe("ready");
    expect("vocabularyVersion" in ready).toBe(false);
  });

  it("names the active remote vocabulary, or an explicit override", async () => {
    const vocabulary = await remote();
    setActiveArtworkVocabulary(vocabulary);
    const named = await readyArtworkCatalogue(seedArtwork);
    expect(named).toMatchObject({ vocabularyVersion: vocabulary.fingerprint });
    const forced = await readyArtworkCatalogue(seedArtwork, null);
    expect("vocabularyVersion" in forced).toBe(false);
    const other = await readyArtworkCatalogue(seedArtwork, "a".repeat(64));
    expect(other).toMatchObject({ vocabularyVersion: "a".repeat(64) });
  });

  it("puts the field on payloads only for a remote vocabulary", async () => {
    const subjects = [{ type: "npc", fields: ["wizard"] }] as const;
    const bundledRows = generatorDemand(
      await validateDemandCatalogue(seedArtwork),
      "Fantasy",
      subjects,
    );
    expect(bundledRows.length).toBeGreaterThan(0);
    for (const row of bundledRows)
      expect("vocabularyVersion" in row).toBe(false);
    const vocabulary = await remote();
    setActiveArtworkVocabulary(vocabulary);
    const remoteRows = generatorDemand(
      await validateDemandCatalogue(seedArtwork),
      "Fantasy",
      subjects,
    );
    expect(remoteRows.length).toBeGreaterThan(0);
    for (const row of remoteRows)
      expect(row.vocabularyVersion).toBe(vocabulary.fingerprint);
  });
});

describe("replay with vocabularies", () => {
  const npc: ArtworkAsset = {
    ...seedArtwork.find((a) => a.type === "npc")!,
    genres: ["fantasy"],
  };
  async function row(vocabularyVersion?: string, cue = "kobold") {
    const catalogue = await readyArtworkCatalogue([npc], null);
    if (catalogue.status !== "ready") throw new Error("fixture");
    return {
      catalogue,
      item: {
        signature: "1".repeat(64),
        type: "npc",
        genre: "fantasy",
        knownCues: [cue],
        demographicCues: [],
        unmappedCues: [],
        matchedAssetId: null,
        catalogueVersion: catalogue.catalogueVersion,
        matcherVersion: ARTWORK_MATCHER_VERSION,
        resolutionStatus: "no-match",
        outcome: "catalogue-gap",
        gap: "catalogue-gap",
        candidateQuality: "none",
        selectionSource: "none",
        selectedAssetType: null,
        displayStatus: "not-observed",
        observationCount: 7,
        lastSeenAt: "2026-12-10T12:00:00.000Z",
        origin: "adventure",
        signalKind: "encountered",
        requestedGenre: "fantasy",
        matchedGenre: null,
        ...(vocabularyVersion ? { vocabularyVersion } : {}),
      },
    };
  }

  it("judges a row under the vocabulary it names", async () => {
    const vocabulary = await remote();
    const { item, catalogue } = await row(vocabulary.fingerprint);
    const result = replayArtworkDemand(
      [item],
      [npc],
      catalogue,
      new Set(),
      new Map([[vocabulary.fingerprint, vocabulary]]),
    );
    expect(result.rejected).toBe(0);
    expect(result.rows[0]?.historical).toMatchObject({
      knownCues: ["kobold"],
      vocabularyVersion: vocabulary.fingerprint,
    });
    expect("unknownVocabulary" in result.rows[0]!.historical).toBe(false);
  });

  it("rejects a remote word in a row that names no vocabulary", async () => {
    const { item, catalogue } = await row();
    const vocabulary = await remote();
    const result = replayArtworkDemand(
      [item],
      [npc],
      catalogue,
      new Set(),
      new Map([[vocabulary.fingerprint, vocabulary]]),
    );
    expect(result.rows).toHaveLength(0);
    expect(result.rejected).toBe(1);
  });

  it("keeps, flags and counts a row naming an unknown vocabulary", async () => {
    const { item, catalogue } = await row("b".repeat(64));
    const result = replayArtworkDemand([item], [npc], catalogue);
    expect(result.rejected).toBe(0);
    expect(result.rows[0]?.historical).toMatchObject({
      unknownVocabulary: true,
      observationCount: 7,
    });
    const report = prioritiseArtworkDemand([item], [npc], catalogue);
    expect(report.diagnostics.observations).toMatchObject({
      "unknown-vocabulary": 7,
    });
  });

  it("does not add the diagnostic when no row needs it", async () => {
    const { item, catalogue } = await row(undefined, "dwarf");
    const report = prioritiseArtworkDemand([item], [npc], catalogue);
    expect("unknown-vocabulary" in report.diagnostics.observations).toBe(false);
  });
});
