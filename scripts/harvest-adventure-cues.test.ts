import { describe, expect, it } from "bun:test";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import { readyArtworkCatalogue } from "../packages/adventure-artwork-engine/src/demand-telemetry";
import { collectArtworkDemandPayloads } from "../packages/adventure-artwork-engine/src/demand-payload";
import { summarizeArtworkCues } from "../apps/web/src/lib/services/adventure/artwork/artwork-cue-summary";
import { harvestSnapshot } from "./harvest-adventure-cues";
import { replayArtworkDemand } from "../packages/adventure-artwork-engine/src/demand-replay";

const ready = await readyArtworkCatalogue(seedArtwork);
if (ready.status !== "ready") throw new Error("fixture");
const fact = (id: string, text: string, cues: string[], props = {}) => ({
  id,
  text,
  cues,
  source: "provisional" as const,
  ...props,
});
const session = {
  vaultId: "private-vault",
  currentPlaceId: "p",
  places: [
    { id: "p", name: "Private Temple", cues: ["temple", "ruins"] },
    { id: "away", name: "Private City", cues: ["city", "market"] },
  ],
  people: [],
  visibleState: {
    situation: {
      ...fact("s", "A celebration begins", ["fog", "night"]),
      sceneEvent: "celebration",
    },
    activeCharacters: [
      fact("n", "Private Mira, a human scholar", [
        "human",
        "scholar",
        "female",
      ]),
      fact("c", "Private Fang", [], { sourceRecordId: "creature" }),
      fact("dup", "Private Fang snarls", [], { sourceRecordId: "creature" }),
      fact("remote", "A dragon", ["dragon"], { placeId: "away" }),
      fact("absent", "No spider is present", ["spider"]),
    ],
    knownFacts: [],
  },
};
const entities = {
  creature: {
    id: "creature",
    title: "Private Fang",
    type: "creature",
    labels: ["wolf"],
    image: "images/private-wolf.webp",
  },
};
const context = {
  version: 1,
  theme: "fantasy_dark",
  enabled: true,
  catalogueStatus: "ready",
  catalogueVersion: ready.catalogueVersion,
  people: [],
  entities,
};
const snapshot = {
  summary: { schemaVersion: 3 },
  state: {
    ...session,
    hiddenState: { secrets: [{ text: "PRIVATE SECRET DRAGON" }] },
  },
  artworkContext: context,
};

describe("shared diagnostic artwork extraction", () => {
  it("matches live decisions and classified payloads for all five subjects without private data", () => {
    const live = summarizeArtworkCues(
      session,
      session.vaultId,
      entities,
      true,
      "fantasy_dark",
      seedArtwork,
    )!;
    const report = harvestSnapshot(snapshot, seedArtwork, ready);
    expect(report.status).toBe("ready");
    expect(report.payloads).toEqual(collectArtworkDemandPayloads(live, ready));
    expect(report.payloads.map((p) => p.type).sort()).toEqual([
      "atmosphere",
      "location",
      "monster",
      "npc",
      "scene",
    ]);
    expect(report.payloads.find((p) => p.type === "scene")).toMatchObject({
      outcome: "fallback",
      selectedAssetType: "atmosphere",
      gap: "catalogue-gap",
    });
    expect(report.payloads.find((p) => p.type === "monster")).toMatchObject({
      knownCues: ["wolf"],
      matchedAssetId: "vault-custom",
      outcome: "private",
    });
    expect(JSON.stringify(report)).not.toMatch(
      /Private|PRIVATE|private-|images\/|remote|creature:/,
    );
  });
  it("never invents a fantasy genre, and treats explicit unknown theme like live", () => {
    const report = harvestSnapshot(
      { ...snapshot, artworkContext: { ...context, theme: "unknown-theme" } },
      seedArtwork,
      ready,
    );
    expect(report.status).toBe("unknown-genre");
    expect(report.payloads).toEqual([]);
    const legacy = harvestSnapshot({ state: session }, seedArtwork, ready);
    expect(legacy.status).toBe("missing-context");
    expect(legacy.payloads).toEqual([]);
  });
  it.each([
    [null, "invalid-snapshot"],
    [{ ...snapshot, summary: { schemaVersion: 99 } }, "unsupported-version"],
    [
      { ...snapshot, delta: { fromRevision: 1, toRevision: 2 } },
      "delta-needs-full",
    ],
    [
      { ...snapshot, artworkContext: { ...context, version: 2 } },
      "unsupported-version",
    ],
    [
      { ...snapshot, state: { ...session, currentPlaceId: "absent" } },
      "missing-context",
    ],
    [
      {
        ...snapshot,
        state: { ...session, visibleState: { activeCharacters: [] } },
      },
      "invalid-snapshot",
    ],
    [
      {
        ...snapshot,
        artworkContext: {
          ...context,
          catalogueStatus: "failed",
          catalogueVersion: null,
        },
      },
      "catalogue-unavailable",
    ],
    [
      { ...snapshot, artworkContext: { ...context, enabled: false } },
      "disabled",
    ],
  ])(
    "explicitly skips invalid, incomplete or disabled snapshot %#",
    (input, status) => {
      expect(harvestSnapshot(input, seedArtwork, ready)).toMatchObject({
        status,
        payloads: [],
      });
    },
  );
  it("legacy full snapshots with an explicit theme are only candidate previews, never fabricated observations", () => {
    const report = harvestSnapshot(
      { state: session },
      seedArtwork,
      ready,
      "fantasy",
    );
    expect(report.status).toBe("limited-context");
    expect(report.payloads).toEqual([]);
    expect(report.candidates.some((c) => c.type === "location")).toBe(true);
    expect(report.candidates.some((c) => c.type === "monster")).toBe(false); // no entity context to confirm Fang
  });
});

const historical = {
  signature: "a".repeat(64),
  type: "npc",
  genre: "fantasy",
  knownCues: ["human", "scholar"],
  demographicCues: [],
  unmappedCues: [],
  matchedAssetId: null,
  catalogueVersion: "b".repeat(64),
  matcherVersion: 4,
  resolutionStatus: "no-match",
  outcome: "unclassified",
  gap: null,
  candidateQuality: null,
  selectionSource: null,
  selectedAssetType: null,
  displayStatus: null,
  observationCount: 17,
  hitCount: 17,
};

describe("anonymous signature replay", () => {
  it("keeps counts and original outcome separate from a current candidate and dedups repeats", () => {
    const result = replayArtworkDemand(
      [historical, historical],
      seedArtwork,
      ready,
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      historical: {
        signature: historical.signature,
        observationCount: 17,
        outcome: "unclassified",
        matchedAssetId: null,
      },
      current: {
        catalogueVersion: ready.catalogueVersion,
        matcherVersion: 8,
        candidateId: expect.any(String),
        scope: "public-candidate-only",
      },
    });
    expect(
      replayArtworkDemand([historical, historical], seedArtwork, ready),
    ).toEqual(result);
  });
  it("rejects conflicting duplicate counts and private or malformed signatures without exposing their values", () => {
    const result = replayArtworkDemand(
      [
        historical,
        { ...historical, observationCount: 18, hitCount: 18 },
        {
          ...historical,
          signature: "c".repeat(64),
          knownCues: ["private-secret"],
        },
        {
          ...historical,
          signature: "d".repeat(64),
          matchedAssetId: "private-record",
          resolutionStatus: "catalogue-match",
        },
      ],
      seedArtwork,
      ready,
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.historical).toMatchObject({
      observationCount: 17,
      historicalIdUnverified: true,
      matchedAssetId: null,
    });
    expect(result.rejected).toBe(2);
    expect(JSON.stringify(result)).not.toMatch(/private-secret|private-record/);
  });
});

it("retains a classified historical fallback and display status against a changed catalogue", async () => {
  const original = {
    ...historical,
    type: "scene",
    knownCues: ["celebration"],
    resolutionStatus: "catalogue-match",
    outcome: "fallback",
    gap: "catalogue-gap",
    candidateQuality: "none",
    selectionSource: "catalogue",
    selectedAssetType: "atmosphere",
    displayStatus: "not-observed",
    matchedAssetId: null,
  };
  const empty = await readyArtworkCatalogue([]);
  if (empty.status !== "ready") throw new Error("fixture catalogue");
  const result = replayArtworkDemand([original], [], empty);
  expect(result.rows[0]).toMatchObject({
    historical: {
      outcome: "fallback",
      gap: "catalogue-gap",
      selectedAssetType: "atmosphere",
      observationCount: 17,
      historicalIdUnverified: true,
    },
    current: {
      catalogueVersion: empty.catalogueVersion,
      candidateQuality: "none",
      candidateId: null,
    },
  });
  expect(empty.catalogueVersion).not.toBe(ready.catalogueVersion);
  expect(
    replayArtworkDemand(
      [
        { ...historical, hitCount: -1 },
        { ...historical, genre: "unknown" },
        { ...historical, unmappedCues: ["Private data"] },
      ],
      seedArtwork,
      ready,
    ).rejected,
  ).toBe(3);
});

it("rejects classified loads without a selected artwork asset", () => {
  const malformed = {
    ...historical,
    outcome: "fallback",
    gap: "catalogue-gap",
    candidateQuality: "none",
    selectionSource: "none",
    selectedAssetType: null,
    displayStatus: "loaded",
  };

  expect(replayArtworkDemand([malformed], seedArtwork, ready)).toMatchObject({
    rows: [],
    rejected: 1,
  });
});

it("runs the offline CLI with a supplied catalogue and never accepts POST", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "artwork-replay-"));
  try {
    const file = join(dir, "private-export.json");
    const catalogue = join(dir, "catalogue.json");
    await writeFile(
      file,
      JSON.stringify({ countUnit: "observations", items: [historical] }),
    );
    await writeFile(catalogue, "[]");
    const command = [
      process.execPath,
      join(import.meta.dir, "harvest-adventure-cues.ts"),
    ];
    const run = Bun.spawnSync([
      ...command,
      "--replay",
      "--catalogue",
      catalogue,
      file,
      file,
    ]);
    expect(run.exitCode).toBe(0);
    const result = JSON.parse(run.stdout.toString());
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      historical: { observationCount: 17 },
      current: { candidateId: null },
    });
    const post = Bun.spawnSync([...command, "--post", file]);
    expect(post.exitCode).not.toBe(0);
    expect(post.stderr.toString()).not.toContain("private-export");
    expect(post.stdout.toString()).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
