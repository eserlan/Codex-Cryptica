import { afterEach, expect, it } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ARTWORK_MATCHER_VERSION,
  readyArtworkCatalogue,
} from "../packages/adventure-artwork-engine/src/demand-telemetry";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  buildArtworkRelease,
  computeArtworkVocabularyFingerprint,
  type ArtworkVocabularyDocument,
} from "../packages/adventure-artwork-engine/src/vocabulary";

// Vocabulary options for artwork-backlog.ts. The base CLI cases stay in
// artwork-backlog.test.ts, which this feature does not change.
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })),
  );
});

async function setup(
  vocabulary: ArtworkVocabularyDocument,
  knownCues = ["kobold"],
) {
  const dir = await mkdtemp(join(tmpdir(), "artwork-vocabulary-"));
  dirs.push(dir);
  const catalogue = await readyArtworkCatalogue([]);
  if (catalogue.status !== "ready") throw new Error("fixture");
  const row = {
    signature: "a".repeat(64),
    type: "npc",
    genre: "fantasy",
    knownCues,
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
    observationCount: 12,
    lastSeenAt: "2026-12-10T12:00:00.000Z",
    origin: "adventure",
    signalKind: "encountered",
    requestedGenre: "fantasy",
    matchedGenre: null,
    vocabularyVersion: vocabulary.fingerprint,
  };
  const files = {
    exportFile: join(dir, "export.json"),
    catalogueFile: join(dir, "catalogue.json"),
    vocabularyFile: join(dir, "vocabulary.json"),
  };
  await writeFile(files.exportFile, JSON.stringify({ items: [row] }));
  await writeFile(files.catalogueFile, "[]");
  await writeFile(files.vocabularyFile, JSON.stringify(vocabulary));
  const run = (...extra: string[]) =>
    Bun.spawnSync([
      process.execPath,
      join(import.meta.dir, "artwork-backlog.ts"),
      "--catalogue",
      files.catalogueFile,
      "--priority",
      ...extra,
      files.exportFile,
    ]);
  return { files, run };
}

async function kobold(change?: (d: ArtworkVocabularyDocument) => void) {
  const doc = structuredClone(BUNDLED_ARTWORK_VOCABULARY);
  doc.label = "kobold";
  doc.entries.push({ word: "kobold", facets: ["ancestry"], synonyms: [] });
  change?.(doc);
  doc.fingerprint = await computeArtworkVocabularyFingerprint(doc);
  return doc;
}

it("judges rows under a vocabulary supplied with --vocabulary", async () => {
  const { files, run } = await setup(await kobold());
  const known = run("--vocabulary", files.vocabularyFile);
  expect(known.exitCode).toBe(0);
  const report = JSON.parse(known.stdout.toString());
  expect(report.top[0]).toMatchObject({ key: "npc:fantasy:kobold" });
  expect(report.diagnostics.observations["unknown-vocabulary"]).toBeUndefined();
});

it("counts rows naming a vocabulary it was not given as a diagnostic, not demand", async () => {
  const { run } = await setup(await kobold());
  const unknown = run();
  expect(unknown.exitCode).toBe(0);
  const report = JSON.parse(unknown.stdout.toString());
  expect(report.top).toHaveLength(0);
  expect(report.diagnostics.observations["unknown-vocabulary"]).toBe(12);
});

it("rejects a vocabulary file that is not a valid superset of the bundled one", async () => {
  const dropped = await kobold((d) => {
    d.entries = d.entries.filter((e) => e.word !== "goblin");
  });
  const { files, run } = await setup(dropped);
  const failed = run("--vocabulary", files.vocabularyFile);
  expect(failed.exitCode).toBe(1);
  expect(failed.stderr.toString()).toContain("Unable to build artwork backlog");
  await writeFile(files.vocabularyFile, "not json");
  expect(run("--vocabulary", files.vocabularyFile).exitCode).toBe(1);
});

it("shows a feature word such as scarred as demand under the release that has it", async () => {
  const { document, issues } = await buildArtworkRelease({
    bundled: BUNDLED_ARTWORK_VOCABULARY,
    words: [
      {
        word: "scarred",
        facets: ["feature"],
        synonyms: [],
        status: "active",
        origin: "admin",
        seq: 1,
      },
    ],
    tags: [],
    seed: [],
    release: 1,
  });
  expect(issues).toEqual([]);
  const { files, run } = await setup(document, ["guard", "scarred"]);
  const known = run("--vocabulary", files.vocabularyFile);
  expect(known.exitCode).toBe(0);
  expect(JSON.parse(known.stdout.toString()).top[0]).toMatchObject({
    key: "npc:fantasy:guard+scarred",
  });
  // Without the release the word is unknown, so the row is only counted.
  const without = JSON.parse(run().stdout.toString());
  expect(without.top).toHaveLength(0);
  expect(without.diagnostics.observations["unknown-vocabulary"]).toBe(12);
});
