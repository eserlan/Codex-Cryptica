import { afterEach, describe, expect, it } from "bun:test";
import { seedArtwork } from "../src/catalogue/seed";
import {
  readyArtworkCatalogue,
  validateDemandCatalogue,
} from "../src/demand-telemetry";
import { generatorDemand } from "../src/generator-demand";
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
