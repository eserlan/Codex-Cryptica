import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  computeArtworkVocabularyFingerprint,
  getActiveArtworkVocabulary,
  resetActiveArtworkVocabulary,
  type ArtworkVocabularyDocument,
} from "@codex/adventure-artwork-engine/vocabulary";
import {
  ArtworkVocabularyLoader,
  DEFAULT_CACHE_MAX_AGE_MS,
  type ArtworkVocabularyLoaderDeps,
} from "./artwork-vocabulary-loader";
import type { StorageLike } from "#lib/utils/runtime-deps.js";

afterEach(() => resetActiveArtworkVocabulary());

async function doc(
  word = "kobold",
  change: (d: ArtworkVocabularyDocument) => void = () => {},
) {
  const d = structuredClone(BUNDLED_ARTWORK_VOCABULARY);
  d.label = word;
  d.entries.push({ word, facets: ["ancestry"], synonyms: [] });
  change(d);
  d.fingerprint = await computeArtworkVocabularyFingerprint(d);
  return d;
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: StorageLike & { data: Map<string, string> } = {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
  return storage;
}

const ok = (body: unknown, headers?: Record<string, string>) =>
  new Response(JSON.stringify(body), { status: 200, headers });
const KEY = "codex-artwork-vocabulary:staging";
const BASE_NOW = 1_700_000_000_000;

const cachedEnvelope = (
  document: ArtworkVocabularyDocument,
  fetchedAt = BASE_NOW - 1000,
  etag = `"${document.fingerprint}"`,
) => JSON.stringify({ document, fetchedAt, etag });

const make = (
  fetchFn: typeof fetch,
  storage: StorageLike | null = memoryStorage(),
  timeoutMs = 50,
  overrides: Partial<ArtworkVocabularyLoaderDeps> = {},
) =>
  new ArtworkVocabularyLoader({
    fetchFn,
    storage,
    url: () => "https://proxy.test/",
    envName: () => "staging",
    timeoutMs,
    now: () => BASE_NOW,
    ...overrides,
  });

describe("artwork vocabulary loader", () => {
  it("fetches, validates, caches envelope with fetchedAt and etag, and activates a published snapshot", async () => {
    const remote = await doc();
    const storage = memoryStorage();
    const fetchFn = vi.fn(async () =>
      ok(remote, { ETag: `W/"${remote.fingerprint}"` }),
    ) as unknown as typeof fetch;
    const result = await make(fetchFn, storage).resolve();
    expect(result.source).toBe("remote");
    expect(result.vocabulary.fingerprint).toBe(remote.fingerprint);
    expect(getActiveArtworkVocabulary().fingerprint).toBe(remote.fingerprint);
    expect(JSON.parse(storage.data.get(KEY)!)).toEqual({
      document: remote,
      fetchedAt: BASE_NOW,
      etag: `W/"${remote.fingerprint}"`,
    });
    const [url, init] = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0]!;
    expect(url).toBe("https://proxy.test/api/artwork-vocabulary?env=staging");
    expect(init).toMatchObject({
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    expect(init?.headers).toBeUndefined();
  });

  it("activates a fresh cache immediately without waiting and refreshes in the background", async () => {
    const cached = await doc("kobold");
    const newer = await doc("gnoll");
    const storage = memoryStorage({
      [KEY]: cachedEnvelope(cached, BASE_NOW - (DEFAULT_CACHE_MAX_AGE_MS - 1)),
    });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const fetchFn = vi.fn(async () => {
      await gate;
      return ok(newer, { ETag: `"${newer.fingerprint}"` });
    }) as unknown as typeof fetch;
    const result = await make(fetchFn, storage).resolve();
    expect(result.source).toBe("cached");
    expect(getActiveArtworkVocabulary().fingerprint).toBe(cached.fingerprint);
    const [, init] = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0]!;
    expect(init?.headers).toEqual({
      "If-None-Match": `"${cached.fingerprint}"`,
    });
    release();
    await vi.waitFor(() =>
      expect(JSON.parse(storage.data.get(KEY)!).document.fingerprint).toBe(
        newer.fingerprint,
      ),
    );
    expect(JSON.parse(storage.data.get(KEY)!).fetchedAt).toBe(BASE_NOW);
    // The refresh feeds the next load only.
    expect(getActiveArtworkVocabulary().fingerprint).toBe(cached.fingerprint);
  });

  it("refreshes fetchedAt on 304 and clears/keeps cache cleanly during fresh background refresh", async () => {
    const cached = await doc("kobold");
    const refreshedStorage = memoryStorage({
      [KEY]: cachedEnvelope(cached, BASE_NOW - 60_000),
    });
    const fetch304 = vi.fn(
      async () =>
        new Response(null, {
          status: 304,
          headers: { ETag: `"${cached.fingerprint}"` },
        }),
    ) as unknown as typeof fetch;
    expect((await make(fetch304, refreshedStorage).resolve()).source).toBe(
      "cached",
    );
    await vi.waitFor(() =>
      expect(JSON.parse(refreshedStorage.data.get(KEY)!).fetchedAt).toBe(
        BASE_NOW,
      ),
    );

    resetActiveArtworkVocabulary();
    const removedStorage = memoryStorage({
      [KEY]: cachedEnvelope(cached, BASE_NOW - 60_000),
    });
    expect(
      (
        await make(
          (async () =>
            new Response("{}", { status: 404 })) as unknown as typeof fetch,
          removedStorage,
        ).resolve()
      ).source,
    ).toBe("cached");
    await vi.waitFor(() => expect(removedStorage.data.has(KEY)).toBe(false));

    resetActiveArtworkVocabulary();
    const keptRaw = cachedEnvelope(cached, BASE_NOW - 60_000);
    const offlineStorage = memoryStorage({ [KEY]: keptRaw });
    expect(
      (
        await make(
          (async () => {
            throw new TypeError("offline");
          }) as unknown as typeof fetch,
          offlineStorage,
        ).resolve()
      ).source,
    ).toBe("cached");
    expect(offlineStorage.data.get(KEY)).toBe(keptRaw);
  });

  it("treats legacy raw, expired (>= 24h), missing-fetchedAt, and clock-skewed caches as stale and awaits revalidation", async () => {
    const cached = await doc("kobold");
    const newer = await doc("gnoll");
    const stalePayloads = [
      // Legacy raw ArtworkVocabularyDocument (no envelope, no fetchedAt)
      JSON.stringify(cached),
      // Envelope missing fetchedAt
      JSON.stringify({ document: cached }),
      // Exactly maxCacheAgeMs old (>= 24h)
      cachedEnvelope(cached, BASE_NOW - DEFAULT_CACHE_MAX_AGE_MS),
      // Clock skew: fetchedAt in the future (now < fetchedAt)
      cachedEnvelope(cached, BASE_NOW + 1),
    ];

    for (const initial of stalePayloads) {
      resetActiveArtworkVocabulary();
      const storage = memoryStorage({ [KEY]: initial });
      const fetch304 = vi.fn(
        async () => new Response(null, { status: 304 }),
      ) as unknown as typeof fetch;
      const res304 = await make(fetch304, storage).resolve();
      expect(res304.source).toBe("cached");
      expect(getActiveArtworkVocabulary().fingerprint).toBe(cached.fingerprint);
      const [, init] = (fetch304 as unknown as ReturnType<typeof vi.fn>).mock
        .calls[0]!;
      expect(init?.headers).toEqual({
        "If-None-Match": `"${cached.fingerprint}"`,
      });
      expect(JSON.parse(storage.data.get(KEY)!)).toEqual({
        document: cached,
        fetchedAt: BASE_NOW,
        etag: `"${cached.fingerprint}"`,
      });

      resetActiveArtworkVocabulary();
      const remoteStorage = memoryStorage({ [KEY]: initial });
      const res200 = await make(
        vi.fn(async () => ok(newer)) as unknown as typeof fetch,
        remoteStorage,
      ).resolve();
      expect(res200.source).toBe("remote");
      expect(getActiveArtworkVocabulary().fingerprint).toBe(newer.fingerprint);
      expect(
        JSON.parse(remoteStorage.data.get(KEY)!).document.fingerprint,
      ).toBe(newer.fingerprint);

      resetActiveArtworkVocabulary();
      const clearedStorage = memoryStorage({ [KEY]: initial });
      const res404 = await make(
        vi.fn(
          async () =>
            new Response(JSON.stringify({ bundled: true }), { status: 404 }),
        ) as unknown as typeof fetch,
        clearedStorage,
      ).resolve();
      expect(res404.source).toBe("bundled");
      expect(getActiveArtworkVocabulary().bundled).toBe(true);
      expect(clearedStorage.data.has(KEY)).toBe(false);
    }
  });

  it("keeps a stale cache and activates bundled on offline, timeout, 5xx, or invalid 200", async () => {
    const cached = await doc("kobold");
    const staleRaw = cachedEnvelope(
      cached,
      BASE_NOW - DEFAULT_CACHE_MAX_AGE_MS,
    );
    const badFetchers: (typeof fetch)[] = [
      (async () => {
        throw new TypeError("offline");
      }) as typeof fetch,
      ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          ),
        )) as typeof fetch,
      (async () => new Response("boom", { status: 503 })) as typeof fetch,
      (async () => ok({ kind: "invalid" })) as typeof fetch,
    ];
    for (const fetchFn of badFetchers) {
      resetActiveArtworkVocabulary();
      const storage = memoryStorage({ [KEY]: staleRaw });
      const result = await make(fetchFn, storage, 20).resolve();
      expect(result.source).toBe("bundled");
      expect(getActiveArtworkVocabulary().bundled).toBe(true);
      expect(storage.data.get(KEY)).toBe(staleRaw);
    }
  });

  it("supports custom maxCacheAgeMs override", async () => {
    const cached = await doc("kobold");
    const newer = await doc("gnoll");
    const storage = memoryStorage({
      [KEY]: cachedEnvelope(cached, BASE_NOW - 5_000),
    });
    const fetchFn = vi.fn(async () => ok(newer)) as unknown as typeof fetch;
    const result = await make(fetchFn, storage, 50, {
      maxCacheAgeMs: 1_000,
    }).resolve();
    expect(result.source).toBe("remote");
    expect(getActiveArtworkVocabulary().fingerprint).toBe(newer.fingerprint);
  });

  it("memoises the first resolution", async () => {
    const fetchFn = vi.fn(async () =>
      ok(await doc()),
    ) as unknown as typeof fetch;
    const loader = make(fetchFn);
    const [a, b] = await Promise.all([loader.resolve(), loader.resolve()]);
    expect(a).toBe(b);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  describe("falls back to bundled and never rejects", () => {
    const bundledResult = async (loader: ArtworkVocabularyLoader) => {
      const result = await loader.resolve();
      expect(result.source).toBe("bundled");
      expect(result.vocabulary.bundled).toBe(true);
      expect(getActiveArtworkVocabulary().bundled).toBe(true);
    };

    it("for an invalid document", async () => {
      const notSuperset = await doc("kobold", (d) => {
        d.entries = d.entries.filter((e) => e.word !== "goblin");
      });
      const wrongFingerprint = { ...(await doc()), label: "x" };
      wrongFingerprint.entries[0] = {
        ...wrongFingerprint.entries[0]!,
        synonyms: [...wrongFingerprint.entries[0]!.synonyms, "woodsy"],
      };
      for (const body of [
        notSuperset,
        wrongFingerprint,
        { kind: "nope" },
        "text",
        null,
      ])
        await bundledResult(
          make((async () => ok(body)) as unknown as typeof fetch),
        );
    });

    it("for a network error, a timeout and a 5xx", async () => {
      await bundledResult(
        make((async () => {
          throw new TypeError("offline");
        }) as unknown as typeof fetch),
      );
      const started = Date.now();
      await bundledResult(
        make(
          ((_url: string, init: RequestInit) =>
            new Promise((_resolve, reject) =>
              init.signal?.addEventListener("abort", () =>
                reject(new DOMException("aborted", "AbortError")),
              ),
            )) as unknown as typeof fetch,
          memoryStorage(),
          20,
        ),
      );
      expect(Date.now() - started).toBeLessThan(1000);
      await bundledResult(
        make(
          (async () =>
            new Response("boom", { status: 503 })) as unknown as typeof fetch,
        ),
      );
    });

    it("for nothing published, and clears an old cache", async () => {
      const storage = memoryStorage();
      const loader = make(
        (async () =>
          new Response(JSON.stringify({ bundled: true }), {
            status: 404,
          })) as unknown as typeof fetch,
        storage,
      );
      await bundledResult(loader);
      expect(storage.data.has(KEY)).toBe(false);
    });

    it("for a corrupt cache, and keeps a fresh cache on a network failure", async () => {
      const corrupt = memoryStorage({ [KEY]: "{not json" });
      await bundledResult(
        make(
          (async () =>
            new Response("", { status: 500 })) as unknown as typeof fetch,
          corrupt,
        ),
      );
      const kept = cachedEnvelope(await doc());
      const storage = memoryStorage({ [KEY]: kept });
      const loader = make(
        (async () => {
          throw new TypeError("offline");
        }) as unknown as typeof fetch,
        storage,
      );
      expect((await loader.resolve()).source).toBe("cached");
      expect(storage.data.get(KEY)).toBe(kept);
    });

    it("without storage", async () => {
      await bundledResult(
        make(
          (async () =>
            new Response("", { status: 500 })) as unknown as typeof fetch,
          null,
        ),
      );
    });
  });
});

describe("a release that must fit this build", () => {
  it("activates a v2 release when validate accepts it", async () => {
    const remote = await doc("kobold", (d) => {
      (d as unknown as { schemaVersion: number }).schemaVersion = 2;
      Object.assign(d, { retired: [], assetTags: [] });
    });
    const validate = vi.fn(() => true);
    const result = await make(
      vi.fn(async () => ok(remote)) as unknown as typeof fetch,
    ).resolve({ validate });
    expect(result.source).toBe("remote");
    expect(validate).toHaveBeenCalledOnce();
    expect(getActiveArtworkVocabulary().fingerprint).toBe(remote.fingerprint);
  });

  it("uses bundled and keeps the cache when validate refuses a cached release", async () => {
    const cached = await doc("kobold");
    const storage = memoryStorage({ [KEY]: cachedEnvelope(cached) });
    const fetchFn = vi.fn(async () => ok(cached)) as unknown as typeof fetch;
    const result = await make(fetchFn, storage).resolve({
      validate: () => false,
    });
    expect(result.source).toBe("bundled");
    expect(getActiveArtworkVocabulary().bundled).toBe(true);
    expect(JSON.parse(storage.data.get(KEY)!).document.fingerprint).toBe(
      cached.fingerprint,
    );
  });

  it("uses bundled when validate refuses a fetched release or throws", async () => {
    const remote = await doc();
    const fetchFn = () =>
      vi.fn(async () => ok(remote)) as unknown as typeof fetch;
    expect(
      (await make(fetchFn()).resolve({ validate: () => false })).source,
    ).toBe("bundled");
    resetActiveArtworkVocabulary();
    expect(
      (
        await make(fetchFn()).resolve({
          validate: () => {
            throw new Error("boom");
          },
        })
      ).source,
    ).toBe("bundled");
  });

  it("never rejects on 404, timeout or an invalid document", async () => {
    const validate = () => true;
    const cases: (typeof fetch)[] = [
      (async () => new Response("{}", { status: 404 })) as typeof fetch,
      ((_: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener("abort", () => reject(new Error("t"))),
        )) as typeof fetch,
      (async () => ok({ kind: "nope" })) as typeof fetch,
    ];
    for (const fetchFn of cases) {
      resetActiveArtworkVocabulary();
      const result = await make(fetchFn).resolve({ validate });
      expect(result.source).toBe("bundled");
    }
  });

  it("fetches, caches, and activates full-catalogue (#5924) snapshots offline and falls back to bundled when uncached/unhealthy", async () => {
    const { seedArtwork } =
      await import("@codex/adventure-artwork-engine/seed");
    const remote = await doc("kobold", (d) => {
      (d as unknown as { schemaVersion: number }).schemaVersion = 2;
      const modified = structuredClone(seedArtwork.slice(0, 4));
      modified[0] = { ...modified[0]!, alt: "Full catalogue cached alt." };
      Object.assign(d, {
        retired: [],
        assetTags: [],
        catalogue: modified,
      });
    });
    const storage = memoryStorage();
    const first = await make(
      vi.fn(async () => ok(remote)) as unknown as typeof fetch,
      storage,
    ).resolve();
    expect(first.source).toBe("remote");
    expect(first.vocabulary.catalogue).toHaveLength(4);
    expect(first.vocabulary.catalogue?.[0]?.alt).toBe(
      "Full catalogue cached alt.",
    );

    // Offline with a fresh cache: activates cached full-catalogue snapshot.
    resetActiveArtworkVocabulary();
    const cachedOffline = await make(
      (async () => {
        throw new TypeError("offline");
      }) as unknown as typeof fetch,
      storage,
    ).resolve();
    expect(cachedOffline.source).toBe("cached");
    expect(cachedOffline.vocabulary.fingerprint).toBe(remote.fingerprint);
    expect(cachedOffline.vocabulary.catalogue).toHaveLength(4);

    // Offline without cache: falls back to bundled.
    resetActiveArtworkVocabulary();
    const uncachedOffline = await make(
      (async () => {
        throw new TypeError("offline");
      }) as unknown as typeof fetch,
      memoryStorage(),
    ).resolve();
    expect(uncachedOffline.source).toBe("bundled");
    expect(uncachedOffline.vocabulary.catalogue).toBeNull();
  });
});
