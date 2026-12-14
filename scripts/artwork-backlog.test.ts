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
    selectionDecisionAccuracy: { numerator: 37, denominator: 40 },
    gapReasonAccuracy: { numerator: 37, denominator: 40 },
    hardConflictRate: { numerator: 0 },
  });
});

it("ranks unmet demand from a v4 export with --priority and adjustable weights", async () => {
  const dir = await mkdtemp(join(tmpdir(), "artwork-priority-"));
  try {
    const catalogue = await readyArtworkCatalogue([]);
    if (catalogue.status !== "ready") throw new Error("fixture");
    const exportFile = join(dir, "export.json");
    const catalogueFile = join(dir, "catalogue.json");
    const row = {
      signature: "a".repeat(64),
      type: "npc",
      genre: "fantasy",
      knownCues: ["dwarf", "smith"],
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
      observationCount: 40,
      lastSeenAt: "2026-12-10T12:00:00.000Z",
      origin: "public-generator",
      signalKind: "generated",
      requestedGenre: "fantasy",
      matchedGenre: null,
    };
    const encounter = {
      ...row,
      signature: "b".repeat(64),
      observationCount: 2,
      origin: "adventure",
      signalKind: "encountered",
    };
    await writeFile(exportFile, JSON.stringify({ items: [row, encounter] }));
    await writeFile(catalogueFile, "[]");
    const command = [
      process.execPath,
      join(import.meta.dir, "artwork-backlog.ts"),
      "--catalogue",
      catalogueFile,
      "--priority",
      exportFile,
    ];
    const run = Bun.spawnSync(command);
    expect(run.exitCode).toBe(0);
    const report = JSON.parse(run.stdout.toString());
    expect(report.top[0]).toMatchObject({
      key: "npc:fantasy:dwarf+smith",
      score: 46,
      observations: { generated: 40, encountered: 2, total: 42 },
    });
    const weighted = Bun.spawnSync([...command, "--weight-encountered", "10"]);
    const reweighted = JSON.parse(weighted.stdout.toString());
    expect(reweighted.top[0].score).toBe(60);
    expect(reweighted.totals.observations).toEqual(report.totals.observations);
    const adventure = Bun.spawnSync([
      ...command,
      "--origin",
      "adventure",
      "--format",
      "markdown",
    ]);
    expect(adventure.exitCode).toBe(0);
    expect(adventure.stdout.toString()).toContain("# Unmet artwork demand");
    const invalid = Bun.spawnSync([...command, "--weight-generated", "-1"]);
    expect(invalid.exitCode).not.toBe(0);
    expect(Bun.spawnSync([...command, "--origin", "vault"]).exitCode).not.toBe(
      0,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("renders identityDemand in CLI JSON and markdown, and omits identityDemand with warning when combining multiple files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "artwork-identity-cli-"));
  try {
    const catalogue = await readyArtworkCatalogue([]);
    if (catalogue.status !== "ready") throw new Error("fixture");
    const export1 = join(dir, "export-1.json");
    const export2 = join(dir, "export-2.json");
    const catalogueFile = join(dir, "catalogue.json");
    await writeFile(catalogueFile, "[]");
    const payload = {
      items: [
        {
          signature: "c".repeat(64),
          type: "npc",
          genre: "cyberpunk",
          knownCues: ["human", "official"],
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
          observationCount: 8,
          lastSeenAt: "2026-12-10T12:00:00.000Z",
          origin: "public-generator",
          signalKind: "generated",
          requestedGenre: "cyberpunk",
          matchedGenre: null,
        },
      ],
      identityDemand: {
        protocolVersion: 1,
        countUnit: "facet-observations",
        coverageCountUnit: "observations",
        thresholds: { minObservations: 5, minDays: 2 },
        retentionDays: 180,
        coverage: {
          explicit: 7,
          unspecified: 8,
          ambiguous: 0,
          contradictory: 0,
          historicalUnknown: 0,
        },
        items: [
          {
            requestedGenre: "cyberpunk",
            roleCue: "official",
            facet: "nationality",
            value: "filipino",
            outcomeBucket: "missing",
            observationCount: 7,
            distinctDays: 2,
          },
        ],
        coarseItems: [],
        statusSummary: [],
        suppressed: { cells: 2, observations: 5 },
        truncated: false,
      },
    };
    await writeFile(export1, JSON.stringify(payload));
    await writeFile(export2, JSON.stringify(payload));

    const singleMd = Bun.spawnSync([
      process.execPath,
      join(import.meta.dir, "artwork-backlog.ts"),
      "--catalogue",
      catalogueFile,
      "--format",
      "markdown",
      export1,
    ]);
    expect(singleMd.exitCode).toBe(0);
    const mdText = singleMd.stdout.toString();
    expect(mdText).toContain("Identity demand summary");
    expect(mdText).toContain("nationality: filipino");
    expect(mdText).toContain("facet-observations");

    const singlePriority = Bun.spawnSync([
      process.execPath,
      join(import.meta.dir, "artwork-backlog.ts"),
      "--catalogue",
      catalogueFile,
      "--priority",
      "--format",
      "markdown",
      export1,
    ]);
    expect(singlePriority.exitCode).toBe(0);
    expect(singlePriority.stdout.toString()).toContain(
      "Identity demand (public-generator only)",
    );

    const multiJson = Bun.spawnSync([
      process.execPath,
      join(import.meta.dir, "artwork-backlog.ts"),
      "--catalogue",
      catalogueFile,
      export1,
      export2,
    ]);
    expect(multiJson.exitCode).toBe(0);
    const multiReport = JSON.parse(multiJson.stdout.toString());
    expect(multiReport.identitySummary).toBeUndefined();
    expect(multiJson.stderr.toString()).toContain(
      "identityDemand is omitted to prevent double-counting",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
