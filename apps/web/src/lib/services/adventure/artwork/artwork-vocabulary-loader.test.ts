import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  computeArtworkVocabularyFingerprint,
  getActiveArtworkVocabulary,
  resetActiveArtworkVocabulary,
  type ArtworkVocabularyDocument,
} from "@codex/adventure-artwork-engine/vocabulary";
import { ArtworkVocabularyLoader } from "./artwork-vocabulary-loader";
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
const ok = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200 });
const KEY = "codex-artwork-vocabulary:staging";
const make = (
  fetchFn: typeof fetch,
  storage: StorageLike | null = memoryStorage(),
  timeoutMs = 50,
) =>
  new ArtworkVocabularyLoader({
    fetchFn,
    storage,
    url: () => "https://proxy.test/",
    envName: () => "staging",
    timeoutMs,
  });

describe("artwork vocabulary loader", () => {
  it("fetches, validates, caches and activates a published snapshot", async () => {
    const remote = await doc();
    const storage = memoryStorage();
    const fetchFn = vi.fn(async () => ok(remote)) as unknown as typeof fetch;
    const result = await make(fetchFn, storage).resolve();
    expect(result.source).toBe("remote");
    expect(result.vocabulary.fingerprint).toBe(remote.fingerprint);
    expect(getActiveArtworkVocabulary().fingerprint).toBe(remote.fingerprint);
    expect(JSON.parse(storage.data.get(KEY)!).fingerprint).toBe(
      remote.fingerprint,
    );
    const [url, init] = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0]!;
    expect(url).toBe("https://proxy.test/api/artwork-vocabulary?env=staging");
    expect(init).toMatchObject({
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  });

  it("uses a valid cache without waiting for the network and never swaps afterwards", async () => {
    const cached = await doc("kobold");
    const newer = await doc("gnoll");
    const storage = memoryStorage({ [KEY]: JSON.stringify(cached) });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const fetchFn = vi.fn(async () => {
      await gate;
      return ok(newer);
    }) as unknown as typeof fetch;
    const result = await make(fetchFn, storage).resolve();
    expect(result.source).toBe("cached");
    expect(getActiveArtworkVocabulary().fingerprint).toBe(cached.fingerprint);
    release();
    await vi.waitFor(() =>
      expect(JSON.parse(storage.data.get(KEY)!).fingerprint).toBe(
        newer.fingerprint,
      ),
    );
    // The refresh feeds the next load only.
    expect(getActiveArtworkVocabulary().fingerprint).toBe(cached.fingerprint);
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
      // A background refresh that finds nothing clears the stale cache.
      const stale = memoryStorage({ [KEY]: JSON.stringify(await doc()) });
      const cachedLoader = make(
        (async () =>
          new Response("{}", { status: 404 })) as unknown as typeof fetch,
        stale,
      );
      expect((await cachedLoader.resolve()).source).toBe("cached");
      await vi.waitFor(() => expect(stale.data.has(KEY)).toBe(false));
    });

    it("for a corrupt cache, and keeps the old cache on a network failure", async () => {
      const corrupt = memoryStorage({ [KEY]: "{not json" });
      await bundledResult(
        make(
          (async () =>
            new Response("", { status: 500 })) as unknown as typeof fetch,
          corrupt,
        ),
      );
      const kept = JSON.stringify(await doc());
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
    const storage = memoryStorage({ [KEY]: JSON.stringify(cached) });
    const fetchFn = vi.fn(async () => ok(cached)) as unknown as typeof fetch;
    const result = await make(fetchFn, storage).resolve({
      validate: () => false,
    });
    expect(result.source).toBe("bundled");
    expect(getActiveArtworkVocabulary().bundled).toBe(true);
    expect(JSON.parse(storage.data.get(KEY)!).fingerprint).toBe(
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
});
