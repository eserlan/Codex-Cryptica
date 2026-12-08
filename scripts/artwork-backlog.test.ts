import { expect, it } from "bun:test";
import { ARTWORK_EVALUATION_FIXTURES } from "./artwork-evaluation-fixtures";
import { evaluateArtworkCorpus } from "./artwork-eval";
import { summarizeArtworkCues } from "../apps/web/src/lib/services/adventure/artwork/artwork-cue-summary";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import {
  collectArtworkDemandPayloads,
  type ReadyArtworkCatalogue,
} from "../packages/adventure-artwork-engine/src/demand-payload";
import { buildArtworkBacklog } from "../packages/adventure-artwork-engine/src/curation-backlog";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  readyArtworkCatalogue,
  ARTWORK_MATCHER_VERSION,
} from "../packages/adventure-artwork-engine/src/demand-telemetry";

it("runs the real CLI, filters output, accepts local review decisions and rejects unsafe inputs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "artwork-backlog-"));
  try {
    const catalogue = await readyArtworkCatalogue([]);
    if (catalogue.status !== "ready") throw new Error("fixture");
    const exportFile = join(dir, "private-export.json");
    const catalogueFile = join(dir, "catalogue.json");
    const reviewsFile = join(dir, "reviews.json");
    const row = {
      signature: "a".repeat(64),
      type: "npc",
      genre: "fantasy",
      knownCues: ["official"],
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
      lastSeenAt: "2026-11-30T12:00:00.000Z",
    };
    await writeFile(
      exportFile,
      JSON.stringify({
        items: [
          row,
          {
            ...row,
            signature: "b".repeat(64),
            type: "monster",
            knownCues: ["wolf"],
          },
        ],
      }),
    );
    await writeFile(catalogueFile, "[]");
    const command = [
      process.execPath,
      join(import.meta.dir, "artwork-backlog.ts"),
      "--catalogue",
      catalogueFile,
      exportFile,
    ];
    const jsonRun = Bun.spawnSync([...command, "--type", "npc"]);
    expect(jsonRun.exitCode).toBe(0);
    const report = JSON.parse(jsonRun.stdout.toString());
    expect(report.proposals).toHaveLength(1);
    const item = report.proposals[0];
    expect(item).toMatchObject({
      archetype: "official",
      action: "generate",
      coverableObservations: 7,
    });
    await writeFile(reviewsFile, JSON.stringify({ [item.key]: "approved" }));
    const markdown = Bun.spawnSync([
      ...command,
      "--format",
      "markdown",
      "--type",
      "npc",
      "--reviews",
      reviewsFile,
    ]);
    expect(markdown.exitCode).toBe(0);
    expect(markdown.stdout.toString()).toContain("Review: approved");
    expect(markdown.stdout.toString()).toContain(
      "fantasy, illustration of official",
    );
    expect(markdown.stdout.toString()).not.toContain("private-export.json");
    const invalid = Bun.spawnSync([...command, "--post"]);
    expect(invalid.exitCode).not.toBe(0);
    expect(invalid.stdout.toString()).toBe("");
    expect(invalid.stderr.toString()).not.toContain("private-export.json");
    await writeFile(
      reviewsFile,
      JSON.stringify({ [item.key]: "untrusted review note" }),
    );
    const invalidReviews = Bun.spawnSync([
      ...command,
      "--reviews",
      reviewsFile,
    ]);
    expect(invalidReviews.exitCode).not.toBe(0);
    expect(invalidReviews.stderr.toString()).not.toContain(
      "untrusted review note",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

function syntheticDemandRows(catalogue: ReadyArtworkCatalogue) {
  const rows = new Map<
    string,
    { signature: string; observationCount: number; payload: object }
  >();
  for (const fixture of ARTWORK_EVALUATION_FIXTURES) {
    const summary = summarizeArtworkCues(
      fixture.session,
      fixture.session.vaultId,
      fixture.entities,
      true,
      fixture.theme,
      seedArtwork,
    );
    for (const payload of collectArtworkDemandPayloads(
      summary,
      catalogue,
    ).filter((payload) => payload.type === fixture.subject)) {
      const signature = new Bun.CryptoHasher("sha256")
        .update(JSON.stringify(payload))
        .digest("hex");
      const prior = rows.get(signature);
      if (prior) prior.observationCount++;
      else rows.set(signature, { signature, payload, observationCount: 1 });
    }
  }
  return rows;
}

it("curates the existing independently labelled synthetic visible-state corpus through the live resolver and public demand builder", async () => {
  const catalogue = await readyArtworkCatalogue(seedArtwork);
  if (catalogue.status !== "ready") throw new Error("fixture");
  const rows = syntheticDemandRows(catalogue);
  const exported = [...rows.values()].map(({ payload, ...row }) => ({
    ...payload,
    ...row,
  }));
  const report = buildArtworkBacklog(exported, seedArtwork, catalogue, {
    minObservations: 1,
    limit: 100,
  });
  expect(report.summary.rejectedRows).toBe(0);
  expect(report.summary.eligibleObservations).toBeGreaterThan(0);
  expect(
    report.proposals.some(
      (item) => item.type === "monster" && item.archetype === "wolf",
    ),
  ).toBe(true);
  expect(
    report.proposals.every((item) =>
      item.evidenceSignatures.every((signature) => rows.has(signature)),
    ),
  ).toBe(true);
  expect(evaluateArtworkCorpus().overall).toMatchObject({
    fixtures: 40,
    selectionDecisionAccuracy: { numerator: 39, denominator: 40 },
    gapReasonAccuracy: { numerator: 40, denominator: 40 },
    hardConflictRate: { numerator: 0 },
  });
});
