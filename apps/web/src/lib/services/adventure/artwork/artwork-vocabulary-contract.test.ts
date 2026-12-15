import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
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
  type ReleasedDemandVersion,
} from "@codex/adventure-artwork-engine/demand";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import { assessArtworkSummary } from "./artwork-cue-assessment";
import type { ArtworkCueIndicator } from "./artwork-cue-summary";
import { ArtworkDemandReporter } from "./artwork-demand-reporter";
import {
  ArtworkVocabularyLoader,
  DEFAULT_CACHE_MAX_AGE_MS,
} from "./artwork-vocabulary-loader";
import { ArtworkCatalogueService } from "./catalogue-service";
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
});
