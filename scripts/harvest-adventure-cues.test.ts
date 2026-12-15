import { describe, expect, it } from "bun:test";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import { readyArtworkCatalogue } from "../packages/adventure-artwork-engine/src/demand-telemetry";
import { collectArtworkDemandPayloads } from "../packages/adventure-artwork-engine/src/demand-payload";
import { summarizeArtworkCues } from "../apps/web/src/lib/services/adventure/artwork/artwork-cue-summary";
import { harvestSnapshot } from "./harvest-adventure-cues";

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
