import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import {
  ARTWORK_IMAGE_MODEL,
  GENERATE_TIMEOUT_MS,
  handleAdminArtworkGenerate,
  variantProblem,
  type AdminArtworkEnv,
} from "../admin-artwork";
import { readAdminOriginRows } from "../artwork-demand-origin-query";
import { handleArtworkDemandGet } from "../artwork-demand-query";
import { handleAdminRoutes } from "../admin-routes";
import { handleAdminArtworkDemandIdentity } from "../admin-artwork-demand";
import { webpDimensions } from "../webp-dimensions";
import { Bucket } from "./r2-memory-bucket";

const ADMIN_TOKEN = "admin-secret";
const OPENAI_KEY = "sk-test-SECRET";

/** A lossy (`VP8 `) WebP header of the given size, padded to `length`. */
function webp(width: number, height: number, length = 2000): Uint8Array {
  const bytes = new Uint8Array(Math.max(length, 30));
  bytes.set(new TextEncoder().encode("RIFF"), 0);
  bytes.set(new TextEncoder().encode("WEBPVP8 "), 8);
  const riffSize = bytes.length - 8;
  const chunkSize = bytes.length - 20;
  bytes.set(
    [
      riffSize & 0xff,
      (riffSize >> 8) & 0xff,
      (riffSize >> 16) & 0xff,
      riffSize >>> 24,
    ],
    4,
  );
  bytes.set(
    [
      chunkSize & 0xff,
      (chunkSize >> 8) & 0xff,
      (chunkSize >> 16) & 0xff,
      chunkSize >>> 24,
    ],
    16,
  );
  bytes[20] = 0x30; // key frame, visible, one-byte first partition
  bytes.set([0x9d, 0x01, 0x2a], 23);
  bytes[26] = width & 0xff;
  bytes[27] = (width >> 8) & 0x3f;
  bytes[28] = height & 0xff;
  bytes[29] = (height >> 8) & 0x3f;
  bytes[30] = 0x01;
  return bytes;
}

const demandRow = (signature: string, hitCount: number) => ({
  signature,
  type: "npc",
  genre: "fantasy",
  known_cues: JSON.stringify(["smith"]),
  unmapped_cues: "[]",
  demographic_cues: JSON.stringify(["female"]),
  matched_asset_id: null,
  hit_count: hitCount,
  last_seen_at: "2026-12-01T10:00:00.000Z",
  catalogue_version: "a".repeat(64),
  matcher_version: 8,
  resolution_status: "no-match",
  outcome: "catalogue-gap",
  gap: "catalogue-gap",
  candidate_quality: "none",
  selection_source: "none",
  selected_asset_type: null,
  display_status: "not-observed",
});

function fakeD1(rows: unknown[]) {
  const bound: unknown[][] = [];
  return {
    bound,
    db: {
      prepare: () => ({
        bind: (...values: unknown[]) => {
          bound.push(values);
          return {
            run: async () => ({ success: true }),
            all: async <T>() => ({ results: rows as T[] }),
          };
        },
      }),
    },
  };
}

function makeEnv(overrides: Partial<AdminArtworkEnv> = {}) {
  return {
    BUCKET: new Bucket(),
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    OPENAI_API_KEY: OPENAI_KEY,
    ...overrides,
  } as AdminArtworkEnv & { BUCKET: Bucket };
}

async function call(
  env: AdminArtworkEnv,
  method: string,
  path: string,
  options: { body?: BodyInit; json?: unknown; auth?: string } = {},
) {
  const url = new URL(`https://example.test${path}`);
  const headers: Record<string, string> = {};
  const auth = options.auth ?? ADMIN_TOKEN;
  if (auth) headers.Authorization = `Bearer ${auth}`;
  const body =
    options.json !== undefined ? JSON.stringify(options.json) : options.body;
  const response = await handleAdminRoutes(
    new Request(url, { method, headers, body }),
    env,
    url.pathname,
  );
  if (!response) throw new Error("route not handled");
  const text = await response.text();
  return {
    status: response.status,
    text,
    body: text ? JSON.parse(text) : null,
  };
}

function auditActions(env: { BUCKET: Bucket }) {
  return [...env.BUCKET.store.entries()]
    .filter(([key]) => key.startsWith("moderation/audit/"))
    .map(([, value]) => JSON.parse(String(value.body)));
}

describe("webpDimensions", () => {
  it("reads lossy, lossless and extended headers", () => {
    expect(webpDimensions(webp(768, 1024))).toEqual({
      width: 768,
      height: 1024,
    });

    const lossless = new Uint8Array(40);
    lossless.set(new TextEncoder().encode("RIFF"), 0);
    lossless.set(new TextEncoder().encode("WEBPVP8L"), 8);
    lossless.set([32, 0, 0, 0], 4);
    lossless.set([20, 0, 0, 0], 16);
    lossless[20] = 0x2f;
    const bits = (320 - 1) | ((180 - 1) << 14);
    lossless.set(
      [bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, bits >>> 24],
      21,
    );
    expect(webpDimensions(lossless)).toEqual({ width: 320, height: 180 });

    const extended = new Uint8Array(50);
    extended.set(new TextEncoder().encode("RIFF"), 0);
    extended.set(new TextEncoder().encode("WEBPVP8X"), 8);
    extended.set([42, 0, 0, 0], 4);
    extended.set([10, 0, 0, 0], 16);
    extended.set([0xff, 0x04, 0x00, 0xcf, 0x02, 0x00], 24); // 1280 × 720
    extended.set(new TextEncoder().encode("VP8 "), 30);
    extended.set([12, 0, 0, 0], 34);
    extended[38] = 0x30;
    extended.set([0x9d, 0x01, 0x2a], 41);
    extended.set([0x00, 0x05, 0xd0, 0x02], 44);
    extended[48] = 0x01;
    expect(webpDimensions(extended)).toEqual({ width: 1280, height: 720 });
    const mismatchedExtended = extended.slice();
    mismatchedExtended[44] = 0x01;
    expect(webpDimensions(mismatchedExtended)).toBeNull();
  });

  it("rejects anything that is not a WebP header", () => {
    expect(webpDimensions(new Uint8Array(10))).toBeNull();
    const png = new Uint8Array(40);
    png.set([0x89, 0x50, 0x4e, 0x47], 0);
    expect(webpDimensions(png)).toBeNull();
    const badStart = webp(768, 1024);
    badStart[23] = 0;
    expect(webpDimensions(badStart)).toBeNull();
    const badFrame = webp(768, 1024);
    badFrame[20] = 0x31;
    expect(webpDimensions(badFrame)).toBeNull();
    const badLength = webp(768, 1024);
    badLength[4] = 0xff;
    expect(webpDimensions(badLength)).toBeNull();
    const badChunk = webp(768, 1024);
    badChunk[16] = 0xff;
    expect(webpDimensions(badChunk)).toBeNull();
    const truncatedPartition = webp(768, 1024, 30);
    truncatedPartition[20] = 0xf0;
    expect(webpDimensions(truncatedPartition)).toBeNull();
    const noImageChunk = webp(768, 1024);
    noImageChunk.set(new TextEncoder().encode("JUNK"), 12);
    expect(webpDimensions(noImageChunk)).toBeNull();
  });
});

describe("variantProblem", () => {
  const cases: [string, string, Uint8Array, string | null][] = [
    ["npc-fantasy-smith-03", "display", webp(768, 1024), null],
    ["npc-fantasy-smith-03", "preview", webp(240, 320), null],
    ["monster-fantasy-wolf-01", "display", webp(768, 1024), null],
    ["loc-fantasy-forge-02", "display", webp(1280, 720), null],
    ["atmo-fantasy-fog-02", "preview", webp(320, 180), null],
    [
      "npc-fantasy-smith-03",
      "display",
      webp(1280, 720),
      "Must be 768×1024, got 1280×720",
    ],
    [
      "loc-fantasy-forge-02",
      "preview",
      webp(320, 180, 40_000),
      "Exceeds the 32768-byte budget",
    ],
    ["npc-fantasy-smith-03", "display", new Uint8Array(0), "Empty upload"],
    [
      "npc-fantasy-smith-03",
      "display",
      new Uint8Array(100),
      "Not a WebP image",
    ],
  ];
  it.each(cases)("%s %s", (id, variant, bytes, expected) => {
    expect(variantProblem(id, variant as "preview" | "display", bytes)).toBe(
      expected,
    );
  });
});

describe("admin artwork: access", () => {
  it("answers 404 for every route without the admin token", async () => {
    const env = makeEnv({ ANSWER_AGGREGATES: fakeD1([]).db as any });
    for (const [method, path] of [
      ["GET", "/api/admin/artwork/demand"],
      ["GET", "/api/admin/artwork/demand/identity"],
      ["GET", "/api/admin/artwork/reviews"],
      ["POST", "/api/admin/artwork/generate"],
      ["PUT", "/api/admin/artwork/assets/npc-fantasy-smith-03/display"],
    ]) {
      expect((await call(env, method, path, { auth: "wrong" })).status).toBe(
        404,
      );
    }
    expect(env.BUCKET.store.size).toBe(0);
  });
});

describe("admin artwork: demand", () => {
  it("returns every row in the export shape, bounded", async () => {
    const d1 = fakeD1([demandRow("s1", 9), demandRow("s2", 3)]);
    const env = makeEnv({ ANSWER_AGGREGATES: d1.db as any });
    const { status, body } = await call(
      env,
      "GET",
      "/api/admin/artwork/demand",
    );
    expect(status).toBe(200);
    expect(body.items.map((item: any) => item.signature)).toEqual(["s1", "s2"]);
    expect(body.items[0]).toMatchObject({
      type: "npc",
      observationCount: 9,
      outcome: "catalogue-gap",
      matcherVersion: 8,
    });
    expect(body.truncated).toBe(false);
    expect(d1.bound[0]).toEqual([5001]);
  });

  it("combines legacy and attributed rows and reconciles totals with D1", async () => {
    const sqlite = new DatabaseSync(":memory:");
    for (const name of [
      "0002_artwork_cue_demand.sql",
      "0003_artwork_demand_versions.sql",
      "0004_artwork_demand_outcomes.sql",
      "0005_artwork_demand_origin.sql",
      "0007_artwork_demand_vocabulary.sql",
    ])
      sqlite.exec(
        readFileSync(
          new URL(`../../migrations/${name}`, import.meta.url),
          "utf8",
        ),
      );
    const insert = (table: string, row: Record<string, unknown>) => {
      const keys = Object.keys(row);
      sqlite
        .prepare(
          `INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`,
        )
        .run(...(Object.values(row) as SQLInputValue[]));
    };
    const { unmapped_cues: _u, ...legacy } = demandRow("a".repeat(64), 4);
    insert("artwork_cue_demand", { ...legacy, unmapped_cues: "[]" });
    const v4 = (
      signature: string,
      hits: number,
      extra: Record<string, unknown>,
    ) =>
      insert("artwork_cue_demand_v4", {
        ...demandRow(signature, hits),
        environment: "production",
        requested_genre: "fantasy",
        ...extra,
      });
    v4("b".repeat(64), 40, {
      origin: "public-generator",
      signal_kind: "generated",
    });
    v4("c".repeat(64), 2, { origin: "adventure", signal_kind: "encountered" });
    v4("d".repeat(64), 9, {
      origin: "adventure",
      signal_kind: "encountered",
      display_status: "failed",
      selection_source: "catalogue",
    });
    const db = {
      prepare: (query: string) => ({
        bind: (...values: unknown[]) => ({
          run: async () => ({ success: true }),
          all: async <T>() => ({
            results: sqlite
              .prepare(query)
              .all(...(values as SQLInputValue[])) as T[],
          }),
        }),
      }),
    };
    const env = makeEnv({ ANSWER_AGGREGATES: db as any });
    const { status, body } = await call(
      env,
      "GET",
      "/api/admin/artwork/demand",
    );
    sqlite.close();
    expect(status).toBe(200);
    expect(body.protocolVersion).toBe(4);
    // Delivery events are reported beside demand, never inside it, so every
    // stored observation is accounted for exactly once.
    expect(body.totals).toEqual({
      generated: 40,
      encountered: 2,
      unknown: 4,
      attributed: 42,
      delivered: 9,
    });
    expect(body.items).toHaveLength(3);
    expect(body.truncated).toBe(false);
    expect(body.unmetTruncated).toBe(false);
    expect(
      body.items.some((item: any) => item.displayStatus === "failed"),
    ).toBe(false);
    expect(body.items[0]).toMatchObject({
      observationCount: 40,
      origin: "public-generator",
      signalKind: "generated",
      requestedGenre: "fantasy",
      effectiveQuality: "missing",
    });
    expect(body.items.find((item: any) => item.origin === null)).toMatchObject({
      observationCount: 4,
      signalKind: null,
    });
  });

  it("rejects invalid demand row limits in readAdminOriginRows", async () => {
    const d1 = fakeD1([]);
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(readAdminOriginRows(d1.db as any, bad)).rejects.toThrow(
        "Invalid demand row limit",
      );
    }
  });

  it("prioritizes unmet demand and cross-genre exact rows before exact matches under the 5,000-row cap while keeping full totals", async () => {
    const sqlite = new DatabaseSync(":memory:");
    for (const name of [
      "0002_artwork_cue_demand.sql",
      "0003_artwork_demand_versions.sql",
      "0004_artwork_demand_outcomes.sql",
      "0005_artwork_demand_origin.sql",
      "0007_artwork_demand_vocabulary.sql",
    ]) {
      sqlite.exec(
        readFileSync(
          new URL(`../../migrations/${name}`, import.meta.url),
          "utf8",
        ),
      );
    }
    const insertV4 = sqlite.prepare(
      `INSERT INTO artwork_cue_demand_v4 (
        signature,type,genre,known_cues,unmapped_cues,demographic_cues,matched_asset_id,
        hit_count,last_seen_at,catalogue_version,matcher_version,resolution_status,
        outcome,gap,candidate_quality,selection_source,selected_asset_type,display_status,
        origin,signal_kind,requested_genre,matched_genre,environment
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    const cat = "a".repeat(64);
    const sig = (prefix: string, i: number) =>
      `${prefix}${i.toString(16).padStart(64 - prefix.length, "0")}`;

    sqlite.exec("BEGIN");
    try {
      // 5,010 high-hit same-genre exact rows that previously starved unmet demand.
      for (let i = 0; i < 5010; i++) {
        insertV4.run(
          sig("1", i),
          "npc",
          "fantasy",
          '["smith"]',
          "[]",
          "[]",
          "npc-fantasy-smith-01",
          500 + (i % 10),
          "2026-12-01T10:00:00.000Z",
          cat,
          11,
          "catalogue-match",
          "exact",
          "none",
          "exact",
          "catalogue",
          "npc",
          "not-observed",
          "public-generator",
          "generated",
          "fantasy",
          "fantasy",
          "production",
        );
      }
      // High-hit delivery rows (loaded + failed) excluded from items, counted in totals.delivered.
      insertV4.run(
        sig("2", 1),
        "npc",
        "fantasy",
        '["smith"]',
        "[]",
        "[]",
        "npc-fantasy-smith-01",
        9000,
        "2026-12-01T10:00:00.000Z",
        cat,
        11,
        "catalogue-match",
        "exact",
        "none",
        "exact",
        "catalogue",
        "npc",
        "loaded",
        "adventure",
        "encountered",
        "fantasy",
        "fantasy",
        "production",
      );
      insertV4.run(
        sig("2", 2),
        "npc",
        "fantasy",
        '["smith"]',
        "[]",
        "[]",
        "npc-fantasy-smith-01",
        8000,
        "2026-12-01T10:00:00.000Z",
        cat,
        11,
        "catalogue-match",
        "exact",
        "none",
        "exact",
        "catalogue",
        "npc",
        "failed",
        "adventure",
        "encountered",
        "fantasy",
        "fantasy",
        "production",
      );
      // Low-hit unmet rows + cross-genre exact row that MUST survive the 5,000-row cap.
      insertV4.run(
        sig("3", 1),
        "npc",
        "fantasy",
        '["smith"]',
        "[]",
        "[]",
        null,
        2,
        "2026-12-01T10:00:00.000Z",
        cat,
        11,
        "no-match",
        "catalogue-gap",
        "catalogue-gap",
        "none",
        "none",
        null,
        "not-observed",
        "adventure",
        "encountered",
        "fantasy",
        null,
        "production",
      );
      insertV4.run(
        sig("3", 2),
        "npc",
        "science-fiction",
        '["innkeeper"]',
        "[]",
        "[]",
        "npc-sf-innkeeper-01",
        1,
        "2026-12-01T10:00:00.000Z",
        cat,
        11,
        "catalogue-match",
        "exact",
        "none",
        "exact",
        "catalogue",
        "npc",
        "not-observed",
        "public-generator",
        "generated",
        "cyberpunk",
        "science-fiction",
        "production",
      );
      sqlite.exec("COMMIT");
    } catch (cause) {
      sqlite.exec("ROLLBACK");
      throw cause;
    }

    const db = {
      prepare: (query: string) => ({
        bind: (...values: unknown[]) => ({
          run: async () => ({ success: true }),
          all: async <T>() => ({
            results: sqlite
              .prepare(query)
              .all(...(values as SQLInputValue[])) as T[],
          }),
        }),
      }),
    };
    const env = makeEnv({ ANSWER_AGGREGATES: db as any });
    const { status, body } = await call(
      env,
      "GET",
      "/api/admin/artwork/demand",
    );
    // Public /api/artwork-demand/v4 stays unchanged.
    const publicResp = await handleArtworkDemandGet(
      new Request("https://example.test/api/artwork-demand/v4?limit=5"),
      env as any,
    );
    const publicBody = (await publicResp.json()) as { items: any[] };
    sqlite.close();

    expect(status).toBe(200);
    expect(body.items).toHaveLength(5000);
    expect(body.truncated).toBe(true);
    expect(body.unmetTruncated).toBe(false);
    expect(
      body.items.some(
        (i: any) =>
          i.displayStatus === "loaded" || i.displayStatus === "failed",
      ),
    ).toBe(false);
    const returnedSignatures = new Set(body.items.map((i: any) => i.signature));
    expect(returnedSignatures.has(sig("3", 1))).toBe(true);
    expect(returnedSignatures.has(sig("3", 2))).toBe(true);
    expect(body.totals.delivered).toBe(17000);
    expect(body.totals.encountered).toBe(2);
    expect(body.totals.generated).toBeGreaterThan(2_500_000);
    // Public v4 endpoint still returns top hit_count first (no unmet-tier sorting).
    expect(publicResp.status).toBe(200);
    expect(publicBody.items[0].signature.startsWith("1")).toBe(true);
  });

  it("sets unmetTruncated=true and returns top 5,000 unmet rows when unmet demand exceeds 5,000", async () => {
    const sqlite = new DatabaseSync(":memory:");
    for (const name of [
      "0002_artwork_cue_demand.sql",
      "0003_artwork_demand_versions.sql",
      "0004_artwork_demand_outcomes.sql",
      "0005_artwork_demand_origin.sql",
      "0007_artwork_demand_vocabulary.sql",
    ]) {
      sqlite.exec(
        readFileSync(
          new URL(`../../migrations/${name}`, import.meta.url),
          "utf8",
        ),
      );
    }
    const insertV4 = sqlite.prepare(
      `INSERT INTO artwork_cue_demand_v4 (
        signature,type,genre,known_cues,unmapped_cues,demographic_cues,matched_asset_id,
        hit_count,last_seen_at,catalogue_version,matcher_version,resolution_status,
        outcome,gap,candidate_quality,selection_source,selected_asset_type,display_status,
        origin,signal_kind,requested_genre,matched_genre,environment
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    const cat = "a".repeat(64);
    const sig = (i: number) => i.toString(16).padStart(64, "0");

    sqlite.exec("BEGIN");
    try {
      for (let i = 1; i <= 5005; i++) {
        insertV4.run(
          sig(i),
          "npc",
          "fantasy",
          '["smith"]',
          "[]",
          "[]",
          null,
          i,
          "2026-12-01T10:00:00.000Z",
          cat,
          11,
          "no-match",
          "catalogue-gap",
          "catalogue-gap",
          "none",
          "none",
          null,
          "not-observed",
          "public-generator",
          "generated",
          "fantasy",
          null,
          "production",
        );
      }
      sqlite.exec("COMMIT");
    } catch (cause) {
      sqlite.exec("ROLLBACK");
      throw cause;
    }

    const db = {
      prepare: (query: string) => ({
        bind: (...values: unknown[]) => ({
          run: async () => ({ success: true }),
          all: async <T>() => ({
            results: sqlite
              .prepare(query)
              .all(...(values as SQLInputValue[])) as T[],
          }),
        }),
      }),
    };
    const { status, body } = await call(
      makeEnv({ ANSWER_AGGREGATES: db as any }),
      "GET",
      "/api/admin/artwork/demand",
    );
    sqlite.close();

    expect(status).toBe(200);
    expect(body.items).toHaveLength(5000);
    expect(body.truncated).toBe(true);
    expect(body.unmetTruncated).toBe(true);
    expect(body.items[0].observationCount).toBe(5005);
    expect(body.items[4999].observationCount).toBe(6);
  });

  it("reports a missing database", async () => {
    const env = makeEnv();
    const { status } = await call(env, "GET", "/api/admin/artwork/demand");
    expect(status).toBe(500);
  });
});

describe("admin artwork: reviews", () => {
  it("saves and returns review decisions", async () => {
    const env = makeEnv();
    const reviews = { "npc:fantasy:smith:human+smith:female": "approved" };
    const saved = await call(env, "PUT", "/api/admin/artwork/reviews", {
      json: { reviews },
    });
    expect(saved.body).toEqual({ reviews });
    expect((await call(env, "GET", "/api/admin/artwork/reviews")).body).toEqual(
      {
        reviews,
      },
    );
  });

  it("merges decisions from clients that started from the same snapshot", async () => {
    const env = makeEnv();
    await call(env, "PUT", "/api/admin/artwork/reviews", {
      json: { baseReviews: {}, reviews: { "npc:fantasy:a": "approved" } },
    });
    const second = await call(env, "PUT", "/api/admin/artwork/reviews", {
      json: { baseReviews: {}, reviews: { "npc:fantasy:b": "deferred" } },
    });
    expect(second.status).toBe(200);
    expect(second.body.reviews).toEqual({
      "npc:fantasy:a": "approved",
      "npc:fantasy:b": "deferred",
    });
    env.BUCKET.injectConflicts(1);
    const third = await call(env, "PUT", "/api/admin/artwork/reviews", {
      json: { baseReviews: {}, reviews: { "npc:fantasy:c": "rejected" } },
    });
    expect(third.status).toBe(200);
    expect(third.body.reviews).toEqual({
      "npc:fantasy:a": "approved",
      "npc:fantasy:b": "deferred",
      "npc:fantasy:c": "rejected",
    });
  });

  it("rejects oversized review JSON before parsing it", async () => {
    const response = await call(
      makeEnv(),
      "PUT",
      "/api/admin/artwork/reviews",
      {
        body: JSON.stringify({ reviews: {}, ignored: "x".repeat(300 * 1024) }),
      },
    );
    expect(response.status).toBe(413);
  });

  it("starts empty and rejects an invalid map without writing", async () => {
    const env = makeEnv();
    expect((await call(env, "GET", "/api/admin/artwork/reviews")).body).toEqual(
      {
        reviews: {},
      },
    );
    for (const reviews of [
      { "Bad Key!": "approved" },
      { key: "maybe" },
      null,
    ]) {
      const result = await call(env, "PUT", "/api/admin/artwork/reviews", {
        json: { reviews },
      });
      expect(result.status).toBe(400);
    }
    expect(env.BUCKET.store.size).toBe(0);
  });

  it("treats a damaged file as empty instead of failing", async () => {
    const env = makeEnv();
    await env.BUCKET.put("admin/artwork-curation/reviews.json", "{broken");
    expect((await call(env, "GET", "/api/admin/artwork/reviews")).body).toEqual(
      {
        reviews: {},
        damaged: true,
      },
    );
  });
});

describe("admin artwork: generate", () => {
  const request = (body: unknown) =>
    new Request("https://example.test/api/admin/artwork/generate", {
      method: "POST",
      body: JSON.stringify(body),
    });
  const valid = {
    prompt: "Painterly portrait of a female smith",
    orientation: "portrait",
    quality: "high",
    proposalKey: "npc:fantasy:smith:human+smith:female",
  };

  it("calls gpt-image-2 with the right size and returns the image", async () => {
    const env = makeEnv();
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [{ b64_json: "AAAA" }] })),
    );
    const response = await handleAdminArtworkGenerate(
      request(valid),
      env,
      fetchImpl as unknown as typeof fetch,
    );
    expect(await response.json()).toEqual({
      image: "AAAA",
      model: ARTWORK_IMAGE_MODEL,
    });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body))).toEqual({
      model: "gpt-image-2",
      prompt: valid.prompt,
      size: "1024x1536",
      quality: "high",
      n: 1,
    });
    const [entry] = auditActions(env);
    expect(entry).toMatchObject({
      action: "artwork.generate",
      target: { kind: "artwork", id: valid.proposalKey },
    });
    expect(JSON.stringify(entry)).not.toContain("AAAA");
  });

  it("uses the landscape size for environments", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [{ b64_json: "AAAA" }] })),
    );
    await handleAdminArtworkGenerate(
      request({ ...valid, orientation: "landscape" }),
      makeEnv(),
      fetchImpl as unknown as typeof fetch,
    );
    const [, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body)).size).toBe("1536x1024");
  });

  it("refuses without a key, and rejects bad input before calling out", async () => {
    const fetchImpl = vi.fn();
    const noKey = await handleAdminArtworkGenerate(
      request(valid),
      makeEnv({ OPENAI_API_KEY: undefined }),
      fetchImpl as unknown as typeof fetch,
    );
    expect(noKey.status).toBe(503);
    for (const body of [
      { ...valid, prompt: "" },
      { ...valid, prompt: "x".repeat(4001) },
      { ...valid, orientation: "square" },
      { ...valid, quality: "ultra" },
      { ...valid, proposalKey: "" },
    ]) {
      const response = await handleAdminArtworkGenerate(
        request(body),
        makeEnv(),
        fetchImpl as unknown as typeof fetch,
      );
      expect(response.status).toBe(400);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("passes on the image service's error without the API key", async () => {
    const env = makeEnv();
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { message: "Your prompt was rejected." } }),
          { status: 400 },
        ),
    );
    const response = await handleAdminArtworkGenerate(
      request(valid),
      env,
      fetchImpl as unknown as typeof fetch,
    );
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(text).toContain("Your prompt was rejected.");
    expect(text).not.toContain(OPENAI_KEY);
    expect(auditActions(env)).toEqual([]);
  });

  it("reports an unreachable service or an empty answer", async () => {
    const offline = vi.fn(async () => {
      throw new TypeError("network");
    });
    expect(
      (
        await handleAdminArtworkGenerate(
          request(valid),
          makeEnv(),
          offline as unknown as typeof fetch,
        )
      ).status,
    ).toBe(502);
    const slow = vi.fn(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });
    const timedOut = await handleAdminArtworkGenerate(
      request(valid),
      makeEnv(),
      slow as unknown as typeof fetch,
    );
    expect(timedOut.status).toBe(504);
    const [, init] = slow.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const empty = vi.fn(async () => new Response(JSON.stringify({ data: [] })));
    const response = await handleAdminArtworkGenerate(
      request(valid),
      makeEnv(),
      empty as unknown as typeof fetch,
    );
    expect(response.status).toBe(502);
  });

  it("passes request cancellation to the upstream image request", async () => {
    const controller = new AbortController();
    const env = makeEnv();
    const fetchImpl = vi.fn(
      async (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(new DOMException("cancelled", "AbortError"));
          });
          controller.abort();
        }),
    );
    const response = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify(valid),
        signal: controller.signal,
      }),
      env,
      fetchImpl as unknown as typeof fetch,
    );
    expect(response.status).toBe(499);
    expect(await response.json()).toEqual({
      error: { message: "Generation cancelled", code: "GENERATION_CANCELLED" },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(auditActions(env)).toEqual([]);
  });

  it("keeps GENERATE_TIMEOUT_MS below Cloudflare's 100s edge timeout and times out stalled fetches and JSON body reads with 504 UPSTREAM_TIMEOUT", async () => {
    expect(GENERATE_TIMEOUT_MS).toBe(85_000);
    expect(GENERATE_TIMEOUT_MS).toBeLessThan(100_000);

    const env = makeEnv();
    const stalledFetch = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(
              init.signal?.reason ?? new DOMException("aborted", "AbortError"),
            );
          });
        }),
    );
    const headerTimeout = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        headers: { Origin: "https://staging.codexcryptica.com" },
        body: JSON.stringify(valid),
      }),
      env,
      stalledFetch as unknown as typeof fetch,
      15,
    );
    expect(headerTimeout.status).toBe(504);
    expect(headerTimeout.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://staging.codexcryptica.com",
    );
    expect(await headerTimeout.json()).toEqual({
      error: {
        message: "The image service timed out.",
        code: "UPSTREAM_TIMEOUT",
      },
    });

    const stalledBodyFetch = vi.fn(async () => {
      const stream = new ReadableStream<Uint8Array>({
        start() {},
      });
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const bodyTimeout = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        headers: { Origin: "https://staging.codexcryptica.com" },
        body: JSON.stringify(valid),
      }),
      env,
      stalledBodyFetch as unknown as typeof fetch,
      15,
    );
    expect(bodyTimeout.status).toBe(504);
    expect(await bodyTimeout.json()).toEqual({
      error: {
        message: "The image service timed out.",
        code: "UPSTREAM_TIMEOUT",
      },
    });

    const controller = new AbortController();
    const cancelDuringBodyFetch = vi.fn(async () => {
      const stream = new ReadableStream<Uint8Array>({
        start() {
          setTimeout(() => controller.abort(), 5);
        },
      });
      return new Response(stream, { status: 200 });
    });
    const bodyCancelled = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify(valid),
        signal: controller.signal,
      }),
      env,
      cancelDuringBodyFetch as unknown as typeof fetch,
      1_000,
    );
    expect(bodyCancelled.status).toBe(499);
    expect(await bodyCancelled.json()).toEqual({
      error: { message: "Generation cancelled", code: "GENERATION_CANCELLED" },
    });
    expect(auditActions(env)).toEqual([]);
  });

  it("enforces ADMIN_ARTWORK_GENERATE_RATE_LIMITER with CORS-safe 429 RATE_LIMITED and runs auth before rate limiting", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const fetchImpl = vi.fn();
    const env = makeEnv({
      ALLOWED_ORIGINS: "https://staging.codexcryptica.com",
      ADMIN_ARTWORK_GENERATE_RATE_LIMITER: { limit },
    });

    // Unauthenticated callers still receive 404 before rate limiting runs.
    const unauth = await handleAdminRoutes(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        headers: {
          Authorization: "Bearer wrong",
          Origin: "https://staging.codexcryptica.com",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(valid),
      }),
      env,
      "/api/admin/artwork/generate",
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(unauth?.status).toBe(404);
    expect(limit).not.toHaveBeenCalled();

    // Authenticated requests hitting the limiter get CORS-safe 429 RATE_LIMITED.
    const limited = await handleAdminRoutes(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ADMIN_TOKEN}`,
          Origin: "https://staging.codexcryptica.com",
          "CF-Connecting-IP": "203.0.113.10",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(valid),
      }),
      env,
      "/api/admin/artwork/generate",
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(limited?.status).toBe(429);
    expect(limited?.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://staging.codexcryptica.com",
    );
    expect(limited?.headers.get("Retry-After")).toBe("60");
    expect(await limited?.json()).toEqual({
      error: {
        message:
          "Too many artwork generation requests. Please try again later.",
        code: "RATE_LIMITED",
      },
    });
    expect(limit).toHaveBeenCalledWith({ key: "203.0.113.10" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(auditActions(env)).toEqual([]);
  });

  it("records normalized, bounded actor from body reviewer or X-Admin-Actor header on artwork.generate", async () => {
    const env = makeEnv();
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [{ b64_json: "AAAA" }] })),
    );

    await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        headers: { "X-Admin-Actor": "Header Operator" },
        body: JSON.stringify({
          ...valid,
          reviewer: `  Mira\nVoss   ${"x".repeat(80)}`,
        }),
      }),
      env,
      fetchImpl as unknown as typeof fetch,
    );

    await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        headers: { "X-Admin-Actor": "  Alex\tRowan  " },
        body: JSON.stringify(valid),
      }),
      env,
      fetchImpl as unknown as typeof fetch,
    );

    const entries = auditActions(env);
    expect(entries).toHaveLength(2);
    const bodyActorEntry = entries.find((e) =>
      String(e.actor ?? "").startsWith("Mira Voss"),
    );
    const headerActorEntry = entries.find((e) => e.actor === "Alex Rowan");
    expect(bodyActorEntry?.actor).toHaveLength(64);
    expect(headerActorEntry).toMatchObject({
      action: "artwork.generate",
      actor: "Alex Rowan",
    });
  });

  it("reuses supplied visualIdentity without calling the text LLM, or enriches npcCandidate inline with fallback", async () => {
    const npcCandidate = {
      proposal: {
        key: "npc:fantasy:smith:smith:female",
        genre: "fantasy",
        archetype: "smith",
        requiredPrimary: ["smith"],
        requiredDemographic: ["female"],
        optionalCues: [],
      },
      composition: {
        pose: "side-tinkering",
        framing: "three-quarter",
        cameraAngle: "low-angle",
        expression: "focused-calm",
        age: "middle-aged",
        physique: "broad-stocky",
        genderPresentation: "female",
        lightingMood: "warm-ambient",
      },
    };
    const suppliedIdentity = {
      apparentAge: "late forties",
      physique: "broad-shouldered, sturdy build",
      presentation: "female",
      faceMorphology: "square jaw, warm hazel eyes",
      hairAndGrooming: "chestnut braid with an iron pin",
      complexionAndMarks: "soot-smudged olive skin",
      attireAndAccessories: "waxed leather apron over rolled linen tunic",
    };

    // 1. Supplied visualIdentity -> only calls images/generations (no chat/completions call)
    const reuseEnv = makeEnv();
    const reuseFetch = vi.fn(async (url: RequestInfo | URL) => {
      expect(String(url)).toContain("/v1/images/generations");
      return new Response(JSON.stringify({ data: [{ b64_json: "AQID" }] }));
    });
    const reuseRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify({
          ...valid,
          npcCandidate,
          visualIdentity: suppliedIdentity,
          visualIdentityMeta: {
            schemaVersion: 1,
            promptVersion: 1,
            source: "llm",
            model: "luna-fast",
          },
        }),
      }),
      reuseEnv,
      reuseFetch as unknown as typeof fetch,
    );
    expect(reuseRes.status).toBe(200);
    expect(await reuseRes.json()).toEqual({
      image: "AQID",
      model: ARTWORK_IMAGE_MODEL,
      visualIdentity: suppliedIdentity,
      identityMeta: {
        schemaVersion: 1,
        promptVersion: 1,
        source: "llm",
        model: "luna-fast",
      },
    });
    expect(reuseFetch).toHaveBeenCalledTimes(1);

    const contradictoryFetch = vi.fn();
    const contradictoryRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify({
          ...valid,
          npcCandidate,
          visualIdentity: {
            ...suppliedIdentity,
            apparentAge: "youthful early twenties",
          },
        }),
      }),
      makeEnv(),
      contradictoryFetch as unknown as typeof fetch,
    );
    expect(contradictoryRes.status).toBe(400);
    expect(await contradictoryRes.json()).toMatchObject({
      error: { code: "INVALID_VISUAL_IDENTITY" },
    });
    expect(contradictoryFetch).not.toHaveBeenCalled();

    // 2. npcCandidate without visualIdentity -> enriches inline via chat/completions then generates image
    const inlineEnv = makeEnv();
    const inlineFetch = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes("/v1/chat/completions")) {
        return new Response(
          JSON.stringify({
            choices: [
              { message: { content: JSON.stringify(suppliedIdentity) } },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ data: [{ b64_json: "BAUG" }] }));
    });
    const inlineRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify({
          ...valid,
          npcCandidate,
        }),
      }),
      inlineEnv,
      inlineFetch as unknown as typeof fetch,
    );
    expect(inlineRes.status).toBe(200);
    const inlineBody = await inlineRes.json();
    expect(inlineBody.image).toBe("BAUG");
    expect(inlineBody.visualIdentity).toEqual(suppliedIdentity);
    expect(inlineBody.identityMeta).toEqual({
      schemaVersion: 1,
      promptVersion: 2,
      source: "llm",
      model: "luna-fast",
    });
    expect(inlineBody.prompt).toContain("square jaw, warm hazel eyes");
    expect(inlineFetch).toHaveBeenCalledTimes(2);
    // Audit entry still omits identity/prompt prose
    expect(JSON.stringify(auditActions(inlineEnv))).not.toContain("square jaw");

    // 3. Inline enrichment failure never blocks gpt-image-2
    const fallbackEnv = makeEnv();
    const fallbackFetch = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes("/v1/chat/completions")) {
        return new Response("down", { status: 502 });
      }
      return new Response(JSON.stringify({ data: [{ b64_json: "BwgJ" }] }));
    });
    const fallbackRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify({
          ...valid,
          npcCandidate,
        }),
      }),
      fallbackEnv,
      fallbackFetch as unknown as typeof fetch,
    );
    expect(fallbackRes.status).toBe(200);
    expect(await fallbackRes.json()).toEqual({
      image: "BwgJ",
      model: ARTWORK_IMAGE_MODEL,
      visualIdentity: null,
      identityMeta: {
        schemaVersion: 1,
        promptVersion: 2,
        source: "fallback",
        fallbackReason: "upstream-error",
      },
      prompt: valid.prompt,
    });

    // 4. Apolonia identityContext preserved in both inline enrichment and inline fallback, and explicit conflict returns 400
    const apoloniaCandidate = {
      proposal: {
        key: "npc:contemporary:forensic-accountant:nationality:filipino",
        genre: "contemporary",
        archetype: "forensic-accountant",
        requiredPrimary: ["forensic-accountant"],
        requiredDemographic: ["adult", "female"],
        optionalCues: [],
        identityContext: {
          version: 1 as const,
          variantMode: "requested-identity" as const,
          signalOrigin: "public-generator" as const,
          representativeVariantSuggested: false,
          nonDeterministicContext: true as const,
          facets: {
            nationality: {
              requirement: "requested" as const,
              values: ["filipino"],
              status: "explicit" as const,
            },
            culturalHeritage: {
              requirement: "unknown" as const,
              values: [],
              status: "unspecified" as const,
            },
            complexion: {
              requirement: "requested" as const,
              value: "dark-brown",
              status: "explicit" as const,
            },
            hairColour: {
              requirement: "unknown" as const,
              values: [],
              status: "unspecified" as const,
            },
            hairTexture: {
              requirement: "unknown" as const,
              value: null,
              status: "unspecified" as const,
            },
          },
        },
      },
      composition: {
        ...npcCandidate.composition,
        age: "adult",
        physique: "lean-wiry",
      },
    };
    const conflictRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify({
          ...valid,
          npcCandidate: apoloniaCandidate,
          visualIdentity: {
            ...suppliedIdentity,
            apparentAge: "early thirties",
            physique: "lean build",
            complexionAndMarks: "pale porcelain skin",
          },
        }),
      }),
      makeEnv(),
      vi.fn() as unknown as typeof fetch,
    );
    expect(conflictRes.status).toBe(400);
    expect(await conflictRes.json()).toMatchObject({
      error: { code: "INVALID_VISUAL_IDENTITY" },
    });

    const apoloniaFallbackEnv = makeEnv();
    const apoloniaFallbackFetch = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes("/v1/chat/completions")) {
        return new Response("down", { status: 502 });
      }
      return new Response(JSON.stringify({ data: [{ b64_json: "CwsM" }] }));
    });
    const apoloniaFallbackRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify({
          ...valid,
          prompt:
            "Painterly tabletop RPG character illustration, vertical 3:4 portrait: forensic accountant.",
          npcCandidate: apoloniaCandidate,
        }),
      }),
      apoloniaFallbackEnv,
      apoloniaFallbackFetch as unknown as typeof fetch,
    );
    expect(apoloniaFallbackRes.status).toBe(200);
    const apoloniaFallbackBody = await apoloniaFallbackRes.json();
    expect(apoloniaFallbackBody.identityMeta.source).toBe("fallback");
    expect(apoloniaFallbackBody.prompt).toContain(
      "Filipino forensic accountant",
    );
    expect(apoloniaFallbackBody.prompt).toContain("dark brown complexion");
    expect(JSON.stringify(auditActions(apoloniaFallbackEnv))).not.toContain(
      "dark brown complexion",
    );
  });
});

describe("admin artwork: upload", () => {
  it("publishes a valid variant under its content hash", async () => {
    const env = makeEnv();
    const bytes = webp(768, 1024);
    const { status, body } = await call(
      env,
      "PUT",
      "/api/admin/artwork/assets/npc-fantasy-smith-03/display",
      { body: bytes },
    );
    expect(status).toBe(200);
    expect(body).toMatchObject({
      width: 768,
      height: 1024,
      bytes: bytes.length,
      existed: false,
    });
    expect(body.key).toBe(
      `adventure-artwork/npc-fantasy-smith-03-display-${body.sha256.slice(0, 12)}.webp`,
    );
    expect(body.url).toBe(`https://assets.codexcryptica.com/${body.key}`);
    expect(env.BUCKET.store.get(body.key)?.httpMetadata).toMatchObject({
      contentType: "image/webp",
      cacheControl: "public, max-age=31536000, immutable",
    });
    expect(auditActions(env).map((entry) => entry.action)).toEqual([
      "artwork.upload",
    ]);
    expect(auditActions(env)[0]).toMatchObject({
      action: "artwork.upload",
      target: { kind: "artwork", id: "npc-fantasy-smith-03-display" },
      key: body.key,
      sha256: body.sha256,
    });
    expect(auditActions(env)[0]).not.toHaveProperty("actor");
  });

  it("records normalized actor from X-Admin-Actor on artwork.upload", async () => {
    const env = makeEnv();
    const bytes = webp(768, 1024);
    const response = await handleAdminRoutes(
      new Request(
        "https://example.test/api/admin/artwork/assets/npc-fantasy-smith-04/display",
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${ADMIN_TOKEN}`,
            "X-Admin-Actor": "  Mira\tVoss  ",
          },
          body: bytes,
        },
      ),
      env,
      "/api/admin/artwork/assets/npc-fantasy-smith-04/display",
    );
    expect(response?.status).toBe(200);
    const payload = (await response?.json()) as { key: string; sha256: string };
    const [entry] = auditActions(env);
    expect(entry).toMatchObject({
      action: "artwork.upload",
      target: { kind: "artwork", id: "npc-fantasy-smith-04-display" },
      actor: "Mira Voss",
      key: payload.key,
      sha256: payload.sha256,
    });
  });

  it("is idempotent for identical bytes", async () => {
    const env = makeEnv();
    const bytes = webp(240, 320);
    const path = "/api/admin/artwork/assets/npc-fantasy-smith-03/preview";
    await call(env, "PUT", path, { body: bytes });
    const again = await call(env, "PUT", path, { body: bytes });
    expect(again.body.existed).toBe(true);
    expect(auditActions(env)).toHaveLength(1);
  });

  it("refuses an oversized declared body before reading it", async () => {
    const env = makeEnv();
    const response = await handleAdminRoutes(
      new Request(
        "https://example.test/api/admin/artwork/assets/loc-fantasy-forge-02/display",
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${ADMIN_TOKEN}`,
            "Content-Length": String(400 * 1024),
          },
          body: webp(1280, 720),
        },
      ),
      env,
      "/api/admin/artwork/assets/loc-fantasy-forge-02/display",
    );
    expect(response?.status).toBe(413);
    expect(env.BUCKET.store.size).toBe(0);
  });

  it("bounds upload bodies without a declared length", async () => {
    const env = makeEnv();
    const response = await call(
      env,
      "PUT",
      "/api/admin/artwork/assets/loc-fantasy-forge-02/display",
      { body: new Uint8Array(400 * 1024) },
    );
    expect(response.status).toBe(413);
    expect(env.BUCKET.store.size).toBe(0);
  });

  it("writes nothing for an invalid id, variant or image", async () => {
    const env = makeEnv();
    for (const [path, body] of [
      ["/api/admin/artwork/assets/Smith/display", webp(768, 1024)],
      ["/api/admin/artwork/assets/npc-fantasy-smith/display", webp(768, 1024)],
      [
        "/api/admin/artwork/assets/npc-fantasy-smith-03/original",
        webp(768, 1024),
      ],
      [
        "/api/admin/artwork/assets/npc-fantasy-smith-03/display",
        webp(1280, 720),
      ],
      [
        "/api/admin/artwork/assets/npc-fantasy-smith-03/display",
        new Uint8Array(50),
      ],
    ] as const) {
      const result = await call(env, "PUT", path, { body });
      expect(result.status).toBe(400);
    }
    expect(env.BUCKET.store.size).toBe(0);
  });
});

describe("admin artwork: identity demand", () => {
  function setupIdentityDb() {
    const sqlite = new DatabaseSync(":memory:");
    for (const name of [
      "0002_artwork_cue_demand.sql",
      "0003_artwork_demand_versions.sql",
      "0004_artwork_demand_outcomes.sql",
      "0005_artwork_demand_origin.sql",
      "0007_artwork_demand_vocabulary.sql",
      "0012_artwork_identity_demand.sql",
    ]) {
      sqlite.exec(
        readFileSync(
          new URL(`../../migrations/${name}`, import.meta.url),
          "utf8",
        ),
      );
    }
    const db = {
      prepare: (query: string) => ({
        bind: (...values: unknown[]) => ({
          run: async () => {
            sqlite.prepare(query).run(...(values as SQLInputValue[]));
            return { success: true };
          },
          all: async <T>() => ({
            results: sqlite
              .prepare(query)
              .all(...(values as SQLInputValue[])) as T[],
          }),
        }),
      }),
    };
    return { sqlite, db };
  }

  it("enforces thresholds, differencing-safe residual coarseItems, coverage units, 180-day purge, and filters", async () => {
    const { sqlite, db } = setupIdentityDb();
    try {
      const insertDemand = sqlite.prepare(
        `INSERT INTO artwork_identity_demand (day,environment,requested_genre,role_cue,outcome_bucket,facet,resolution,value,hit_count)
         VALUES (?,?,?,?,?,?,?,?,?)`,
      );
      const insertCoverage = sqlite.prepare(
        `INSERT INTO artwork_identity_coverage (day,environment,requested_genre,outcome_bucket,status,hit_count)
         VALUES (?,?,?,?,?,?)`,
      );
      const insertV4 = sqlite.prepare(
        `INSERT INTO artwork_cue_demand_v4 (
          signature,type,genre,known_cues,unmapped_cues,demographic_cues,matched_asset_id,
          hit_count,last_seen_at,catalogue_version,matcher_version,resolution_status,
          outcome,gap,candidate_quality,selection_source,selected_asset_type,display_status,
          origin,signal_kind,requested_genre,matched_genre,environment
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      );

      // Expired rows (> 180 days before 2026-12-14 -> cutoff is 2026-06-17).
      insertDemand.run(
        "2026-06-01",
        "production",
        "fantasy",
        "guard",
        "missing",
        "nationality",
        "explicit",
        "mexican",
        20,
      );
      insertCoverage.run(
        "2026-06-01",
        "production",
        "fantasy",
        "missing",
        "explicit",
        20,
      );

      // 1. Fine cell meeting >= 5 obs across >= 2 distinct days -> surfaced in `items`, EXCLUDED from `coarseItems`.
      insertDemand.run(
        "2026-12-10",
        "production",
        "fantasy",
        "guard",
        "missing",
        "nationality",
        "explicit",
        "filipino",
        3,
      );
      insertDemand.run(
        "2026-12-11",
        "production",
        "fantasy",
        "guard",
        "missing",
        "nationality",
        "explicit",
        "filipino",
        2,
      );

      // 2. Residual fine cells for the same (nationality, filipino) below 5/2 -> rolled up in `coarseItems` (total 5 across 2 days, NOT 10!).
      insertDemand.run(
        "2026-12-10",
        "production",
        "horror",
        "merchant",
        "partial",
        "nationality",
        "explicit",
        "filipino",
        3,
      );
      insertDemand.run(
        "2026-12-11",
        "production",
        "cyberpunk",
        "spy",
        "missing",
        "nationality",
        "explicit",
        "filipino",
        2,
      );

      // 3. Residual fine cells for (complexion, olive) below 5/2 even after coarse rollup (1 day, 4 obs) -> suppressed!
      insertDemand.run(
        "2026-12-11",
        "production",
        "fantasy",
        "guard",
        "missing",
        "complexion",
        "explicit",
        "olive",
        4,
      );

      // 4. Status rows: ambiguous hairColour meets (5, 2) -> statusSummary; contradictory hairTexture (1, 1) -> suppressed!
      insertDemand.run(
        "2026-12-10",
        "production",
        "fantasy",
        "guard",
        "missing",
        "hairColour",
        "ambiguous",
        "",
        2,
      );
      insertDemand.run(
        "2026-12-11",
        "production",
        "fantasy",
        "guard",
        "missing",
        "hairColour",
        "ambiguous",
        "",
        3,
      );
      insertDemand.run(
        "2026-12-11",
        "production",
        "fantasy",
        "guard",
        "missing",
        "hairTexture",
        "contradictory",
        "",
        1,
      );

      // Coverage rows (in observations) + historical public NPCs in v4 (say 25 total -> 10 explicit + 3 unspecified + 5 ambiguous + 1 contradictory = 19 -> 6 historicalUnknown).
      insertCoverage.run(
        "2026-12-11",
        "production",
        "fantasy",
        "missing",
        "explicit",
        5,
      );
      insertCoverage.run(
        "2026-12-11",
        "production",
        "horror",
        "partial",
        "explicit",
        3,
      );
      insertCoverage.run(
        "2026-12-11",
        "production",
        "cyberpunk",
        "missing",
        "explicit",
        2,
      );
      insertCoverage.run(
        "2026-12-11",
        "production",
        "fantasy",
        "missing",
        "unspecified",
        3,
      );
      insertCoverage.run(
        "2026-12-11",
        "production",
        "fantasy",
        "missing",
        "ambiguous",
        5,
      );
      insertCoverage.run(
        "2026-12-11",
        "production",
        "fantasy",
        "missing",
        "contradictory",
        1,
      );

      insertV4.run(
        "a".repeat(64),
        "npc",
        "fantasy",
        JSON.stringify(["guard", "human"]),
        "[]",
        "[]",
        null,
        20,
        "2026-12-11T10:00:00.000Z",
        "c".repeat(64),
        11,
        "no-match",
        "catalogue-gap",
        "catalogue-gap",
        "none",
        "none",
        null,
        "not-observed",
        "public-generator",
        "generated",
        "fantasy",
        null,
        "production",
      );
      insertV4.run(
        "b".repeat(64),
        "npc",
        "horror",
        JSON.stringify(["merchant", "human"]),
        "[]",
        "[]",
        null,
        3,
        "2026-12-11T10:00:00.000Z",
        "c".repeat(64),
        11,
        "no-match",
        "catalogue-gap",
        "partial",
        "none",
        "none",
        null,
        "not-observed",
        "public-generator",
        "generated",
        "horror",
        null,
        "production",
      );
      insertV4.run(
        "d".repeat(64),
        "npc",
        "cyberpunk",
        JSON.stringify(["spy", "human"]),
        "[]",
        "[]",
        null,
        2,
        "2026-12-11T10:00:00.000Z",
        "c".repeat(64),
        11,
        "no-match",
        "catalogue-gap",
        "catalogue-gap",
        "none",
        "none",
        null,
        "not-observed",
        "public-generator",
        "generated",
        "cyberpunk",
        null,
        "production",
      );

      const env = makeEnv({ ANSWER_AGGREGATES: db as any });
      const res = await handleAdminArtworkDemandIdentity(
        new Request("https://example.test/api/admin/artwork/demand/identity"),
        env,
        () => new Date("2026-12-14T00:00:00.000Z"),
      );
      expect(res.status).toBe(200);
      const body = await res.json();

      expect(body).toEqual({
        protocolVersion: 1,
        countUnit: "facet-observations",
        coverageCountUnit: "observations",
        thresholds: { minObservations: 5, minDays: 2 },
        retentionDays: 180,
        coverage: {
          explicit: 10,
          unspecified: 3,
          ambiguous: 5,
          contradictory: 1,
          historicalUnknown: 6,
        },
        items: [
          {
            requestedGenre: "fantasy",
            roleCue: "guard",
            facet: "nationality",
            value: "filipino",
            outcomeBucket: "missing",
            observationCount: 5,
            distinctDays: 2,
          },
        ],
        coarseItems: [
          {
            facet: "nationality",
            value: "filipino",
            observationCount: 5,
            distinctDays: 2,
          },
        ],
        statusSummary: [
          {
            facet: "hairColour",
            resolution: "ambiguous",
            observationCount: 5,
            distinctDays: 2,
          },
        ],
        suppressed: {
          cells: 2,
          observations: 5,
        },
        truncated: false,
      });

      // Expired rows older than 180 days must have been purged from SQLite.
      expect(
        sqlite
          .prepare(
            "SELECT * FROM artwork_identity_demand WHERE day = '2026-06-01'",
          )
          .all(),
      ).toEqual([]);

      // Filtering via route & query params.
      const stagingRes = await call(
        env,
        "GET",
        "/api/admin/artwork/demand/identity?environment=staging",
      );
      expect(stagingRes.status).toBe(200);
      expect(stagingRes.body.items).toEqual([]);
      expect(stagingRes.body.suppressed).toEqual({ cells: 0, observations: 0 });

      const adventureRes = await call(
        env,
        "GET",
        "/api/admin/artwork/demand/identity?origin=adventure",
      );
      expect(adventureRes.status).toBe(200);
      expect(adventureRes.body.items).toEqual([]);

      // Invalid filter values and unsupported methods fail closed.
      for (const badPath of [
        "/api/admin/artwork/demand/identity?environment=dev",
        "/api/admin/artwork/demand/identity?requestedGenre=invalid",
        "/api/admin/artwork/demand/identity?facet=ancestry",
        "/api/admin/artwork/demand/identity?outcomeBucket=bad",
        "/api/admin/artwork/demand/identity?unknown=1",
        "/api/admin/artwork/demand/identity?origin=public-generator&signalKind=encountered",
      ]) {
        expect((await call(env, "GET", badPath)).status).toBe(400);
      }
      expect(
        (await call(env, "POST", "/api/admin/artwork/demand/identity")).status,
      ).toBe(405);

      // Combined GET /api/admin/artwork/demand also includes identityDemand when 0012 exists.
      const combinedRes = await call(env, "GET", "/api/admin/artwork/demand");
      expect(combinedRes.status).toBe(200);
      expect(combinedRes.body.identityDemand).toBeDefined();
      expect(combinedRes.body.identityDemand.items).toHaveLength(1);
    } finally {
      sqlite.close();
    }
  });

  it("returns 500 on /demand/identity when migration 0012 is absent or D1 is missing", async () => {
    const noDbEnv = makeEnv({ ANSWER_AGGREGATES: undefined });
    const noDbRes = await call(
      noDbEnv,
      "GET",
      "/api/admin/artwork/demand/identity",
    );
    expect(noDbRes.status).toBe(500);

    const legacyEnv = makeEnv({ ANSWER_AGGREGATES: fakeD1([]).db as any });
    const missingTableRes = await call(
      legacyEnv,
      "GET",
      "/api/admin/artwork/demand/identity",
    );
    expect(missingTableRes.status).toBe(500);
  });
});
