import { describe, expect, it, vi } from "vitest";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  buildArtworkRelease,
  computeArtworkVocabularyFingerprint,
  type ArtworkVocabularyDocument,
} from "@codex/adventure-artwork-engine/vocabulary";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  MAX_HISTORICAL_SNAPSHOTS,
  handleArtworkVocabularyRoute,
  loadHistoricalVocabularies,
  loadVocabularyRegistry,
} from "./artwork-vocabulary";
import { registryForRows } from "./artwork-demand-query";
import type { Env } from "./env";

const origin = "https://staging.codexcryptica.com";
const path = "/api/artwork-vocabulary";

async function signed(
  word: string,
  label = word,
): Promise<ArtworkVocabularyDocument> {
  const doc = structuredClone(BUNDLED_ARTWORK_VOCABULARY);
  doc.label = label;
  doc.entries.push({ word, facets: ["ancestry"], synonyms: [] });
  doc.fingerprint = await computeArtworkVocabularyFingerprint(doc);
  return doc;
}

function fakeBucket(files: Record<string, unknown>) {
  const get = vi.fn(async (key: string) => {
    if (!(key in files)) return null;
    const value = files[key];
    if (value instanceof Error) throw value;
    const text = typeof value === "string" ? value : JSON.stringify(value);
    return { text: async () => text };
  });
  return { get };
}
const snapshot = (doc: ArtworkVocabularyDocument) =>
  `artwork-vocabulary/snapshots/${doc.fingerprint}.json`;
const envWith = (files: Record<string, unknown>) =>
  ({ GEMINI_API_KEY: "t", BUCKET: fakeBucket(files) }) as unknown as Env;
const get = (env: Env, query = "env=staging", headers = {}) =>
  handleArtworkVocabularyRoute(
    new Request(`https://worker.test${path}?${query}`, {
      headers: { Origin: origin, ...headers },
    }),
    env,
    path,
  )!;

describe("GET /api/artwork-vocabulary", () => {
  it("serves the active snapshot with cache headers and CORS", async () => {
    const doc = await signed("kobold");
    const env = envWith({
      [snapshot(doc)]: doc,
      "artwork-vocabulary/active-staging.json": {
        fingerprint: doc.fingerprint,
      },
    });
    const response = await get(env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(doc);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(response.headers.get("ETag")).toBe(`"${doc.fingerprint}"`);
    expect(response.headers.get("Access-Control-Expose-Headers")).toBe("ETag");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    for (const ifNoneMatch of [
      `"${doc.fingerprint}"`,
      `W/"${doc.fingerprint}"`,
      `"other", W/"${doc.fingerprint}"`,
    ]) {
      const again = await get(env, "env=staging", {
        "If-None-Match": ifNoneMatch,
      });
      expect(again.status).toBe(304);
      expect(again.headers.get("Access-Control-Expose-Headers")).toBe("ETag");
      expect(again.headers.get("ETag")).toBe(`"${doc.fingerprint}"`);
    }
    const mismatch = await get(env, "env=staging", {
      "If-None-Match": `"${"0".repeat(64)}"`,
    });
    expect(mismatch.status).toBe(200);
  });

  it("keeps the environments apart", async () => {
    const doc = await signed("kobold");
    const env = envWith({
      [snapshot(doc)]: doc,
      "artwork-vocabulary/active-staging.json": {
        fingerprint: doc.fingerprint,
      },
    });
    expect((await get(env, "env=prod")).status).toBe(404);
    expect((await get(env, "env=other")).status).toBe(400);
  });

  it("answers 404 bundled when nothing is published", async () => {
    const response = await get(envWith({}));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ bundled: true });
  });

  it("answers 404 for a missing, tampered or non-superset snapshot", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const doc = await signed("kobold");
    const tampered = { ...doc, label: "x", entries: doc.entries.slice(1) };
    const pointer = { fingerprint: doc.fingerprint };
    for (const files of [
      { "artwork-vocabulary/active-staging.json": pointer },
      {
        "artwork-vocabulary/active-staging.json": pointer,
        [snapshot(doc)]: tampered,
      },
      {
        "artwork-vocabulary/active-staging.json": pointer,
        [snapshot(doc)]: "not json",
      },
    ])
      expect((await get(envWith(files))).status).toBe(404);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("does not answer other paths or methods", async () => {
    const env = envWith({});
    expect(
      await handleArtworkVocabularyRoute(
        new Request("https://worker.test/other"),
        env,
        "/other",
      ),
    ).toBeUndefined();
    const post = await handleArtworkVocabularyRoute(
      new Request(`https://worker.test${path}`, { method: "POST" }),
      env,
      path,
    );
    expect(post?.status).toBe(405);
  });
});

describe("loadVocabularyRegistry", () => {
  const T0 = Date.parse("2026-12-12T12:00:00Z");
  async function published() {
    const current = await signed("kobold");
    const previous = await signed("gnoll");
    return {
      current,
      previous,
      files: (acceptUntil: string): Record<string, unknown> => ({
        [snapshot(current)]: current,
        [snapshot(previous)]: previous,
        "artwork-vocabulary/active-staging.json": {
          fingerprint: current.fingerprint,
          previous: { fingerprint: previous.fingerprint, acceptUntil },
        },
      }),
    };
  }

  it("always holds the bundled vocabulary, with or without a bucket", async () => {
    const none = await loadVocabularyRegistry({}, T0);
    expect([...none.keys()]).toEqual([BUNDLED_ARTWORK_VOCABULARY.fingerprint]);
    const empty = await loadVocabularyRegistry(envWith({}), T0);
    expect(empty.size).toBe(1);
  });

  it("holds the active snapshot and a previous one inside acceptUntil", async () => {
    const { current, previous, files } = await published();
    const registry = await loadVocabularyRegistry(
      envWith(files("2026-12-19T12:00:00Z")),
      T0,
    );
    expect(registry.has(current.fingerprint)).toBe(true);
    expect(registry.has(previous.fingerprint)).toBe(true);
    expect(registry.get(current.fingerprint)?.bundled).toBe(false);
  });

  it("drops a previous snapshot once acceptUntil has passed", async () => {
    const { current, previous, files } = await published();
    const registry = await loadVocabularyRegistry(
      envWith(files("2026-12-12T11:59:59Z")),
      T0,
    );
    expect(registry.has(current.fingerprint)).toBe(true);
    expect(registry.has(previous.fingerprint)).toBe(false);
  });

  it("omits an entry that fails and never throws", async () => {
    const { current, files } = await published();
    const broken = {
      ...files("2026-12-19T12:00:00Z"),
      [snapshot(current)]: new Error("R2 down"),
    };
    const registry = await loadVocabularyRegistry(envWith(broken), T0);
    expect(registry.has(current.fingerprint)).toBe(false);
    expect(registry.has(BUNDLED_ARTWORK_VOCABULARY.fingerprint)).toBe(true);
    const throwing = {
      BUCKET: {
        get: async () => {
          throw new Error("down");
        },
      },
    } as unknown as Env;
    expect((await loadVocabularyRegistry(throwing, T0)).size).toBe(1);
  });

  it("memoises per isolate for 60 seconds", async () => {
    const { files } = await published();
    const env = envWith(files("2026-12-19T12:00:00Z"));
    await loadVocabularyRegistry(env, T0);
    const reads = (env.BUCKET as ReturnType<typeof fakeBucket>).get.mock.calls
      .length;
    await loadVocabularyRegistry(env, T0 + 59_000);
    expect(
      (env.BUCKET as ReturnType<typeof fakeBucket>).get,
    ).toHaveBeenCalledTimes(reads);
    await loadVocabularyRegistry(env, T0 + 61_000);
    expect(
      (env.BUCKET as ReturnType<typeof fakeBucket>).get.mock.calls.length,
    ).toBeGreaterThan(reads);
  });
});

describe("release documents (schema version 2)", () => {
  const T0 = Date.parse("2026-12-12T12:00:00Z");
  const guard = seedArtwork.find((a) => a.id === "npc-fantasy-guard-03")!;
  async function scarred(release = 1) {
    const { document, issues } = await buildArtworkRelease({
      bundled: BUNDLED_ARTWORK_VOCABULARY,
      words: [
        {
          word: "scarred",
          facets: ["feature"],
          synonyms: ["scar-faced"],
          status: "active",
          origin: "admin",
          seq: release,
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
      release,
    });
    expect(issues).toEqual([]);
    return document;
  }
  const pointer = (fingerprint: string, recent: unknown[] = []) => ({
    "artwork-vocabulary/active-staging.json": { fingerprint, recent },
  });

  it("serves a v2 release and holds it in the registry", async () => {
    const doc = await scarred();
    const env = envWith({ [snapshot(doc)]: doc, ...pointer(doc.fingerprint) });
    const response = await get(env);
    expect(response.status).toBe(200);
    expect((await response.json()).schemaVersion).toBe(2);
    const registry = await loadVocabularyRegistry(env, T0);
    expect(registry.get(doc.fingerprint)?.assetTags.size).toBe(1);
  });

  it("serves 404 for a pointer to bundled, and keeps its recent releases accepted", async () => {
    const doc = await scarred();
    const files = {
      [snapshot(doc)]: doc,
      "artwork-vocabulary/active-staging.json": {
        bundled: true,
        recent: [
          { fingerprint: doc.fingerprint, acceptUntil: "2026-12-19T12:00:00Z" },
        ],
      },
    };
    expect((await get(envWith(files))).status).toBe(404);
    expect(
      (await loadVocabularyRegistry(envWith(files), T0)).has(doc.fingerprint),
    ).toBe(true);
    const lapsed = structuredClone(files);
    lapsed["artwork-vocabulary/active-staging.json"]!.recent[0]!.acceptUntil =
      "2026-12-12T11:00:00Z";
    expect(
      (await loadVocabularyRegistry(envWith(lapsed), T0)).has(doc.fingerprint),
    ).toBe(false);
  });

  it("accepts three releases inside the week and reads old pointers with only `previous`", async () => {
    const [a, b, c] = [
      await signed("gnoll"),
      await signed("kobold"),
      await signed("xenomorph"),
    ];
    const until = "2026-12-19T12:00:00Z";
    const files = {
      [snapshot(a)]: a,
      [snapshot(b)]: b,
      [snapshot(c)]: c,
      ...pointer(c.fingerprint, [
        { fingerprint: b.fingerprint, acceptUntil: until },
        { fingerprint: a.fingerprint, acceptUntil: until },
      ]),
    };
    const registry = await loadVocabularyRegistry(envWith(files), T0);
    for (const doc of [a, b, c])
      expect(registry.has(doc.fingerprint)).toBe(true);
    const legacy = await loadVocabularyRegistry(
      envWith({
        [snapshot(a)]: a,
        [snapshot(b)]: b,
        "artwork-vocabulary/active-staging.json": {
          fingerprint: b.fingerprint,
          previous: { fingerprint: a.fingerprint, acceptUntil: until },
        },
      }),
      T0 + 120_000,
    );
    expect(legacy.has(a.fingerprint)).toBe(true);
  });

  it("leaves out a release whose tags do not fit this Worker's seed and serves 404 even on If-None-Match", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const doc = await scarred();
    const location = seedArtwork.find((a) => a.type === "location")!;
    // A feature on a location is not a valid catalogue.
    doc.assetTags = [
      { ...doc.assetTags[0]!, id: location.id, version: location.version },
    ];
    doc.fingerprint = await computeArtworkVocabularyFingerprint(doc);
    const env = envWith({ [snapshot(doc)]: doc, ...pointer(doc.fingerprint) });
    expect((await loadVocabularyRegistry(env, T0)).has(doc.fingerprint)).toBe(
      false,
    );
    const uncached = await get(env);
    expect(uncached.status).toBe(404);
    expect(await uncached.json()).toEqual({ bundled: true });
    const conditional = await get(env, "env=staging", {
      "If-None-Match": `"${doc.fingerprint}"`,
    });
    expect(conditional.status).toBe(404);
    expect(await conditional.json()).toEqual({ bundled: true });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("loadHistoricalVocabularies", () => {
  it("reads any snapshot, however old, and one that predates today's bundled words", async () => {
    // Three releases old: not named by the pointer or its recent list.
    const old = await signed("gnoll");
    const newer = await signed("kobold");
    const dropped = structuredClone(old);
    dropped.entries = dropped.entries.filter((e) => e.word !== "goblin");
    dropped.fingerprint = await computeArtworkVocabularyFingerprint(dropped);
    const files = {
      [snapshot(old)]: old,
      [snapshot(dropped)]: dropped,
      "artwork-vocabulary/active-staging.json": {
        fingerprint: newer.fingerprint,
        recent: [],
      },
    };
    const env = envWith(files);
    const map = await loadHistoricalVocabularies(env, [
      old.fingerprint,
      dropped.fingerprint,
    ]);
    expect(map.has(old.fingerprint)).toBe(true);
    // The registry (with the baseline) refuses it; history does not.
    expect(map.has(dropped.fingerprint)).toBe(true);
    expect(
      (await loadVocabularyRegistry(env, Date.now())).has(dropped.fingerprint),
    ).toBe(false);
    const rows = await registryForRows(env, [
      { vocabulary_version: old.fingerprint } as never,
    ]);
    expect(rows?.has(old.fingerprint)).toBe(true);
  });

  it("ignores missing, tampered or malformed fingerprints and never throws", async () => {
    const doc = await signed("gnoll");
    const tampered = { ...doc, entries: doc.entries.slice(1) };
    const env = envWith({ [snapshot(doc)]: tampered });
    const map = await loadHistoricalVocabularies(env, [
      doc.fingerprint,
      "e".repeat(64),
      "nope",
    ]);
    expect([...map.keys()]).toEqual([BUNDLED_ARTWORK_VOCABULARY.fingerprint]);
    expect((await loadHistoricalVocabularies({}, [doc.fingerprint])).size).toBe(
      1,
    );
  });

  it("loads at most 32 distinct snapshots per call", async () => {
    const docs = await Promise.all(
      Array.from({ length: MAX_HISTORICAL_SNAPSHOTS + 3 }, (_, i) =>
        signed(
          `wordaa${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`,
        ),
      ),
    );
    const env = envWith(Object.fromEntries(docs.map((d) => [snapshot(d), d])));
    const map = await loadHistoricalVocabularies(
      env,
      docs.map((d) => d.fingerprint),
    );
    expect(map.size).toBe(MAX_HISTORICAL_SNAPSHOTS + 1);
  });
});
