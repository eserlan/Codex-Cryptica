import { describe, expect, it, vi } from "vitest";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  computeArtworkVocabularyFingerprint,
  type ArtworkVocabularyDocument,
} from "@codex/adventure-artwork-engine/vocabulary";
import {
  handleArtworkVocabularyRoute,
  loadVocabularyRegistry,
} from "./artwork-vocabulary";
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
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    const again = await get(env, "env=staging", {
      "If-None-Match": `"${doc.fingerprint}"`,
    });
    expect(again.status).toBe(304);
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
