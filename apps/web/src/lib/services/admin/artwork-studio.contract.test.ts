// @vitest-environment node
/**
 * Real cross-layer contract test (#5977 PR 1):
 * Public `POST /api/artwork-gaps` + `GET /api/artwork-catalogue` + CORS preflight
 * + `handleAdminRoutes` (`/gaps`, `/catalogue/assets`, `/generate`, `/assets/:id/:variant`, `/audit`)
 * + `ArtworkGapsService`, `ArtworkCatalogueService`, `ArtworkStudioService`,
 * and `publishStudioToCatalogue`, backed by SQLite D1 (`0008..0013`) and in-memory R2.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import type { OpenCatalogueAsset } from "@codex/adventure-artwork-engine/gaps-contract";
import type { AdminArtworkEnv } from "../../../../../workers/oracle-proxy/src/admin-artwork";
import { handleAdminRoutes } from "../../../../../workers/oracle-proxy/src/admin-routes";
import type { D1DatabaseLike } from "../../../../../workers/oracle-proxy/src/answer-aggregates";
import { handleArtworkCatalogueRoute } from "../../../../../workers/oracle-proxy/src/artwork-catalogue";
import { handleArtworkGapsRoute } from "../../../../../workers/oracle-proxy/src/artwork-gaps";
import { handleCorsPreflight } from "../../../../../workers/oracle-proxy/src/cors";
import type { Env } from "../../../../../workers/oracle-proxy/src/env";
import { Bucket } from "../../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";
import { ArtworkCatalogueService } from "./artwork-catalogue";
import { ArtworkGapsService } from "./artwork-gaps";
import {
  ArtworkStudioService,
  gapToStudioSeed,
  housePrompt,
  nextFreeId,
  publishStudioToCatalogue,
  type StudioGeneratedMeta,
} from "./artwork-studio";

const ADMIN_TOKEN = "studio-contract-admin-token";
const WORKER_BASE = "https://oracle-proxy.test";
const PROD_ORIGIN = "https://codexcryptica.com";
const STAGING_ORIGIN = "https://staging.codexcryptica.com";
const MIGRATIONS = [
  "0008_artwork_vocabulary_admin.sql",
  "0009_artwork_catalogue_assets.sql",
  "0010_artwork_catalogue_source.sql",
  "0013_artwork_gaps.sql",
  "0017_artwork_gap_cue_categories.sql",
];

const openDbs: DatabaseSync[] = [];
afterEach(() => openDbs.splice(0).forEach((db) => db.close()));

function makeWebp(width: number, height: number): Blob {
  const bytes = new Uint8Array(2048);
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
  bytes[20] = 0x30;
  bytes.set([0x9d, 0x01, 0x2a], 23);
  bytes[26] = width & 0xff;
  bytes[27] = (width >> 8) & 0x3f;
  bytes[28] = height & 0xff;
  bytes[29] = (height >> 8) & 0x3f;
  bytes[30] = 0x01;
  return new Blob([bytes], { type: "image/webp" });
}

function makeD1(): D1DatabaseLike & { sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(":memory:");
  openDbs.push(sqlite);
  for (const name of MIGRATIONS) {
    sqlite.exec(
      readFileSync(
        new URL(
          `../../../../../workers/oracle-proxy/migrations/${name}`,
          import.meta.url,
        ),
        "utf8",
      ),
    );
  }
  return {
    sqlite,
    prepare(query) {
      const stmt = sqlite.prepare(query);
      return {
        bind(...values) {
          const args = values as SQLInputValue[];
          const exec = () => {
            const result = stmt.run(...args);
            return { success: true, meta: { changes: Number(result.changes) } };
          };
          return {
            exec,
            run: async () => exec(),
            all: async <T>() => ({ results: stmt.all(...args) as T[] }),
          };
        },
      };
    },
  };
}

function makeHarness(
  opts: {
    rateLimited?: boolean;
    clock?: () => string;
    openAiFetch?: typeof fetch;
  } = {},
) {
  const bucket = new Bucket();
  const db = makeD1();
  const now = opts.clock ?? (() => "2026-12-14T12:00:00.000Z");
  const env = {
    BUCKET: bucket,
    ANSWER_AGGREGATES: db,
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    OPENAI_API_KEY: "sk-studio-contract",
    ALLOWED_ORIGINS: `${PROD_ORIGIN},${STAGING_ORIGIN}`,
    PUBLISH_WRITE_RATE_LIMITER: {
      limit: vi.fn(async () => ({ success: !opts.rateLimited })),
    },
  } as unknown as Env & AdminArtworkEnv;

  const browserFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    if (!headers.has("Origin")) headers.set("Origin", STAGING_ORIGIN);
    const origin = headers.get("Origin")!;
    const reqHeaders = [...headers.keys()].filter(
      (k) =>
        !["accept", "accept-language", "content-language", "origin"].includes(
          k,
        ),
    );

    const preflight = handleCorsPreflight(
      new Request(url, {
        method: "OPTIONS",
        headers: {
          Origin: origin,
          "Access-Control-Request-Method": method,
          ...(reqHeaders.length
            ? { "Access-Control-Request-Headers": reqHeaders.join(", ") }
            : {}),
        },
      }),
      env,
    );
    if (preflight.headers.get("Access-Control-Allow-Origin") !== origin) {
      throw new TypeError(`CORS preflight failed for ${origin}`);
    }

    const request = new Request(url, { ...init, method, headers });
    const response =
      (await handleArtworkGapsRoute(request, env, url.pathname, { now })) ??
      (await handleArtworkCatalogueRoute(request, env, url.pathname)) ??
      (await handleAdminRoutes(request, env, url.pathname, {
        fetchImpl: opts.openAiFetch,
        now: () => new Date(now()),
      }));
    if (!response) throw new Error(`Unhandled route: ${url.pathname}`);
    return response;
  };

  return { env, bucket, db, browserFetch };
}

describe("KISS artwork gaps, Studio publish & D1 catalogue cross-layer contract (#5977 PR 1)", () => {
  it("flows end-to-end: public gap report -> admin gap list -> Studio generate/upload/publish -> gap resolved & preserved -> public catalogue ETag/304 & withdrawal", async () => {
    const openAiFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/images/generations")) {
        return new Response(
          JSON.stringify({ data: [{ b64_json: btoa("generated-png") }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected upstream URL: ${url}`);
    });

    let clock = "2026-12-14T10:00:00.000Z";
    const { env, db, browserFetch } = makeHarness({
      clock: () => clock,
      openAiFetch: openAiFetch as unknown as typeof fetch,
    });

    // 1. Public catalogue initially exposes seedArtwork with ETag + 304 revalidation
    const cat1 = await handleArtworkCatalogueRoute(
      new Request(`${WORKER_BASE}/api/artwork-catalogue`, {
        headers: { Origin: PROD_ORIGIN },
      }),
      env,
      "/api/artwork-catalogue",
    );
    expect(cat1?.status).toBe(200);
    expect(cat1?.headers.get("Cache-Control")).toBe(
      "public, max-age=60, stale-while-revalidate=300",
    );
    const etag1 = cat1?.headers.get("ETag");
    expect(etag1).toBeTruthy();
    const cat1Body = (await cat1!.json()) as {
      count: number;
      assets: OpenCatalogueAsset[];
    };
    expect(cat1Body.count).toBe(seedArtwork.length);

    const cat304 = await handleArtworkCatalogueRoute(
      new Request(`${WORKER_BASE}/api/artwork-catalogue`, {
        headers: { Origin: PROD_ORIGIN, "If-None-Match": etag1! },
      }),
      env,
      "/api/artwork-catalogue",
    );
    expect(cat304?.status).toBe(304);

    // 2. Public generator reports a missing gap twice from production
    const gapPayload = {
      type: "location",
      genre: "fantasy",
      requestedCues: ["lantern-alley", "cobblestone"],
      outcome: "missing",
    };
    for (let i = 0; i < 2; i += 1) {
      const gapRes = await handleArtworkGapsRoute(
        new Request(`${WORKER_BASE}/api/artwork-gaps`, {
          method: "POST",
          headers: { Origin: PROD_ORIGIN, "Content-Type": "application/json" },
          body: JSON.stringify(gapPayload),
        }),
        env,
        "/api/artwork-gaps",
        { now: () => clock },
      );
      expect(gapRes?.status).toBe(200);
    }

    // 3. Admin console fetches gaps via ArtworkGapsService (over CORS preflight)
    const gapsService = new ArtworkGapsService(browserFetch, WORKER_BASE);
    const catalogueService = new ArtworkCatalogueService(
      browserFetch,
      WORKER_BASE,
    );
    const studioService = new ArtworkStudioService(browserFetch, WORKER_BASE);

    const openGaps = await gapsService.list(ADMIN_TOKEN, {
      status: "open",
      environment: "production",
    });
    expect(openGaps.totals).toEqual({ openCount: 1, openHits: 2 });
    const gap = openGaps.items[0]!;
    expect(gap.requestedCues).toEqual(["cobblestone", "lantern-alley"]);

    // 4. Studio generate -> R2 upload -> D1 save -> gap auto-resolved
    clock = "2026-12-14T11:00:00.000Z";
    const seed = gapToStudioSeed(gap);
    const prompt = housePrompt(seed);
    const generated = await studioService.generate(ADMIN_TOKEN, {
      prompt,
      orientation: "landscape",
      quality: "high",
      proposalKey: seed.key,
      reviewer: "Mira",
    });
    expect(generated.image).toBe(btoa("generated-png"));

    const existingIds = new Set(
      (await catalogueService.list(ADMIN_TOKEN)).items.map(
        (row) => row.assetId,
      ),
    );
    const newId = nextFreeId(seed, existingIds);
    expect(newId).toBe("loc-fantasy-cobblestone-lantern-alley-01");

    const meta: StudioGeneratedMeta = {
      prompt,
      model: generated.model ?? "gpt-image-2",
      composition: null,
      chips: null,
      visualIdentity: null,
      intendedIdentity: null,
    };
    const previewBlob = makeWebp(320, 180);
    const displayBlob = makeWebp(1280, 720);
    const published = await publishStudioToCatalogue({
      studioService,
      catalogueService,
      gapsService,
      token: ADMIN_TOKEN,
      seed,
      id: newId,
      alt: "Lantern-lit fantasy cobblestone alley.",
      variants: {
        preview: {
          blob: previewBlob,
          bytes: previewBlob.size,
          width: 320,
          height: 180,
        },
        display: {
          blob: displayBlob,
          bytes: displayBlob.size,
          width: 1280,
          height: 720,
        },
      },
      meta,
      identityReview: null,
      reviewer: "Mira",
      date: "2026-12-14",
    });
    expect(published.gapResolved).toBe(true);
    expect(published.revision).toBe(1);

    // 5. Gap status is now 'resolved', and repeat hits increment hits WITHOUT reopening
    const afterOpen = await gapsService.list(ADMIN_TOKEN, { status: "open" });
    expect(afterOpen.items).toHaveLength(0);

    clock = "2026-12-14T12:00:00.000Z";
    await handleArtworkGapsRoute(
      new Request(`${WORKER_BASE}/api/artwork-gaps`, {
        method: "POST",
        headers: { Origin: PROD_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify(gapPayload),
      }),
      env,
      "/api/artwork-gaps",
      { now: () => clock },
    );
    const resolvedGaps = await gapsService.list(ADMIN_TOKEN, {
      status: "resolved",
    });
    expect(resolvedGaps.items[0]).toMatchObject({
      gapKey: gap.gapKey,
      status: "resolved",
      hits: 3,
    });

    // 6. Public catalogue now includes the open-cue studio asset and busts old ETag
    const cat2 = await handleArtworkCatalogueRoute(
      new Request(`${WORKER_BASE}/api/artwork-catalogue`, {
        headers: { Origin: PROD_ORIGIN, "If-None-Match": etag1! },
      }),
      env,
      "/api/artwork-catalogue",
    );
    expect(cat2?.status).toBe(200);
    expect(cat2?.headers.get("ETag")).not.toBe(etag1);
    const cat2Body = (await cat2!.json()) as {
      count: number;
      assets: OpenCatalogueAsset[];
    };
    expect(cat2Body.count).toBe(seedArtwork.length + 1);
    expect(cat2Body.assets.some((a) => a.id === newId)).toBe(true);

    // 7. Withdrawing removes asset from public catalogue; DELETE removes it from D1
    const savedWithdrawn = await catalogueService.save(
      ADMIN_TOKEN,
      { ...published.asset, withdrawn: true },
      { reviewer: "Mira", expectedRevision: 1 },
    );
    expect(savedWithdrawn.revision).toBe(2);

    const catAfterWithdraw = await handleArtworkCatalogueRoute(
      new Request(`${WORKER_BASE}/api/artwork-catalogue`, {
        headers: { Origin: PROD_ORIGIN },
      }),
      env,
      "/api/artwork-catalogue",
    );
    const withdrawnBody = (await catAfterWithdraw!.json()) as {
      assets: OpenCatalogueAsset[];
    };
    expect(withdrawnBody.assets.some((a) => a.id === newId)).toBe(false);

    await catalogueService.remove(ADMIN_TOKEN, newId, {
      reviewer: "Mira",
      expectedRevision: 2,
    });
    const remaining = db.sqlite
      .prepare(
        "SELECT asset_id FROM artwork_catalogue_assets WHERE asset_id = ?",
      )
      .all(newId);
    expect(remaining).toHaveLength(0);
  });

  it("enforces negative paths: 400 invalid cue / missing R2 bytes, 403 bad origin, 404 bad admin token, 409 revision conflict, 413 oversized, 429 rate limit", async () => {
    const { env, browserFetch } = makeHarness();
    const gapsService = new ArtworkGapsService(browserFetch, WORKER_BASE);
    const catalogueService = new ArtworkCatalogueService(
      browserFetch,
      WORKER_BASE,
    );

    // 403 disallowed origin on public gap ingest
    const badOriginRes = await handleArtworkGapsRoute(
      new Request(`${WORKER_BASE}/api/artwork-gaps`, {
        method: "POST",
        headers: {
          Origin: "https://evil.example",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          type: "npc",
          genre: "fantasy",
          requestedCues: ["guard"],
          outcome: "missing",
        }),
      }),
      env,
      "/api/artwork-gaps",
    );
    expect(badOriginRes?.status).toBe(403);

    // 413 oversized body (> 4096 bytes)
    const oversizedRes = await handleArtworkGapsRoute(
      new Request(`${WORKER_BASE}/api/artwork-gaps`, {
        method: "POST",
        headers: { Origin: PROD_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "npc",
          genre: "fantasy",
          requestedCues: ["a".repeat(4200)],
          outcome: "missing",
        }),
      }),
      env,
      "/api/artwork-gaps",
    );
    expect(oversizedRes?.status).toBe(413);

    // 429 rate-limited gap report
    const rateHarness = makeHarness({ rateLimited: true });
    const rateRes = await handleArtworkGapsRoute(
      new Request(`${WORKER_BASE}/api/artwork-gaps`, {
        method: "POST",
        headers: { Origin: PROD_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "npc",
          genre: "fantasy",
          requestedCues: ["guard"],
          outcome: "missing",
        }),
      }),
      rateHarness.env,
      "/api/artwork-gaps",
    );
    expect(rateRes?.status).toBe(429);

    // 404 bad admin token masks admin endpoints
    await expect(gapsService.list("wrong-token")).rejects.toMatchObject({
      status: 404,
    });
    await expect(catalogueService.list("")).rejects.toMatchObject({
      status: 404,
    });

    // 400 invalid cue / missing R2 bytes on PUT /api/admin/artwork/catalogue/assets/:id
    const guard = structuredClone(seedArtwork[0]!) as OpenCatalogueAsset;
    await expect(
      catalogueService.save(ADMIN_TOKEN, {
        ...guard,
        primaryCues: ["Bad Cue!"],
      }),
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      catalogueService.save(ADMIN_TOKEN, {
        ...guard,
        id: "loc-fantasy-unbacked-01",
        type: "location",
        demographicCues: undefined,
        featureCues: undefined,
        variants: {
          preview: {
            ...guard.variants.preview,
            url: "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-unbacked-01-preview-missing.webp",
          },
          display: {
            ...guard.variants.display,
            url: "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-unbacked-01-display-missing.webp",
          },
        },
      }),
    ).rejects.toMatchObject({ status: 400 });

    // 409 expectedRevision conflict on PUT and DELETE
    await catalogueService.save(ADMIN_TOKEN, {
      ...guard,
      alt: "Updated guard portrait.",
    });
    await expect(
      catalogueService.save(
        ADMIN_TOKEN,
        { ...guard, alt: "Stale write" },
        { expectedRevision: 0 },
      ),
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      catalogueService.remove(ADMIN_TOKEN, guard.id, { expectedRevision: 0 }),
    ).rejects.toMatchObject({ status: 409 });
  });
});
