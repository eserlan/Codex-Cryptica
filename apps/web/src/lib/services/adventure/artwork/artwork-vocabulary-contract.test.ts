import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FROZEN_SEED_FINGERPRINT,
  seedArtwork,
} from "@codex/adventure-artwork-engine/seed";
import { collectArtworkDemandPayloads } from "@codex/adventure-artwork-engine";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  buildArtworkRelease,
  computeArtworkVocabularyFingerprint,
  effectiveArtworkAssets,
  fitsCatalogue,
  resetActiveArtworkVocabulary,
  type ArtworkVocabularyDocument,
} from "@codex/adventure-artwork-engine/vocabulary";
import {
  ARTWORK_MATCHER_VERSION,
  attributeDemand,
  readyArtworkCatalogue,
  type ReleasedDemandVersion,
} from "@codex/adventure-artwork-engine/demand";
import {
  buildArtworkBacklog,
  replayArtworkDemand,
} from "@codex/adventure-artwork-engine/curation";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import { ArtworkCurationService } from "#lib/services/admin/artwork-curation.js";
import {
  ArtworkVocabularyService,
  rowVocabularyVersions,
} from "#lib/services/admin/artwork-vocabulary.js";
import { assessArtworkSummary } from "./artwork-cue-assessment";
import type { ArtworkCueIndicator } from "./artwork-cue-summary";
import { ArtworkDemandReporter } from "./artwork-demand-reporter";
import {
  ArtworkVocabularyLoader,
  DEFAULT_CACHE_MAX_AGE_MS,
} from "./artwork-vocabulary-loader";
import { ArtworkCatalogueService } from "./catalogue-service";
import { importSeedArtworkToSqlite } from "../../../../../../../scripts/artwork-seed-to-d1";
import { handleAdminRoutes } from "../../../../../../workers/oracle-proxy/src/admin-routes";
import { handleArtworkDemandRoute } from "../../../../../../workers/oracle-proxy/src/artwork-demand";
import { handleArtworkVocabularyRoute } from "../../../../../../workers/oracle-proxy/src/artwork-vocabulary";
import { handleCorsPreflight } from "../../../../../../workers/oracle-proxy/src/cors";
import type { Env } from "../../../../../../workers/oracle-proxy/src/env";
import { Bucket } from "../../../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";
import type { D1DatabaseLike } from "../../../../../../workers/oracle-proxy/src/answer-aggregates";

const ORIGIN = "https://staging.codexcryptica.com";
const PROXY_URL = "https://proxy.test";
const CACHE_KEY = "codex-artwork-vocabulary:staging";

const migration = (name: string) =>
  readFileSync(
    new URL(
      `../../../../../../workers/oracle-proxy/migrations/${name}`,
      import.meta.url,
    ),
    "utf8",
  );

const databases: DatabaseSync[] = [];
afterEach(() => {
  resetActiveArtworkVocabulary();
  vi.restoreAllMocks();
  for (const db of databases.splice(0)) db.close();
});

function createD1(): D1DatabaseLike & {
  sqlite: DatabaseSync;
  batch: (statements: { exec: () => unknown }[]) => Promise<unknown[]>;
} {
  const sqlite = new DatabaseSync(":memory:");
  databases.push(sqlite);
  for (const file of [
    "0002_artwork_cue_demand.sql",
    "0003_artwork_demand_versions.sql",
    "0004_artwork_demand_outcomes.sql",
    "0005_artwork_demand_origin.sql",
    "0006_artwork_candidate_words.sql",
    "0007_artwork_demand_vocabulary.sql",
    "0008_artwork_vocabulary_admin.sql",
    "0009_artwork_catalogue_assets.sql",
    "0010_artwork_catalogue_source.sql",
    "0011_artwork_candidate_source.sql",
  ]) {
    sqlite.exec(migration(file));
  }
  return {
    sqlite,
    prepare(query) {
      const stmt = sqlite.prepare(query);
      return {
        bind(...values) {
          const exec = () => {
            const result = stmt.run(...(values as SQLInputValue[]));
            return { success: true, meta: { changes: Number(result.changes) } };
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
          };
        },
      };
    },
    async batch(statements: { exec: () => unknown }[]) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.exec());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: StorageLike & { data: Map<string, string> } = {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
  return storage;
}

function createWorkerHarness(
  now: () => number,
  releasedVersions: ReleasedDemandVersion[] = [],
) {
  const bucket = new Bucket();
  const db = createD1();
  const env = {
    GEMINI_API_KEY: "test",
    CLOUD_BACKUP_ADMIN_TOKEN: "admin-secret",
    BUCKET: bucket,
    ANSWER_AGGREGATES: db,
    PUBLISH_WRITE_RATE_LIMITER: {
      limit: async () => ({ success: true }),
    },
  } as unknown as Env;

  const responses: { url: string; status: number }[] = [];
  const fetchFn: typeof fetch = (async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => {
    const url = typeof input === "string" ? input : input.toString();
    const parsed = new URL(url);
    const headers = new Headers(init?.headers);
    if (!headers.has("Authorization")) headers.set("Origin", ORIGIN);

    if (headers.has("If-None-Match")) {
      const preflight = handleCorsPreflight(
        new Request(url, {
          method: "OPTIONS",
          headers: {
            Origin: ORIGIN,
            "Access-Control-Request-Method": init?.method ?? "GET",
            "Access-Control-Request-Headers": "If-None-Match",
          },
        }),
        env,
      );
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("Access-Control-Allow-Headers")).toContain(
        "If-None-Match",
      );
    }

    const request = new Request(url, { ...init, headers });
    const response =
      (await handleAdminRoutes(request, env as never, parsed.pathname)) ??
      (await handleArtworkVocabularyRoute(request, env, parsed.pathname)) ??
      (await handleArtworkDemandRoute(request, env, parsed.pathname, {
        now: () => new Date(now()).toISOString(),
        releasedVersions,
      })) ??
      new Response("Not found", { status: 404 });
    responses.push({ url: parsed.pathname, status: response.status });
    return response;
  }) as typeof fetch;

  return { bucket, db, env, fetchFn, responses };
}

async function putRelease(
  bucket: Bucket,
  document: ArtworkVocabularyDocument,
  recent: { fingerprint: string; acceptUntil: string }[] = [],
) {
  await bucket.put(
    `artwork-vocabulary/snapshots/${document.fingerprint}.json`,
    JSON.stringify(document),
  );
  await bucket.put(
    "artwork-vocabulary/active-staging.json",
    JSON.stringify({ fingerprint: document.fingerprint, recent }),
  );
}

async function makeRelease(
  word: string,
  seq = 1,
): Promise<ArtworkVocabularyDocument> {
  const guard = seedArtwork.find(
    (asset) => asset.id === "npc-fantasy-guard-03",
  )!;
  const { document, issues } = await buildArtworkRelease({
    bundled: BUNDLED_ARTWORK_VOCABULARY,
    words: [
      {
        word,
        facets: ["feature"],
        synonyms: [],
        status: "active",
        origin: "admin",
        seq,
      },
    ],
    tags: [
      {
        assetId: guard.id,
        version: guard.version,
        tags: { ...guard, featureCues: [word] },
      },
    ],
    seed: seedArtwork,
    release: seq,
  });
  expect(issues).toEqual([]);
  return document;
}

function makeClient(
  fetchFn: typeof fetch,
  storage: StorageLike,
  now: () => number,
) {
  const loader = new ArtworkVocabularyLoader({
    fetchFn,
    storage,
    url: () => PROXY_URL,
    envName: () => "staging",
    timeoutMs: 500,
    now,
  });
  const catalogue = new ArtworkCatalogueService(async () => {
    const { vocabulary } = await loader.resolve({
      validate: (candidate) => fitsCatalogue(seedArtwork, candidate),
    });
    return vocabulary.catalogue !== null
      ? {
          assets: effectiveArtworkAssets(seedArtwork, vocabulary),
          catalogueVersion: vocabulary.fingerprint,
        }
      : {
          assets: effectiveArtworkAssets(seedArtwork, vocabulary),
          fingerprintAssets: seedArtwork,
        };
  });
  const reporter = new ArtworkDemandReporter({
    fetchFn: (input, init) => fetchFn(input, init),
    resolveProxyUrl: () => PROXY_URL,
    isOnline: () => true,
    isEnabled: () => true,
    now,
  });
  return { loader, catalogue, reporter };
}

function sampleSummary(includeKnownPlace = true): ArtworkCueIndicator {
  return {
    genre: "fantasy",
    place: {
      name: "Twelve-Reed Court",
      cues: includeKnownPlace
        ? ["coast", "exterior", "ominous", "day"]
        : ["coast"],
      unmappedCues: [],
      match: null,
    },
    npcs: [
      {
        name: "Ivenna Surr",
        cues: ["human", "scholar"],
        unmappedCues: [],
        demographicCues: ["female"],
        match: "npc-fantasy-scholar-01",
      },
    ],
  };
}

async function runDemandCycle(
  client: ReturnType<typeof makeClient>,
  sessionId: string,
) {
  const assets = (await client.catalogue.get())!;
  const readiness = (await client.catalogue.readiness())!;
  const assessed = assessArtworkSummary(
    sampleSummary(),
    "fantasy",
    assets,
    true,
  );
  client.reporter.reportFromSummary(assessed, sessionId, readiness);
  await vi.waitFor(() => {
    const counts = client.reporter.deliveryCounts;
    expect(counts.pending).toBe(0);
    expect(counts.acknowledged).toBeGreaterThan(0);
  });
  expect(client.reporter.deliveryCounts.rejected).toBe(0);
  return readiness;
}

describe("artwork vocabulary loader + worker + demand cross-layer contract", () => {
  it("loads a remote release, refreshes fresh caches via 304, and records demand without 400 drops", async () => {
    let clock = 1_700_000_000_000;
    const { bucket, db, fetchFn, responses } = createWorkerHarness(() => clock);
    const release = await makeRelease("scarred", 1);
    await putRelease(bucket, release);

    const storage = memoryStorage();

    // Load 1: uncached -> 200 with ETag exposed -> remote active -> v4 POST 200
    const first = makeClient(fetchFn, storage, () => clock);
    const firstReady = await runDemandCycle(first, "session-1");
    expect(firstReady.status === "ready" && firstReady.vocabularyVersion).toBe(
      release.fingerprint,
    );
    expect(responses[0]).toEqual({
      url: "/api/artwork-vocabulary",
      status: 200,
    });

    // Load 2 (within 24h): fresh cache activates immediately and background 304 refreshes fetchedAt
    clock += 60_000;
    resetActiveArtworkVocabulary();
    const second = makeClient(fetchFn, storage, () => clock);
    const secondReady = await runDemandCycle(second, "session-2");
    expect(
      secondReady.status === "ready" && secondReady.vocabularyVersion,
    ).toBe(release.fingerprint);
    await vi.waitFor(() => {
      expect(
        responses.some(
          (entry) =>
            entry.url === "/api/artwork-vocabulary" && entry.status === 304,
        ),
      ).toBe(true);
      expect(JSON.parse(storage.data.get(CACHE_KEY)!).fetchedAt).toBe(clock);
    });

    const rows = db.sqlite
      .prepare(
        "select vocabulary_version, matcher_version from artwork_cue_demand_v4",
      )
      .all() as {
      vocabulary_version: string | null;
      matcher_version: number;
    }[];
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(
      rows.every((row) => row.matcher_version === ARTWORK_MATCHER_VERSION),
    ).toBe(true);
    expect(
      rows.every((row) => row.vocabulary_version === release.fingerprint),
    ).toBe(true);
  });

  it("revalidates stale caches on rollback or incompatible releases without two-load staleness or 400 drops", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let clock = 1_700_000_000_000;
    const { bucket, db, fetchFn, responses } = createWorkerHarness(() => clock);
    const release = await makeRelease("scarred", 1);
    await putRelease(bucket, release);

    const storage = memoryStorage();
    await runDemandCycle(
      makeClient(fetchFn, storage, () => clock),
      "session-init",
    );

    // Simulate rollback to bundled without keeping the old release in `recent`,
    // and advance clock past 24h so the client cache is stale.
    await bucket.put(
      "artwork-vocabulary/active-staging.json",
      JSON.stringify({ bundled: true, recent: [] }),
    );
    clock += DEFAULT_CACHE_MAX_AGE_MS + 1;
    resetActiveArtworkVocabulary();

    const afterRollback = makeClient(fetchFn, storage, () => clock);
    const rollbackReady = await runDemandCycle(
      afterRollback,
      "session-rollback",
    );
    expect(
      rollbackReady.status === "ready"
        ? rollbackReady.vocabularyVersion
        : "bad",
    ).toBeUndefined();
    expect(storage.data.has(CACHE_KEY)).toBe(false);
    expect(
      responses.some(
        (entry) =>
          entry.url === "/api/artwork-vocabulary" && entry.status === 404,
      ),
    ).toBe(true);

    // Seed a legacy raw cache pointing at an incompatible release (feature on location)
    const incompatible = await makeRelease("weathered", 2);
    const location = seedArtwork.find((asset) => asset.type === "location")!;
    incompatible.assetTags = [
      {
        ...incompatible.assetTags[0]!,
        id: location.id,
        version: location.version,
      },
    ];
    incompatible.fingerprint =
      await computeArtworkVocabularyFingerprint(incompatible);
    await putRelease(bucket, incompatible);
    storage.setItem(CACHE_KEY, JSON.stringify(incompatible));
    resetActiveArtworkVocabulary();

    const afterIncompatible = makeClient(fetchFn, storage, () => clock);
    const incompatReady = await runDemandCycle(
      afterIncompatible,
      "session-incompat",
    );
    expect(
      incompatReady.status === "ready"
        ? incompatReady.vocabularyVersion
        : "bad",
    ).toBeUndefined();
    expect(storage.data.has(CACHE_KEY)).toBe(false);

    // Publish a new valid release and confirm a stale cache upgrades on the first load
    clock += 61_000;
    const replacement = await makeRelease("braided", 3);
    await putRelease(bucket, replacement);
    storage.setItem(
      CACHE_KEY,
      JSON.stringify({
        document: release,
        fetchedAt: clock - DEFAULT_CACHE_MAX_AGE_MS,
        etag: `"${release.fingerprint}"`,
      }),
    );
    resetActiveArtworkVocabulary();

    const upgraded = makeClient(fetchFn, storage, () => clock);
    const upgradedReady = await runDemandCycle(upgraded, "session-upgrade");
    expect(
      upgradedReady.status === "ready" && upgradedReady.vocabularyVersion,
    ).toBe(replacement.fingerprint);

    const demandStatuses = responses
      .filter((entry) => entry.url === "/api/artwork-demand/v4")
      .map((entry) => entry.status);
    expect(demandStatuses.length).toBeGreaterThanOrEqual(4);
    expect(demandStatuses.every((status) => status === 200)).toBe(true);

    const storedVersions = (
      db.sqlite
        .prepare(
          "select distinct vocabulary_version from artwork_cue_demand_v4",
        )
        .all() as { vocabulary_version: string | null }[]
    ).map((row) => row.vocabulary_version);
    expect(storedVersions).toContain(null);
    expect(storedVersions).toContain(release.fingerprint);
    expect(storedVersions).toContain(replacement.fingerprint);
    expect(warn).toHaveBeenCalled();
  });

  it("supports bundled, #5923 delta, and #5924 D1 full-catalogue eras end-to-end across SQLite D1 + R2", async () => {
    let clock = 1_700_000_000_000;
    const releasedVersions: ReleasedDemandVersion[] = [];
    const { bucket, db, fetchFn } = createWorkerHarness(
      () => clock,
      releasedVersions,
    );
    const adminVocab = new ArtworkVocabularyService(fetchFn, PROXY_URL);
    const adminCuration = new ArtworkCurationService(fetchFn, PROXY_URL);

    // Era 0 (bundled): demand uses FROZEN_SEED_FINGERPRINT with no vocabularyVersion.
    const bundledClient = makeClient(fetchFn, memoryStorage(), () => clock);
    const bundledReady = await runDemandCycle(bundledClient, "era0-bundled");
    expect(bundledReady.status).toBe("ready");
    if (bundledReady.status !== "ready") throw new Error("not ready");
    expect(bundledReady.catalogueVersion).toBe(FROZEN_SEED_FINGERPRINT);
    expect(bundledReady.vocabularyVersion).toBeUndefined();

    // Era 1 (pre-import #5923): seed_imported = 0, add a word & tag override, publish r1.
    const guard = seedArtwork.find(
      (asset) => asset.id === "npc-fantasy-guard-03",
    )!;
    await adminVocab.saveWord("admin-secret", "scarred", {
      facets: ["feature"],
      synonyms: [],
      reviewer: "Mira",
    });
    await adminVocab.saveTags("admin-secret", guard.id, {
      version: guard.version,
      reviewer: "Mira",
      primaryCues: [...guard.primaryCues],
      settingCues: [...guard.settingCues],
      moodCues: [...guard.moodCues],
      timeCues: [...guard.timeCues],
      demographicCues: [...(guard.demographicCues ?? [])],
      featureCues: ["scarred"],
      excludes: [...guard.excludes],
    });
    const pub1 = await adminVocab.publish("admin-secret", {
      environment: "staging",
      source: "draft",
      expectedPointer: null,
      reviewer: "Mira",
    });
    expect(pub1.release).toBe(1);
    const snap1 = JSON.parse(
      (await bucket.get(
        `artwork-vocabulary/snapshots/${pub1.fingerprint}.json`,
      ))!.body,
    ) as ArtworkVocabularyDocument;
    expect(snap1.catalogue).toBeUndefined();

    resetActiveArtworkVocabulary();
    const era1Client = makeClient(fetchFn, memoryStorage(), () => clock);
    const era1Ready = await runDemandCycle(era1Client, "era1-5923");
    if (era1Ready.status !== "ready") throw new Error("not ready");
    expect(era1Ready.catalogueVersion).toBe(FROZEN_SEED_FINGERPRINT);
    expect(era1Ready.vocabularyVersion).toBe(pub1.fingerprint);

    // Era 2: Import frozen seed into D1 (`seed_imported = 1`), edit/withdraw/remove, publish #5924 r2.
    const importResult = importSeedArtworkToSqlite(db.sqlite, seedArtwork, {
      at: new Date(clock).toISOString(),
      importedBy: "importer",
    });
    expect(importResult.inserted).toBe(seedArtwork.length);

    const draftAfterImport = await adminVocab.draft("admin-secret");
    expect(draftAfterImport.seedImported).toBe(true);
    expect(draftAfterImport.assets).toHaveLength(seedArtwork.length);

    const scholar = draftAfterImport.assets!.find(
      (row) => row.assetId === "npc-fantasy-scholar-01",
    )!;
    const removableSeed = draftAfterImport.assets!.find(
      (row) => row.assetId === "npc-fantasy-guard-02",
    )!;
    await expect(
      adminVocab.updateAsset(
        "admin-secret",
        { ...scholar.asset, alt: "Stale revision edit" },
        { reviewer: "Mira", expectedRevision: scholar.revision + 99 },
      ),
    ).rejects.toMatchObject({ status: 409 });

    const editedScholar = await adminVocab.updateAsset(
      "admin-secret",
      {
        ...scholar.asset,
        alt: "Edited scholar portrait in D1.",
        crop: { x: 0.2, y: 0.3 },
      },
      { reviewer: "Mira", expectedRevision: scholar.revision },
    );
    await adminVocab.withdrawAsset("admin-secret", scholar.assetId, {
      reviewer: "Mira",
      expectedRevision: editedScholar.revision!,
    });
    await adminVocab.removeAsset("admin-secret", removableSeed.assetId, {
      reviewer: "Mira",
      expectedRevision: removableSeed.revision,
    });

    // Re-running import must NOT resurrect the deleted seed asset.
    const repeatImport = importSeedArtworkToSqlite(db.sqlite, seedArtwork);
    expect(repeatImport.alreadyImported).toBe(true);
    expect(repeatImport.inserted).toBe(0);
    expect(
      (await adminVocab.draft("admin-secret")).assets!.some(
        (row) => row.assetId === removableSeed.assetId,
      ),
    ).toBe(false);

    const pub2 = await adminVocab.publish("admin-secret", {
      environment: "staging",
      source: "draft",
      expectedPointer: pub1.fingerprint,
      reviewer: "Mira",
    });
    expect(pub2.release).toBe(2);
    const snap2 = JSON.parse(
      (await bucket.get(
        `artwork-vocabulary/snapshots/${pub2.fingerprint}.json`,
      ))!.body,
    ) as ArtworkVocabularyDocument;
    expect(snap2.catalogue).toHaveLength(seedArtwork.length - 1);
    expect(snap2.assets).toBeUndefined();

    // Era 3: Client fetches #5924 release, caches offline, and Worker accepts both current and older released matcher.
    clock += 61_000;
    resetActiveArtworkVocabulary();
    const era2Storage = memoryStorage();
    const era2Client = makeClient(fetchFn, era2Storage, () => clock);
    const era2Ready = await runDemandCycle(era2Client, "era2-5924");
    if (era2Ready.status !== "ready") throw new Error("not ready");
    expect(era2Ready.catalogueVersion).toBe(pub2.fingerprint);
    expect(era2Ready.vocabularyVersion).toBe(pub2.fingerprint);
    const era2Assets = await era2Client.catalogue.get();
    expect(
      era2Assets?.find((asset) => asset.id === scholar.assetId)?.withdrawn,
    ).toBe(true);
    expect(era2Assets?.find((asset) => asset.id === scholar.assetId)?.alt).toBe(
      "Edited scholar portrait in D1.",
    );

    // Offline fresh cache serves the full-catalogue release with zero network traffic.
    resetActiveArtworkVocabulary();
    const offlineFetch = vi.fn(async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
    const offlineClient = makeClient(offlineFetch, era2Storage, () => clock);
    const offlineResolved = await offlineClient.loader.resolve({
      validate: (candidate) => fitsCatalogue(seedArtwork, candidate),
    });
    expect(offlineResolved.source).toBe("cached");
    expect(offlineResolved.vocabulary.catalogue).toHaveLength(
      seedArtwork.length - 1,
    );

    // Released older matcher version (e.g. prod build after a catalogue-only release) is admitted.
    releasedVersions.push({
      matcherVersion: ARTWORK_MATCHER_VERSION - 1,
      catalogueVersion: pub2.fingerprint!,
    });
    const guardAssessment = assessArtworkSummary(
      {
        genre: "fantasy",
        place: null,
        npcs: [
          {
            name: "Town Guard",
            cues: [...guard.primaryCues],
            unmappedCues: [],
            demographicCues: [...(guard.demographicCues ?? [])],
            match: guard.id,
          },
        ],
      },
      "fantasy",
      era2Assets!,
      true,
    );
    const guardBasePayload = collectArtworkDemandPayloads(
      guardAssessment,
      era2Ready,
    )[0]!;
    const guardOriginPayload = attributeDemand(
      guardBasePayload,
      era2Ready.publicAssets?.get(guard.id),
      {
        origin: "adventure",
        signalKind: "encountered",
        requestedGenre: "fantasy",
      },
    )!;
    const olderMatcherPost = await fetchFn(
      `${PROXY_URL}/api/artwork-demand/v4`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...guardOriginPayload,
          matcherVersion: ARTWORK_MATCHER_VERSION - 1,
        }),
      },
    );
    expect(olderMatcherPost.status).toBe(200);

    // Publish release 3 reinstating the scholar; older era-2 rows must still resolve against release 2.
    const postWithdrawRow = (
      await adminVocab.draft("admin-secret")
    ).assets!.find((row) => row.assetId === scholar.assetId)!;
    await adminVocab.reinstateAsset("admin-secret", scholar.assetId, {
      reviewer: "Mira",
      expectedRevision: postWithdrawRow.revision,
    });
    const pub3 = await adminVocab.publish("admin-secret", {
      environment: "staging",
      source: "draft",
      expectedPointer: pub2.fingerprint,
      reviewer: "Mira",
    });
    expect(pub3.release).toBe(3);

    const demand = await adminCuration.demand("admin-secret");
    expect(demand.items.length).toBeGreaterThanOrEqual(4);
    const vocabVersions = rowVocabularyVersions(demand.items);
    expect(vocabVersions).toContain(pub1.fingerprint);
    expect(vocabVersions).toContain(pub2.fingerprint);

    const vocabularies = await adminVocab.vocabulariesFor(
      "admin-secret",
      vocabVersions,
    );
    expect(vocabularies.has(pub1.fingerprint!)).toBe(true);
    expect(vocabularies.has(pub2.fingerprint!)).toBe(true);

    const vocab3 = await adminVocab.vocabularyFor(
      "admin-secret",
      pub3.fingerprint,
    );
    const effective3 = effectiveArtworkAssets(seedArtwork, vocab3);
    const readiness3 = await readyArtworkCatalogue(
      effective3,
      pub3.fingerprint,
      seedArtwork,
      pub3.fingerprint!,
    );
    if (readiness3.status !== "ready") throw new Error("not ready");

    const replayed = replayArtworkDemand(
      demand.items,
      effective3,
      readiness3,
      new Set(),
      vocabularies,
    );
    expect(replayed.rejected).toBe(0);
    const oldMatcherReplay = replayed.rows.find(
      (row) =>
        row.historical.catalogueVersion === pub2.fingerprint &&
        row.historical.matcherVersion === ARTWORK_MATCHER_VERSION - 1,
    );
    expect(oldMatcherReplay?.historical.matchedAssetId).toBe(guard.id);
    expect(oldMatcherReplay?.current.catalogueVersion).toBe(pub3.fingerprint);

    // Redacted historical rows (e.g. when a snapshot is missing) stay matchedAssetId: null.
    const redactedReplay = replayArtworkDemand(
      [
        {
          ...(demand.items[0] as Record<string, unknown>),
          matchedAssetId: null,
          resolutionStatus: "catalogue-match",
        },
      ],
      effective3,
      readiness3,
      new Set(),
      vocabularies,
    );
    expect(redactedReplay.rejected).toBe(0);
    expect(redactedReplay.rows[0]?.historical.matchedAssetId).toBeNull();

    const backlog = buildArtworkBacklog(demand.items, effective3, readiness3, {
      vocabularies,
    });
    expect(backlog.summary.acceptedSignatures).toBeGreaterThan(0);
    expect(backlog.summary.rejectedRows).toBe(0);
  });
});
