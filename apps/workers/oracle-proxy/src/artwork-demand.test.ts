import {
  validateDemandCatalogue,
  ARTWORK_MATCHER_VERSION,
  RELEASED_DEMAND_VERSIONS,
} from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  buildArtworkRelease,
  computeArtworkVocabularyFingerprint,
  type ArtworkVocabularyDocument,
} from "@codex/adventure-artwork-engine/vocabulary";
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

const current = await validateDemandCatalogue(seedArtwork);
if (current.status !== "ready") throw Error("missing fixture");
describe("origin demand v4", () => {
  const path = "/api/artwork-demand/v4";
  const origin = "https://staging.codexcryptica.com";
  const produced = {
    ...classified,
    matcherVersion: ARTWORK_MATCHER_VERSION,
    catalogueVersion: current.catalogueVersion,
    origin: "public-generator",
    signalKind: "generated",
    requestedGenre: "fantasy",
    matchedGenre: null,
  };
  const encounter = {
    ...produced,
    origin: "adventure",
    signalKind: "encountered",
  };
  function setup(
    releasedVersions?: { matcherVersion: number; catalogueVersion: string }[],
    bucket?: unknown,
  ) {
    const db = createD1();
    db.sqlite.exec(migration("0005_artwork_demand_origin.sql"));
    db.sqlite.exec(migration("0007_artwork_demand_vocabulary.sql"));
    const env: Env = {
      GEMINI_API_KEY: "test",
      BUCKET: bucket,
      ANSWER_AGGREGATES: db,
      PUBLISH_WRITE_RATE_LIMITER: {
        limit: vi.fn(async () => ({ success: true })),
      },
    };
    const send = async (body: unknown, from = origin) =>
      (await handleArtworkDemandRoute(
        new Request("https://worker.test" + path, {
          method: "POST",
          headers: { Origin: from },
          body: typeof body === "string" ? body : JSON.stringify(body),
        }),
        env,
        path,
        { now, releasedVersions },
      ))!;
    const query = async (filter = "") =>
      (await handleArtworkDemandRoute(
        new Request("https://worker.test" + path + "?" + filter),
        env,
        path,
      ))!;
    return { env, db, send, query };
  }
  describe("vocabulary", () => {
    async function remoteDoc(word = "kobold") {
      const doc = structuredClone(BUNDLED_ARTWORK_VOCABULARY);
      doc.label = word;
      doc.entries.push({ word, facets: ["ancestry"], synonyms: [] });
      doc.fingerprint = await computeArtworkVocabularyFingerprint(doc);
      return doc;
    }
    const bucketWith = (
      current: ArtworkVocabularyDocument,
      previous?: { doc: ArtworkVocabularyDocument; acceptUntil: string },
    ) => {
      const files: Record<string, unknown> = {
        [`artwork-vocabulary/snapshots/${current.fingerprint}.json`]: current,
        "artwork-vocabulary/active-staging.json": {
          fingerprint: current.fingerprint,
          ...(previous
            ? {
                previous: {
                  fingerprint: previous.doc.fingerprint,
                  acceptUntil: previous.acceptUntil,
                },
              }
            : {}),
        },
      };
      if (previous)
        files[`artwork-vocabulary/snapshots/${previous.doc.fingerprint}.json`] =
          previous.doc;
      return {
        get: async (key: string) =>
          key in files
            ? { text: async () => JSON.stringify(files[key]) }
            : null,
      };
    };
    const npc = (cue: string) => ({
      ...produced,
      type: "npc",
      knownCues: [cue],
      demographicCues: [],
    });
    const stored = (db: ReturnType<typeof createD1>) =>
      db.sqlite
        .prepare(
          "select vocabulary_version as v, known_cues as k, signature from artwork_cue_demand_v4",
        )
        .all();

    it("accepts a known vocabulary, stores its fingerprint and keeps bundled rows unchanged", async () => {
      const doc = await remoteDoc();
      const { send, db, query } = setup([], bucketWith(doc));
      const report = { ...npc("kobold"), vocabularyVersion: doc.fingerprint };
      expect((await send(report)).status).toBe(200);
      const [row] = stored(db);
      expect(row).toMatchObject({ v: doc.fingerprint, k: '["kobold"]' });
      expect((await (await query()).json()).items[0]).toMatchObject({
        knownCues: ["kobold"],
        vocabularyVersion: doc.fingerprint,
      });
      // A bundled report is stored with no vocabulary and the old signature.
      const bundled = setup([]);
      expect((await bundled.send(npc("wizard"))).status).toBe(200);
      const [plain] = stored(bundled.db) as {
        v: string | null;
        signature: string;
      }[];
      expect(plain!.v).toBeNull();
      const sameWithoutField = setup([], bucketWith(doc));
      await sameWithoutField.send(npc("wizard"));
      expect(
        (stored(sameWithoutField.db) as { signature: string }[])[0]!.signature,
      ).toBe(plain!.signature);
    });

    it("rejects an unknown fingerprint with a plain error", async () => {
      const doc = await remoteDoc();
      const { send, db } = setup([], bucketWith(doc));
      const response = await send({
        ...npc("kobold"),
        vocabularyVersion: "e".repeat(64),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "Unknown artwork vocabulary",
      });
      expect(
        (await send({ ...npc("kobold"), vocabularyVersion: "x" })).status,
      ).toBe(400);
      expect(stored(db)).toEqual([]);
    });

    it("accepts the previous snapshot inside acceptUntil and rejects it after", async () => {
      const previous = await remoteDoc("gnoll");
      const current = await remoteDoc("kobold");
      const report = {
        ...npc("gnoll"),
        vocabularyVersion: previous.fingerprint,
      };
      // `now` in this suite is 2026-11-24.
      const inside = setup(
        [],
        bucketWith(current, {
          doc: previous,
          acceptUntil: "2026-11-30T00:00:00Z",
        }),
      );
      expect((await inside.send(report)).status).toBe(200);
      const expired = setup(
        [],
        bucketWith(current, {
          doc: previous,
          acceptUntil: "2026-11-23T00:00:00Z",
        }),
      );
      expect((await expired.send(report)).status).toBe(400);
      expect(stored(expired.db)).toEqual([]);
    });

    describe("claims under a release's tags", () => {
      const guard = seedArtwork.find((a) => a.id === "npc-fantasy-guard-03")!;
      const mood = BUNDLED_ARTWORK_VOCABULARY.entries.find(
        (e) => e.facets.includes("mood") && !guard.moodCues.includes(e.word),
      )!.word;
      async function retagged() {
        const { document, issues } = await buildArtworkRelease({
          bundled: BUNDLED_ARTWORK_VOCABULARY,
          words: [],
          tags: [
            {
              assetId: guard.id,
              version: guard.version,
              tags: { ...guard, moodCues: [...guard.moodCues, mood] },
            },
          ],
          seed: seedArtwork,
          release: 1,
        });
        expect(issues).toEqual([]);
        return document;
      }
      const claim = {
        ...produced,
        type: "npc",
        knownCues: ["guard", mood],
        demographicCues: [],
        matchedGenre: "fantasy",
        matchedAssetId: guard.id,
        resolutionStatus: "catalogue-match",
        outcome: "exact",
        gap: "none",
        candidateQuality: "exact",
        selectionSource: "catalogue",
        selectedAssetType: "npc",
      };

      it("accepts an exact claim that is only true under the release's tags", async () => {
        const doc = await retagged();
        const { send, db } = setup([], bucketWith(doc));
        expect(
          (await send({ ...claim, vocabularyVersion: doc.fingerprint })).status,
        ).toBe(200);
        expect(stored(db)).toHaveLength(1);
      });

      it("accepts a feature word as a known cue, only under the release that has it", async () => {
        const { document } = await buildArtworkRelease({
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
          tags: [
            {
              assetId: guard.id,
              version: guard.version,
              tags: { ...guard, featureCues: ["scarred"] },
            },
          ],
          seed: seedArtwork,
          release: 1,
        });
        const { send, db } = setup([], bucketWith(document));
        const report = { ...claim, knownCues: ["guard", "scarred"] };
        expect(
          (await send({ ...report, vocabularyVersion: document.fingerprint }))
            .status,
        ).toBe(200);
        expect((await send(report)).status).toBe(400);
        expect(stored(db)).toHaveLength(1);
      });

      it("rejects the same claim when no vocabulary is named", async () => {
        const doc = await retagged();
        const { send, db } = setup([], bucketWith(doc));
        expect((await send(claim)).status).toBe(400);
        expect(stored(db)).toEqual([]);
      });
    });

    it("accepts three releases published inside a week and rejects an expired one", async () => {
      const [a, b, c] = [
        await remoteDoc("gnoll"),
        await remoteDoc("kobold"),
        await remoteDoc("xenomorph"),
      ];
      const entry = (doc: ArtworkVocabularyDocument, acceptUntil: string) => ({
        fingerprint: doc.fingerprint,
        acceptUntil,
      });
      const bucket = (untilA: string) => {
        const files: Record<string, unknown> = {
          "artwork-vocabulary/active-staging.json": {
            fingerprint: c.fingerprint,
            recent: [entry(b, "2026-11-30T00:00:00Z"), entry(a, untilA)],
          },
        };
        for (const doc of [a, b, c])
          files[`artwork-vocabulary/snapshots/${doc.fingerprint}.json`] = doc;
        return {
          get: async (key: string) =>
            key in files
              ? { text: async () => JSON.stringify(files[key]) }
              : null,
        };
      };
      const inside = setup([], bucket("2026-11-29T00:00:00Z"));
      for (const [doc, word] of [
        [a, "gnoll"],
        [b, "kobold"],
        [c, "xenomorph"],
      ] as const)
        expect(
          (
            await inside.send({
              ...npc(word),
              vocabularyVersion: doc.fingerprint,
            })
          ).status,
        ).toBe(200);
      const expired = setup([], bucket("2026-11-23T00:00:00Z"));
      expect(
        (
          await expired.send({
            ...npc("gnoll"),
            vocabularyVersion: a.fingerprint,
          })
        ).status,
      ).toBe(400);
    });

    it("never lets a remote word through a report that names no vocabulary", async () => {
      const doc = await remoteDoc();
      const { send, db } = setup([], bucketWith(doc));
      expect((await send(npc("kobold"))).status).toBe(400);
      // Nor a word outside the document it does name.
      expect(
        (
          await send({
            ...npc("sensitive"),
            vocabularyVersion: doc.fingerprint,
          })
        ).status,
      ).toBe(400);
      expect(stored(db)).toEqual([]);
    });
  });
  describe("release pairs", () => {
    const released = {
      matcherVersion: ARTWORK_MATCHER_VERSION - 2,
      catalogueVersion: "b".repeat(64),
    };
    const rows = (db: ReturnType<typeof createD1>) =>
      db.sqlite
        .prepare("select count(*) as n from artwork_cue_demand_v4")
        .get();
    it("accepts the current pair", async () => {
      const { send } = setup([]);
      expect((await send(produced)).status).toBe(200);
    });
    it("accepts a released production pair and keeps its own versions", async () => {
      const { send, db } = setup([released]);
      const report = { ...produced, ...released };
      expect((await send(report)).status).toBe(200);
      expect(
        db.sqlite
          .prepare(
            "select matcher_version as m, catalogue_version as c from artwork_cue_demand_v4",
          )
          .get(),
      ).toEqual({ m: released.matcherVersion, c: released.catalogueVersion });
    });
    it("accepts the pair recorded for production by default", async () => {
      const { send } = setup();
      const [recorded] = RELEASED_DEMAND_VERSIONS;
      expect((await send({ ...produced, ...recorded })).status).toBe(200);
    });
    it("rejects an unknown matcher or catalogue and a mixed-up pair", async () => {
      const { send, db } = setup([released]);
      for (const change of [
        { matcherVersion: ARTWORK_MATCHER_VERSION + 1 },
        { catalogueVersion: "f".repeat(64) },
        { matcherVersion: released.matcherVersion },
        { catalogueVersion: released.catalogueVersion },
      ])
        expect((await send({ ...produced, ...change })).status).toBe(400);
      expect(rows(db)).toEqual({ n: 0 });
    });

    it("admits #5924 full-catalogue releases across accepted matcher versions and resolves them on GET", async () => {
      const studioId = "npc-fantasy-rogue-99";
      const baseNpc = structuredClone(
        seedArtwork.find((a) => a.type === "npc")!,
      );
      const studioNpc = {
        ...baseNpc,
        id: studioId,
        primaryCues: ["kobold", "rogue"],
        demographicCues: [],
      };
      const { document: fullDoc } = await buildArtworkRelease({
        bundled: BUNDLED_ARTWORK_VOCABULARY,
        words: [
          {
            word: "kobold",
            facets: ["ancestry"],
            synonyms: [],
            status: "active",
            origin: "admin",
            seq: 1,
          },
        ],
        tags: [],
        seed: seedArtwork,
        catalogue: [baseNpc, studioNpc],
        release: 1,
      });
      const files: Record<string, unknown> = {
        "artwork-vocabulary/active-staging.json": {
          fingerprint: fullDoc.fingerprint,
          recent: [],
        },
        [`artwork-vocabulary/snapshots/${fullDoc.fingerprint}.json`]: fullDoc,
      };
      const bucket = {
        get: async (key: string) =>
          key in files
            ? { text: async () => JSON.stringify(files[key]) }
            : null,
      };
      const { send, query, env: demandEnv } = setup([released], bucket);
      const claim = {
        ...produced,
        type: "npc",
        genre: "fantasy",
        requestedGenre: "fantasy",
        matchedGenre: "fantasy",
        knownCues: ["kobold", "rogue"],
        matchedAssetId: studioId,
        resolutionStatus: "catalogue-match",
        outcome: "exact",
        gap: "none",
        candidateQuality: "exact",
        selectionSource: "catalogue",
        selectedAssetType: "npc",
        vocabularyVersion: fullDoc.fingerprint,
        catalogueVersion: fullDoc.fingerprint,
      };
      // Current matcher + released production matcher are both accepted with release.fingerprint.
      expect((await send(claim)).status).toBe(200);
      expect(
        (await send({ ...claim, matcherVersion: released.matcherVersion }))
          .status,
      ).toBe(200);
      // Bundled seedHash as catalogueVersion is rejected for a #5924 full-catalogue release.
      expect(
        (await send({ ...claim, catalogueVersion: produced.catalogueVersion }))
          .status,
      ).toBe(400);
      // Unknown matcher version is rejected.
      expect(
        (await send({ ...claim, matcherVersion: ARTWORK_MATCHER_VERSION + 99 }))
          .status,
      ).toBe(400);
      // Assets removed/absent from fullDoc.catalogue are rejected.
      expect(
        (await send({ ...claim, matchedAssetId: seedArtwork[0]!.id })).status,
      ).toBe(400);

      // GET resolves historical vocabulary/catalogue snapshots so studioId stays verifiable.
      const listed = await (await query("status=all")).json();
      expect(listed.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            matchedAssetId: studioId,
            catalogueVersion: fullDoc.fingerprint,
          }),
        ]),
      );

      // If the snapshot is gone from R2 in a fresh isolate, GET redacts the asset ID instead of trusting unverified IDs.
      const redactedResponse = await handleArtworkDemandGet(
        new Request(
          "https://oracle-proxy.test/api/artwork-demand/v4?status=all",
          { headers: { Origin: origin } },
        ),
        {
          ...demandEnv,
          BUCKET: { get: async () => null },
        } as unknown as Env,
      );
      const redacted = await redactedResponse.json();
      expect(redacted.items[0]).toMatchObject({
        matchedAssetId: null,
        resolutionStatus: "catalogue-match",
      });
    });
  });
  it("reconciles raw counts before limits and keeps v3 readers isolated", async () => {
    const { db, send, query } = setup();
    expect((await post(db, classified, 3))?.status).toBe(200);
    expect((await post(db, produced, 3))?.status).toBe(400);
    expect(await (await send(produced)).json()).toMatchObject({
      ok: true,
      protocolVersion: 4,
    });
    await send({ ...produced, knownCues: [...produced.knownCues].reverse() });
    await send(encounter);
    const delivery = {
      ...encounter,
      matchedAssetId: "loc-fantasy-forest-01",
      matchedGenre: "fantasy",
      knownCues: ["forest"],
      resolutionStatus: "catalogue-match",
      selectionSource: "catalogue",
      selectedAssetType: "location",
      outcome: "fallback",
      displayStatus: "loaded",
    };
    expect((await send(delivery)).status).toBe(200);
    const data = await (await query("limit=1")).json();
    const loads = await (await query("displayStatus=loaded")).json();
    expect(loads.totals).toMatchObject({ encountered: 0, delivered: 1 });
    expect(data).toMatchObject({
      protocolVersion: 4,
      // The default filter leaves delivery rows out before totals are taken.
      totals: {
        generated: 2,
        encountered: 1,
        unknown: 1,
        attributed: 3,
        delivered: 0,
      },
      items: [
        {
          origin: "public-generator",
          observationCount: 2,
          effectiveQuality: "missing",
        },
      ],
    });
    expect(await (await query("origin=unknown")).json()).toMatchObject({
      items: [
        {
          origin: null,
          signalKind: null,
          requestedGenre: null,
          effectiveQuality: "excluded",
        },
      ],
    });
    expect(
      await (
        await query(
          "signalKind=generated&requestedGenre=fantasy&matchedGenre=unknown&source=versioned",
        )
      ).json(),
    ).toMatchObject({ items: [{ hitCount: 2 }] });
    expect(
      await (
        await query(
          "origin=adventure&matchedGenre=fantasy&displayStatus=loaded",
        )
      ).json(),
    ).toMatchObject({ items: [{ effectiveQuality: "excluded", hitCount: 1 }] });
    expect(await (await get(db, "status=all")).json()).toMatchObject({
      items: [{ hitCount: 1 }],
    });
  });
  it("rejects invalid tuples and filters without echoing or persisting sensitive input", async () => {
    const { send, query, db } = setup();
    for (const change of [
      { origin: "adventure" },
      { signalKind: "exported" },
      { requestedGenre: null },
      { requestedGenre: "western" },
      { matchedGenre: "fantasy" },
      { origin: "sensitive" },
      { name: "sensitive" },
      { knownCues: ["sensitive"] },
      { matchedAssetId: "sensitive" },
      { matcherVersion: 999 },
      { catalogueVersion: "f".repeat(64) },
      { displayStatus: "loaded" },
    ]) {
      const response = await send({ ...produced, ...change });
      expect(response.status).toBe(400);
      expect(await response.text()).not.toContain("sensitive");
    }
    for (const q of [
      "origin=abc",
      "signalKind=saved",
      "matchedGenre=xxx",
      "requestedGenre=xxx",
      "origin=adventure&signalKind=generated",
      "limit=-1",
      "origin=unknown&origin=adventure",
      "name=secret",
    ])
      expect((await query(q)).status).toBe(400);
    expect((await send([produced])).status).toBe(400);
    expect((await send(" ".repeat(8193))).status).toBe(413);
    expect(
      db.sqlite
        .prepare("select count(*) as n from artwork_cue_demand_v4")
        .get(),
    ).toEqual({ n: 0 });
  });
  it("separates direct and broader requests for the same city", async () => {
    const { send, query } = setup();
    const city = {
      ...produced,
      genre: "science-fiction",
      matchedGenre: "science-fiction",
      matchedAssetId: "loc-scifi-city-01",
      knownCues: ["city"],
      selectionSource: "catalogue",
      selectedAssetType: "location",
      outcome: "exact",
      candidateQuality: "exact",
      gap: "none",
      resolutionStatus: "catalogue-match",
    };
    // A themed request is classified under its own genre; a sci-fi stand-in is partial.
    for (const [requestedGenre, effectiveQuality, outcome] of [
      ["cyberpunk", "partial", "partial"],
      ["science-fiction", "exact", "exact"],
    ]) {
      const row = {
        ...city,
        genre: requestedGenre,
        requestedGenre,
        outcome,
        candidateQuality: outcome,
        knownCues: ["city"],
      };
      expect((await send(row)).status).toBe(200);
      expect(
        await (await query("requestedGenre=" + requestedGenre)).json(),
      ).toMatchObject({
        items: [
          {
            outcome,
            effectiveQuality,
            requestedGenre,
            matchedGenre: "science-fiction",
            observationCount: 1,
          },
        ],
      });
    }
    expect(await (await query()).json()).toMatchObject({
      totals: { generated: 2 },
    });
  });
  it("records demand under a themed genre and rejects an unknown one", async () => {
    const { send, query } = setup();
    for (const genre of ["steampunk", "pirate", "mecha"]) {
      expect(
        (await send({ ...produced, genre, requestedGenre: genre })).status,
      ).toBe(200);
    }
    const response = await query("requestedGenre=steampunk");
    expect(await response.json()).toMatchObject({
      items: [{ genre: "steampunk", requestedGenre: "steampunk" }],
    });
    expect(
      (
        await send({
          ...produced,
          genre: "grimdark",
          requestedGenre: "grimdark",
        })
      ).status,
    ).toBe(400);
  });
  it("includes staging runs and separates their server-assigned environment", async () => {
    const { send, query } = setup();
    for (const from of [
      origin,
      "https://codexcryptica.com",
      "https://staging.codex-cryptica.pages.dev",
    ])
      expect((await send(produced, from)).status).toBe(200);
    expect(await (await query()).json()).toMatchObject({
      totals: { generated: 3 },
      items: [
        { environment: "staging", hitCount: 2 },
        { environment: "production", hitCount: 1 },
      ],
    });
    expect(await (await query("environment=staging")).json()).toMatchObject({
      totals: { generated: 2 },
    });
  });
  it("fails closed on environment, rollout and limiter failures", async () => {
    const { env, send } = setup();
    expect(
      (await send(encounter, "https://preview.codex-cryptica.pages.dev"))
        .status,
    ).toBe(403);
    expect((await send(encounter, "http://localhost:5173")).status).toBe(403);
    expect(
      (await send({ ...produced, environment: "production" })).status,
    ).toBe(400);
    env.PUBLISH_WRITE_RATE_LIMITER = {
      limit: async () => ({ success: false }),
    };
    expect((await send(encounter)).status).toBe(429);
    env.PUBLISH_WRITE_RATE_LIMITER = {
      limit: async () => {
        throw Error("offline");
      },
    };
    expect((await send(encounter)).status).toBe(503);
    delete env.PUBLISH_WRITE_RATE_LIMITER;
    expect(await (await send(encounter)).json()).toMatchObject({
      protocolVersion: 4,
      retryable: true,
    });
  });

  describe("identity demand v4 persistence and privacy", () => {
    function setupIdentity() {
      const db = createD1();
      db.sqlite.exec(migration("0005_artwork_demand_origin.sql"));
      db.sqlite.exec(migration("0006_artwork_candidate_words.sql"));
      db.sqlite.exec(migration("0007_artwork_demand_vocabulary.sql"));
      db.sqlite.exec(migration("0011_artwork_candidate_source.sql"));
      db.sqlite.exec(migration("0012_artwork_identity_demand.sql"));
      const batchDb: D1DatabaseLike & { sqlite: DatabaseSync } = {
        sqlite: db.sqlite,
        prepare(query) {
          const stmt = db.sqlite.prepare(query);
          return {
            bind(...values) {
              const exec = () => {
                stmt.run(...(values as SQLInputValue[]));
                return { success: true };
              };
              return {
                exec,
                async run() {
                  return exec();
                },
                async all<T>() {
                  return {
                    results: stmt.all(...(values as SQLInputValue[])) as T[],
                  };
                },
              } as unknown as ReturnType<D1DatabaseLike["prepare"]> extends {
                bind(...args: unknown[]): infer R;
              }
                ? R
                : never;
            },
          };
        },
        async batch(statements) {
          db.sqlite.exec("BEGIN");
          try {
            const results = statements.map((statement) =>
              (statement as unknown as { exec: () => unknown }).exec(),
            );
            db.sqlite.exec("COMMIT");
            return results;
          } catch (error) {
            db.sqlite.exec("ROLLBACK");
            throw error;
          }
        },
      };
      const env: Env = {
        GEMINI_API_KEY: "test",
        ANSWER_AGGREGATES: batchDb,
        PUBLISH_WRITE_RATE_LIMITER: {
          limit: vi.fn(async () => ({ success: true })),
        },
      };
      let currentNow = "2026-12-10T08:00:00.000Z";
      const send = async (body: unknown, from = origin) =>
        (await handleArtworkDemandRoute(
          new Request("https://worker.test" + path, {
            method: "POST",
            headers: { Origin: from },
            body: JSON.stringify(body),
          }),
          env,
          path,
          { now: () => currentNow },
        ))!;
      const query = async (filter = "") =>
        (await handleArtworkDemandRoute(
          new Request("https://worker.test" + path + "?" + filter),
          env,
          path,
        ))!;
      return {
        db: batchDb,
        env,
        send,
        query,
        setNow: (iso: string) => {
          currentNow = iso;
        },
      };
    }

    const baseNpc = {
      ...produced,
      type: "npc",
      knownCues: ["guard", "human"],
      demographicCues: ["adult", "female"],
    };

    const sampleIdentity = {
      version: 1 as const,
      nationality: {
        status: "explicit" as const,
        values: ["korean", "filipino"],
      },
      culturalHeritage: { status: "ambiguous" as const, values: [] },
      complexion: { status: "explicit" as const, value: "olive" },
      hairColour: { status: "unspecified" as const, values: [] },
      hairTexture: { status: "contradictory" as const, value: null },
    };

    it("keeps artwork_cue_demand_v4 signature identical and persists identity rows and coverage atomically", async () => {
      const { db, send, query } = setupIdentity();
      // 1. Report without npcIdentity.
      expect((await send(baseNpc)).status).toBe(200);
      // 2. Report identical baseNpc WITH npcIdentity: must increment the same v4 signature row.
      expect(
        (await send({ ...baseNpc, npcIdentity: sampleIdentity })).status,
      ).toBe(200);

      const v4Rows = db.sqlite
        .prepare("SELECT signature, hit_count FROM artwork_cue_demand_v4")
        .all() as Array<{ signature: string; hit_count: number }>;
      expect(v4Rows).toHaveLength(1);
      expect(v4Rows[0]!.hit_count).toBe(2);

      // Unspecified hairColour is omitted from artwork_identity_demand; multi-value nationality produces 2 canonical rows.
      const identityRows = db.sqlite
        .prepare(
          "SELECT day, environment, requested_genre, role_cue, outcome_bucket, facet, resolution, value, hit_count FROM artwork_identity_demand ORDER BY facet, resolution, value",
        )
        .all();
      expect(identityRows).toEqual([
        {
          day: "2026-12-10",
          environment: "staging",
          requested_genre: "fantasy",
          role_cue: "guard",
          outcome_bucket: "missing",
          facet: "complexion",
          resolution: "explicit",
          value: "olive",
          hit_count: 1,
        },
        {
          day: "2026-12-10",
          environment: "staging",
          requested_genre: "fantasy",
          role_cue: "guard",
          outcome_bucket: "missing",
          facet: "culturalHeritage",
          resolution: "ambiguous",
          value: "",
          hit_count: 1,
        },
        {
          day: "2026-12-10",
          environment: "staging",
          requested_genre: "fantasy",
          role_cue: "guard",
          outcome_bucket: "missing",
          facet: "hairTexture",
          resolution: "contradictory",
          value: "",
          hit_count: 1,
        },
        {
          day: "2026-12-10",
          environment: "staging",
          requested_genre: "fantasy",
          role_cue: "guard",
          outcome_bucket: "missing",
          facet: "nationality",
          resolution: "explicit",
          value: "filipino",
          hit_count: 1,
        },
        {
          day: "2026-12-10",
          environment: "staging",
          requested_genre: "fantasy",
          role_cue: "guard",
          outcome_bucket: "missing",
          facet: "nationality",
          resolution: "explicit",
          value: "korean",
          hit_count: 1,
        },
      ]);

      const coverageRows = db.sqlite
        .prepare("SELECT status, hit_count FROM artwork_identity_coverage")
        .all();
      expect(coverageRows).toEqual([{ status: "explicit", hit_count: 1 }]);

      // Public GET exposes zero identity fields and rejects identity query filters.
      const publicBody = await (await query()).text();
      expect(publicBody).not.toMatch(
        /filipino|korean|olive|identityDemand|npcIdentity/i,
      );
      expect((await query("facet=nationality")).status).toBe(400);
    });

    it("rejects unknown terms, ineligible origins/types, and malformed npcIdentity with 400 without writing demand or candidates", async () => {
      const { db, send } = setupIdentity();
      for (const badPayload of [
        {
          ...baseNpc,
          npcIdentity: {
            ...sampleIdentity,
            nationality: { status: "explicit", values: ["vulcan"] },
          },
        },
        {
          ...baseNpc,
          npcIdentity: {
            ...sampleIdentity,
            culturalHeritage: { status: "explicit", values: ["elf"] },
          },
        },
        {
          ...baseNpc,
          origin: "adventure",
          signalKind: "encountered",
          requestedGenre: null,
          npcIdentity: sampleIdentity,
        },
        {
          ...produced,
          type: "location",
          knownCues: ["tavern"],
          npcIdentity: sampleIdentity,
        },
        {
          ...baseNpc,
          matchedAssetId: "npc-fantasy-guard-01",
          matchedGenre: "fantasy",
          resolutionStatus: "catalogue-match",
          selectionSource: "catalogue",
          selectedAssetType: "npc",
          outcome: "exact",
          gap: "none",
          candidateQuality: "exact",
          displayStatus: "loaded",
          npcIdentity: sampleIdentity,
        },
      ]) {
        const res = await send(badPayload);
        expect(res.status).toBe(400);
      }

      expect(
        db.sqlite.prepare("SELECT * FROM artwork_cue_demand_v4").all(),
      ).toEqual([]);
      expect(
        db.sqlite.prepare("SELECT * FROM artwork_identity_demand").all(),
      ).toEqual([]);
      expect(
        db.sqlite.prepare("SELECT * FROM artwork_identity_coverage").all(),
      ).toEqual([]);
      expect(
        db.sqlite.prepare("SELECT * FROM artwork_candidate_words").all(),
      ).toEqual([]);
    });

    it("rolls back v4 write when atomic batch fails on identity tables", async () => {
      const { db, send } = setupIdentity();
      // Drop artwork_identity_coverage to force batch failure after v4 statement runs.
      db.sqlite.exec("DROP TABLE artwork_identity_coverage");
      const res = await send({ ...baseNpc, npcIdentity: sampleIdentity });
      expect(res.status).toBe(500);
      expect(
        db.sqlite.prepare("SELECT * FROM artwork_cue_demand_v4").all(),
      ).toEqual([]);
      expect(
        db.sqlite.prepare("SELECT * FROM artwork_identity_demand").all(),
      ).toEqual([]);
    });
  });
});
