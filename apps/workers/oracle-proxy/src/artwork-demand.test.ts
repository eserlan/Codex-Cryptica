import { afterEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import {
  handleArtworkDemandGet,
  handleArtworkDemandPost,
  handleArtworkDemandRoute,
  parseArtworkDemandPayload,
} from "./artwork-demand";
import type { D1DatabaseLike } from "./answer-aggregates";
import type { Env } from "./env";

const migration = (name: string) =>
  readFileSync(new NodeURL(`../migrations/${name}`, import.meta.url), "utf8");
const databases: DatabaseSync[] = [];
afterEach(() => databases.splice(0).forEach((db) => db.close()));

function createD1(migrate = true): D1DatabaseLike & { sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(":memory:");
  databases.push(sqlite);
  sqlite.exec(migration("0002_artwork_cue_demand.sql"));
  if (migrate) {
    sqlite.exec(migration("0003_artwork_demand_versions.sql"));
    sqlite.exec(migration("0004_artwork_demand_outcomes.sql"));
  }
  return {
    sqlite,
    prepare(query) {
      const stmt = sqlite.prepare(query);
      return {
        bind(...values) {
          return {
            async run() {
              stmt.run(...(values as SQLInputValue[]));
              return { success: true };
            },
            async all<T>() {
              return {
                results: stmt.all(...(values as SQLInputValue[])) as T[],
              };
            },
          };
        },
      };
    },
  };
}

const legacy = {
  type: "location",
  genre: "fantasy",
  knownCues: ["coast", "ominous", "day"],
  unmappedCues: [],
  demographicCues: [],
  matchedAssetId: null,
};
const v2 = {
  ...legacy,
  catalogueVersion: "a".repeat(64),
  matcherVersion: 1,
  resolutionStatus: "no-match",
};
const now = () => "2026-11-24T00:00:00.000Z";
function post(
  db: D1DatabaseLike,
  body: unknown,
  versioned: boolean | 3 = false,
) {
  const path =
    versioned === 3
      ? "/api/artwork-demand/v3"
      : versioned
        ? "/api/artwork-demand/v2"
        : "/api/artwork-demand";
  const request = new Request(`https://oracle-proxy.test${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return handleArtworkDemandRoute(
    request,
    { ANSWER_AGGREGATES: db, GEMINI_API_KEY: "test" } as Env,
    path,
    { now },
  );
}
async function get(db: D1DatabaseLike, query: string) {
  return handleArtworkDemandGet(
    new Request(`https://oracle-proxy.test/api/artwork-demand?${query}`),
    { ANSWER_AGGREGATES: db, GEMINI_API_KEY: "test" } as Env,
  );
}

describe("artwork demand", () => {
  it("validates safe legacy tuples and rejects free-form text, unknown cues, IDs and empty inputs", () => {
    expect(
      parseArtworkDemandPayload({
        ...legacy,
        knownCues: ["Coast", "ominous", "coast"],
      }),
    ).toMatchObject({ knownCues: ["coast", "ominous"] });
    for (const invalid of [
      { knownCues: [] },
      { knownCues: Array.from({ length: 17 }, () => "coast") },
      { demographicCues: Array.from({ length: 9 }, () => "female") },
      { knownCues: ["Ivenna Surr said hello!"] },
      { knownCues: ["private-record-id"] },
      { unmappedCues: ["secret surname"] },
      { matchedAssetId: "private-id" },
      { matchedAssetId: "images/private.webp" },
      { type: "invalid-type" },
    ])
      expect(parseArtworkDemandPayload({ ...legacy, ...invalid })).toBeNull();
  });

  it("preserves historical rows and counts on additive migration; query distinguishes legacy", async () => {
    const db = createD1(false);
    db.sqlite
      .prepare(
        "INSERT INTO artwork_cue_demand VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        "historic",
        "location",
        "fantasy",
        '["coast"]',
        '["salt garden"]',
        "[]",
        null,
        25,
        now(),
      );
    db.sqlite.exec(migration("0003_artwork_demand_versions.sql"));
    db.sqlite.exec(migration("0004_artwork_demand_outcomes.sql"));
    const historical = (await (
      await get(db, "source=legacy&status=missing")
    ).json()) as {
      items: unknown[];
      unmappedSummary: unknown[];
      countUnit: string;
    };
    expect(historical.items).toEqual([
      expect.objectContaining({
        signature: "historic",
        catalogueVersion: null,
        matcherVersion: null,
        resolutionStatus: "legacy",
        hitCount: 25,
        observationCount: 25,
      }),
    ]);
    expect(historical.unmappedSummary).toEqual([]);
    expect(historical.items[0]).toMatchObject({
      outcome: "unclassified",
      displayStatus: null,
      unmappedCues: [],
    });
    expect(
      db.sqlite
        .prepare(
          "SELECT unmapped_cues FROM artwork_cue_demand WHERE signature = 'historic'",
        )
        .get(),
    ).toEqual({ unmapped_cues: '["salt garden"]' });
    expect(historical.countUnit).toBe("observations");
    expect((await post(db, legacy))?.status).toBe(200);
    expect((await post(db, v2, true))?.status).toBe(200);
    const current = (await (
      await get(db, "source=versioned&status=missing")
    ).json()) as { items: unknown[] };
    expect(current.items).toEqual([
      expect.objectContaining({
        catalogueVersion: v2.catalogueVersion,
        matcherVersion: 1,
        resolutionStatus: "no-match",
        observationCount: 1,
      }),
    ]);
  });

  it("aggregates only identical versioned tuples; separates versions and selection types", async () => {
    const db = createD1();
    expect((await post(db, v2, true))?.status).toBe(200);
    expect(
      (await post(db, { ...v2, knownCues: ["day", "coast", "ominous"] }, true))
        ?.status,
    ).toBe(200);
    expect((await post(db, { ...v2, matcherVersion: 2 }, true))?.status).toBe(
      200,
    );
    expect(
      (await post(db, { ...v2, catalogueVersion: "b".repeat(64) }, true))
        ?.status,
    ).toBe(200);
    expect(
      (
        await post(
          db,
          {
            ...v2,
            matchedAssetId: "vault-custom",
            resolutionStatus: "private",
          },
          true,
        )
      )?.status,
    ).toBe(200);
    const result = (await (
      await get(
        db,
        `source=versioned&status=all&catalogueVersion=${v2.catalogueVersion}&matcherVersion=1`,
      )
    ).json()) as { items: unknown[] };
    expect(result.items).toEqual([
      expect.objectContaining({
        resolutionStatus: "no-match",
        observationCount: 2,
      }),
      expect.objectContaining({
        resolutionStatus: "private",
        observationCount: 1,
      }),
    ]);
    expect((await get(db, "matcherVersion=1x")).status).toBe(400);
    expect((await get(db, "catalogueVersion=private-id")).status).toBe(400);
  });

  it("rejects ambiguous and private versioned payloads without writes", async () => {
    const db = createD1();
    for (const invalid of [
      { catalogueVersion: "private-session" },
      { matcherVersion: 0 },
      { resolutionStatus: "loading" },
      { resolutionStatus: "catalogue-match" },
      { matchedAssetId: "fake-public-id", resolutionStatus: "catalogue-match" },
      {
        matchedAssetId: "vault:images/private.webp",
        resolutionStatus: "private",
      },
      { knownCues: ["private name"] },
      { unmappedCues: ["sensitive phrase"] },
      { demographicCues: ["private-id"] },
      { subjectId: "private-session-id" },
    ])
      expect((await post(db, { ...v2, ...invalid }, true))?.status).toBe(400);
    expect((await post(db, legacy, true))?.status).toBe(400);
    expect((await post(db, v2))?.status).toBe(400);
    expect(
      db.sqlite
        .prepare("SELECT COUNT(*) AS count FROM artwork_cue_demand")
        .get(),
    ).toMatchObject({ count: 0 });
  });

  it("acknowledges only confirmed writes; prewrite unavailability is retryable, write failures are uncertain", async () => {
    const request = () =>
      new Request("https://oracle-proxy.test/api/artwork-demand/v2", {
        method: "POST",
        body: JSON.stringify(v2),
      });
    const missing = await handleArtworkDemandPost(
      request(),
      {} as Env,
      {},
      true,
    );
    expect(missing.status).toBe(503);
    expect(await missing.json()).toMatchObject({
      protocolVersion: 2,
      retryable: true,
    });
    const failedDb = {
      prepare: () => ({
        bind: () => ({
          run: vi.fn().mockResolvedValue({ success: false }),
          all: vi.fn(),
        }),
      }),
    };
    const failed = await handleArtworkDemandPost(
      request(),
      { ANSWER_AGGREGATES: failedDb } as unknown as Env,
      {},
      true,
    );
    expect(failed.status).toBe(500);
    expect(await failed.json()).toMatchObject({
      protocolVersion: 2,
      retryable: false,
    });
    const db = createD1();
    const ok = await post(db, v2, true);
    expect(await ok?.json()).toMatchObject({ ok: true, protocolVersion: 2 });
    const resBadJson = await handleArtworkDemandPost(
      new Request("https://oracle-proxy.test/api/artwork-demand", {
        method: "POST",
        body: "{bad",
      }),
      { ANSWER_AGGREGATES: db, GEMINI_API_KEY: "test" } as Env,
    );
    expect(resBadJson.status).toBe(400);
  });
});

it("admits creature taxonomy only in monster demand and rejects private names and NPC roles", () => {
  expect(
    parseArtworkDemandPayload({
      ...legacy,
      type: "monster",
      knownCues: ["spider", "giant", "cave"],
    }),
  ).toMatchObject({
    type: "monster",
    knownCues: ["cave", "giant", "spider"],
    unmappedCues: [],
  });
  for (const knownCues of [
    ["SecretCampaignName"],
    ["large", "cave"],
    ["spider", "scholar"],
    ["spider", "goblin"],
  ]) {
    expect(
      parseArtworkDemandPayload({ ...legacy, type: "monster", knownCues }),
    ).toBeNull();
  }
  expect(
    parseArtworkDemandPayload({ ...legacy, type: "npc", knownCues: ["wolf"] }),
  ).toBeNull();
  expect(
    parseArtworkDemandPayload({
      ...legacy,
      type: "monster",
      knownCues: ["wolf"],
      matchedAssetId: "npc-fantasy-scholar-01",
    }),
  ).toBeNull();
});

const classified = {
  ...v2,
  matcherVersion: 5,
  outcome: "catalogue-gap",
  gap: "catalogue-gap",
  candidateQuality: "none",
  selectionSource: "none",
  selectedAssetType: null,
  displayStatus: "not-observed",
};

it("keeps v2 observations unclassified, supports true gaps, scene fallbacks, and load failures", async () => {
  const db = createD1();
  const fallback = {
    ...classified,
    type: "scene",
    knownCues: ["forest", "night"],
    matchedAssetId: "loc-fantasy-forest-01",
    resolutionStatus: "catalogue-match",
    outcome: "fallback",
    selectionSource: "catalogue",
    selectedAssetType: "location",
  };
  expect((await post(db, v2, true))?.status).toBe(200);
  expect((await post(db, classified, 3))?.status).toBe(200);
  expect((await post(db, fallback, 3))?.status).toBe(200);
  const exact = {
    ...classified,
    type: "scene",
    knownCues: ["forest", "wilderness", "exterior", "hopeful", "night"],
    matchedAssetId: "scene-fantasy-camp-01",
    resolutionStatus: "catalogue-match",
    outcome: "exact",
    gap: "none",
    candidateQuality: "exact",
    selectionSource: "catalogue",
    selectedAssetType: "scene",
  };
  expect((await post(db, exact, 3))?.status).toBe(200);
  for (const invalid of [
    { type: "npc" },
    { genre: "horror" },
    { selectedAssetType: "location" },
    { matchedAssetId: "loc-fantasy-forest-01", selectedAssetType: "location" },
    { gap: "catalogue-gap" },
    { knownCues: ["forest", "town-hall"] },
  ])
    expect((await post(db, { ...exact, ...invalid }, 3))?.status).toBe(400);
  const failure = { ...exact, displayStatus: "failed" };
  expect((await post(db, failure, 3))?.status).toBe(200);
  for (const [query, expected] of [
    ["outcome=unclassified", "unclassified"],
    ["outcome=catalogue-gap&type=location&genre=fantasy", "catalogue-gap"],
    ["outcome=fallback&type=scene&genre=fantasy", "fallback"],
    ["gap=catalogue-gap&type=scene", "fallback"],
    ["outcome=exact&displayStatus=failed", "exact"],
  ]) {
    const result = (await (await get(db, query!)).json()) as {
      items: unknown[];
    };
    expect(result.items).toEqual([
      expect.objectContaining({ outcome: expected, observationCount: 1 }),
    ]);
  }
  expect((await get(db, "outcome=imaginary")).status).toBe(400);
  expect((await get(db, "displayStatus=pending")).status).toBe(400);
});

it("rejects private or contradictory classified tuples, but accepts anonymous unresolved vocabulary", async () => {
  const db = createD1();
  const vocabulary = {
    ...classified,
    type: "npc",
    knownCues: [],
    outcome: "vocabulary-gap",
    gap: "vocabulary-gap",
  };
  expect((await post(db, vocabulary, 3))?.status).toBe(200);
  for (const invalid of [
    { knownCues: ["Zerrel Nox"] },
    { unmappedCues: ["secret pact"] },
    { matchedAssetId: "images/private.webp", selectionSource: "private" },
    { selectionSource: "private" },
    { outcome: "exact" },
    { outcome: "catalogue-gap" },
    { knownCues: ["wolf"] },
    { type: "scene", knownCues: ["wizard"] },
    { type: "location", demographicCues: ["female"] },
    { displayStatus: "failed" },
    { selectionSource: "vault" },
    { selectedAssetType: "private-data" },
    { candidateQuality: "secret short phrase" },
    { matcherVersion: 4 },
    { outcome: "dismissed" },
    { gap: "catalogue-gap" },
    { gap: "private name" },
    { subjectKey: "private-record" },
    {
      outcome: "exact",
      selectionSource: "catalogue",
      selectedAssetType: "npc",
      knownCues: ["orc", "wizard"],
      matchedAssetId: "npc-fantasy-elf-wizard-01",
      resolutionStatus: "catalogue-match",
    },
  ])
    expect((await post(db, { ...vocabulary, ...invalid }, 3))?.status).toBe(
      400,
    );
  expect((await post(db, vocabulary, true))?.status).toBe(400);
  expect(
    db.sqlite.prepare("SELECT COUNT(*) AS count FROM artwork_cue_demand").get(),
  ).toMatchObject({ count: 1 });
});

it("leaves pre-0004 versioned rows and signatures intact and does not expose historical raw labels", async () => {
  const db = createD1(false);
  db.sqlite.exec(migration("0003_artwork_demand_versions.sql"));
  db.sqlite
    .prepare(`INSERT INTO artwork_cue_demand (
    signature, type, genre, known_cues, unmapped_cues, demographic_cues, matched_asset_id,
    hit_count, last_seen_at, catalogue_version, matcher_version, resolution_status
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      "old-v2",
      "scene",
      "fantasy",
      '["forest","Zerrel Nox"]',
      '["secret pact"]',
      "[]",
      "loc-fantasy-forest-01",
      18,
      now(),
      v2.catalogueVersion,
      4,
      "catalogue-match",
    );
  db.sqlite.exec(migration("0004_artwork_demand_outcomes.sql"));
  const body = (await (
    await get(db, "outcome=unclassified&type=scene")
  ).json()) as { items: unknown[] };
  expect(body.items).toEqual([
    expect.objectContaining({
      signature: "old-v2",
      observationCount: 18,
      outcome: "unclassified",
      gap: null,
      displayStatus: null,
      resolutionStatus: "catalogue-match",
      knownCues: ["forest"],
      unmappedCues: [],
    }),
  ]);
  expect(JSON.stringify(body)).not.toMatch(/Zerrel Nox|secret pact/);
  expect(
    db.sqlite
      .prepare(
        "SELECT hit_count, unmapped_cues FROM artwork_cue_demand WHERE signature = 'old-v2'",
      )
      .get(),
  ).toMatchObject({ hit_count: 18, unmapped_cues: '["secret pact"]' });
});

it("accepts version 7 event claims without accepting location-only scene gaps", async () => {
  const db = createD1();
  const current = {
    ...classified,
    matcherVersion: 7,
    type: "scene",
    knownCues: ["camp", "forest", "wilderness", "exterior", "hopeful", "night"],
    matchedAssetId: "scene-fantasy-camp-01",
    resolutionStatus: "catalogue-match",
    outcome: "exact",
    gap: "none",
    candidateQuality: "exact",
    selectionSource: "catalogue",
    selectedAssetType: "scene",
  };
  expect((await post(db, current, 3))?.status).toBe(200);
  expect(
    (await post(db, { ...current, knownCues: ["forest", "night"] }, 3))?.status,
  ).toBe(400);
  const gap = {
    ...classified,
    type: "scene",
    matcherVersion: 7,
    knownCues: ["celebration", "market"],
  };
  expect((await post(db, gap, 3))?.status).toBe(200);
  expect((await post(db, { ...gap, knownCues: ["market"] }, 3))?.status).toBe(
    400,
  );
});
