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

  it("resolves catalogueVersion through vocabularies, verifies historical IDs, and keeps redacted IDs unverified", async () => {
    const historicalNpc: ArtworkAsset = { ...npc, id: "npc-historical-01" };
    const doc = structuredClone(BUNDLED_ARTWORK_VOCABULARY);
    const v2Doc = {
      ...doc,
      schemaVersion: 2 as const,
      label: "historical-r1",
      retired: [],
      assetTags: [],
      catalogue: [historicalNpc],
      entries: [
        ...doc.entries,
        { word: "kobold", facets: ["ancestry" as const], synonyms: [] },
      ],
      fingerprint: "",
    };
    v2Doc.fingerprint = await computeArtworkVocabularyFingerprint(v2Doc);
    const historicalVocab = compileArtworkVocabulary(v2Doc);
    const currentCatalogue = await readyArtworkCatalogue(
      [npc],
      historicalVocab.fingerprint,
      [npc],
      historicalVocab.fingerprint,
    );
    if (currentCatalogue.status !== "ready") throw new Error("fixture");
    expect(currentCatalogue.catalogueVersion).toBe(historicalVocab.fingerprint);
    expect(currentCatalogue.vocabularyVersion).toBe(
      historicalVocab.fingerprint,
    );

    // Row 1: names catalogueVersion without vocabularyVersion, matched a now-removed historical asset.
    const matchedRemovedRow = {
      ...(await row(undefined, "kobold")).item,
      signature: "2".repeat(64),
      matchedAssetId: "npc-historical-01",
      catalogueVersion: historicalVocab.fingerprint,
      resolutionStatus: "catalogue-match",
      outcome: "exact",
      gap: "none",
      candidateQuality: "exact",
      selectionSource: "catalogue",
      selectedAssetType: "npc",
    };
    // Row 2: redacted ID (matchedAssetId: null with resolutionStatus: "catalogue-match")
    const redactedRow = {
      ...(await row(historicalVocab.fingerprint, "kobold")).item,
      signature: "3".repeat(64),
      matchedAssetId: null,
      catalogueVersion: historicalVocab.fingerprint,
      resolutionStatus: "catalogue-match",
      outcome: "exact",
      gap: "none",
      candidateQuality: "exact",
      selectionSource: "catalogue",
      selectedAssetType: "npc",
    };

    const result = replayArtworkDemand(
      [matchedRemovedRow, redactedRow],
      [npc],
      currentCatalogue,
      new Set(),
      new Map([[historicalVocab.fingerprint, historicalVocab]]),
    );
    expect(result.rejected).toBe(0);
    const row1 = result.rows.find(
      (r) => r.historical.signature === "2".repeat(64),
    );
    const row2 = result.rows.find(
      (r) => r.historical.signature === "3".repeat(64),
    );
    expect(row1?.historical.matchedAssetId).toBe("npc-historical-01");
    expect(row1?.historical.historicalIdUnverified).toBeUndefined();
    expect(row1?.historical.unknownVocabulary).toBeUndefined();
    expect(row2?.historical.matchedAssetId).toBeNull();
    expect(row2?.historical.historicalIdUnverified).toBe(true);
  });
});
