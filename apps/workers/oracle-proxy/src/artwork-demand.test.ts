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
  if (migrate) sqlite.exec(migration("0003_artwork_demand_versions.sql"));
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
function post(db: D1DatabaseLike, body: unknown, versioned = false) {
  const path = versioned ? "/api/artwork-demand/v2" : "/api/artwork-demand";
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
    expect(historical.unmappedSummary).toEqual([
      { cue: "salt garden", hitCount: 25 },
    ]);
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
