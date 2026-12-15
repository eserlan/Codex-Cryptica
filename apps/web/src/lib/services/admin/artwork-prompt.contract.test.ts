/**
 * Cross-layer contract test (#5983): wires Studio helpers + `ArtworkStudioService`
 * + `ArtworkCatalogueService` through CORS preflight & `handleAdminRoutes`
 * (`/prompt`, `/generate`, `/assets`, `/catalogue/assets`) backed by
 * in-memory R2 and `node:sqlite` D1.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { parseCatalogue } from "@codex/adventure-artwork-engine";
import {
  handleAdminRoutes,
  type AdminRouteDeps,
} from "../../../../../workers/oracle-proxy/src/admin-routes";
import type { AdminArtworkEnv } from "../../../../../workers/oracle-proxy/src/admin-artwork";
import { handleCorsPreflight } from "../../../../../workers/oracle-proxy/src/cors";
import { Bucket } from "../../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";
import { ArtworkCatalogueService } from "./artwork-catalogue";
import {
  ArtworkStudioService,
  buildNonNpcPromptCandidate,
  buildStudioCatalogueAsset,
  gapToStudioSeed,
  housePrompt,
  nextFreeId,
  suggestedAlt,
  type StudioSeed,
} from "./artwork-studio";
import { studioIdProblem } from "./artwork-studio-flow";

const ADMIN_TOKEN = "contract-admin-token";
const OPENAI_KEY = "sk-contract-test";
const WORKER_BASE = "https://oracle-proxy.test";
const ORIGIN = "https://staging.codexcryptica.com";
const MIGRATIONS = [
  "0008_artwork_vocabulary_admin.sql",
  "0009_artwork_catalogue_assets.sql",
  "0010_artwork_catalogue_source.sql",
  "0013_artwork_gaps.sql",
  "0017_artwork_gap_cue_categories.sql",
];

const MONSTER_SEED: StudioSeed = {
  key: "gap:monster-basilisk",
  type: "monster",
  genre: "fantasy",
  primaryCues: ["basilisk"],
  demographicCues: [],
  settingCues: ["cavern"],
  moodCues: ["menacing"],
  timeCues: ["underground"],
  featureCues: [],
  excludes: ["wings"],
};

const ENHANCED_MONSTER_PROMPT =
  "Painterly tabletop RPG creature illustration, vertical 3:4 portrait with a clear full-body silhouette: A stone-scaled eight-legged basilisk crouching across damp cavern slate, jagged dorsal spines, mineral-crusted hide, pale milky eyes and forked tongue, coiled tail gripping wet limestone boulders, dim bioluminescent rim light. Cohesive fantasy palette. No text, watermarks, borders or UI.";

function makeWebp(width: number, height: number, length = 2000): Blob {
  const bytes = new Uint8Array(Math.max(length, 32));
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

function makeD1Sqlite() {
  const sqlite = new DatabaseSync(":memory:");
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
  const bind =
    (query: string) =>
    (...values: unknown[]) => {
      const args = values as SQLInputValue[];
      const exec = () => {
        const result = sqlite.prepare(query).run(...args);
        return { success: true, meta: { changes: Number(result.changes) } };
      };
      return {
        exec,
        run: async () => exec(),
        all: async <T>() => ({
          results: sqlite.prepare(query).all(...args) as T[],
        }),
      };
    };
  const db = {
    prepare: (query: string) => ({
      bind: (...values: unknown[]) => bind(query)(...values),
    }),
    batch: async (statements: { exec: () => unknown }[]) => {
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
  return { sqlite, db };
}

function makeEnv(overrides: Partial<AdminArtworkEnv> = {}) {
  const bucket = new Bucket();
  const { sqlite, db } = makeD1Sqlite();
  const env = {
    BUCKET: bucket,
    ANSWER_AGGREGATES: db,
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    OPENAI_API_KEY: OPENAI_KEY,
    ALLOWED_ORIGINS: ORIGIN,
    ...overrides,
  } as unknown as AdminArtworkEnv;
  return { env, bucket, sqlite };
}

function browserCorsFetch(
  env: AdminArtworkEnv,
  deps?: AdminRouteDeps,
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    const requestHeaders = new Headers(init?.headers);
    const requestedHeaders = [...requestHeaders.keys()].filter(
      (name) =>
        !["accept", "accept-language", "content-language", "origin"].includes(
          name,
        ),
    );
    requestHeaders.set("Origin", ORIGIN);
    const preflightResponse = handleCorsPreflight(
      new Request(url, {
        method: "OPTIONS",
        headers: {
          Origin: ORIGIN,
          "Access-Control-Request-Method": method,
          ...(requestedHeaders.length
            ? { "Access-Control-Request-Headers": requestedHeaders.join(", ") }
            : {}),
        },
      }),
      env,
    );
    if (
      preflightResponse.headers.get("Access-Control-Allow-Origin") !== ORIGIN
    ) {
      throw new TypeError("CORS preflight failed");
    }
    const signal = init?.signal;
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException("Aborted", "AbortError");
    }
    const response = await new Promise<Response | null>((resolve, reject) => {
      const onAbort = () =>
        reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
      signal?.addEventListener("abort", onAbort, { once: true });
      handleAdminRoutes(
        new Request(url, { ...init, method, headers: requestHeaders }),
        env,
        url.pathname,
        deps,
      )
        .then(resolve, reject)
        .finally(() => signal?.removeEventListener("abort", onAbort));
    });
    if (!response) throw new Error(`Unhandled route ${url.pathname}`);
    if (response.headers.get("Access-Control-Allow-Origin") !== ORIGIN) {
      throw new TypeError("CORS response missing Access-Control-Allow-Origin");
    }
    return response;
  }) as typeof fetch;
}

async function listAuditEntries(
  bucket: Bucket,
): Promise<Record<string, unknown>[]> {
  const listed = await bucket.list({ prefix: "moderation/audit/" });
  const rows: Record<string, unknown>[] = [];
  for (const obj of listed.objects) {
    const raw = await (await bucket.get(obj.key))!.text();
    for (const line of raw.split("\n")) {
      if (line.trim()) rows.push(JSON.parse(line));
    }
  }
  return rows;
}

describe("Non-NPC prompt enhancement cross-layer contract (#5983)", () => {
  it("enhances /prompt over real CORS, writes metadata-only audit log, and preserves enhanced prompt through /generate -> R2 -> D1", async () => {
    const { env, bucket, sqlite } = makeEnv();
    const capturedImagePrompts: string[] = [];
    let chatCalls = 0;

    const upstreamFetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).includes("/v1/chat/completions")) {
          chatCalls += 1;
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      prompt: ENHANCED_MONSTER_PROMPT,
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        const imageBody = JSON.parse(String(init?.body ?? "{}"));
        capturedImagePrompts.push(imageBody.prompt);
        return new Response(JSON.stringify({ data: [{ b64_json: "AQID" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    );

    const corsFetch = browserCorsFetch(env, {
      fetchImpl: upstreamFetch as unknown as typeof fetch,
    });
    const studioService = new ArtworkStudioService(corsFetch, WORKER_BASE);
    const catalogueService = new ArtworkCatalogueService(
      corsFetch,
      WORKER_BASE,
    );

    const candidate = buildNonNpcPromptCandidate(
      MONSTER_SEED,
      housePrompt(MONSTER_SEED),
      false,
    )!;
    const enhanced = await studioService.enhancePrompt(ADMIN_TOKEN, {
      ...candidate,
      reviewer: "Mira Voss",
    });
    expect(enhanced).toEqual({
      status: "ready",
      prompt: ENHANCED_MONSTER_PROMPT,
      meta: { promptVersion: 1, source: "llm", model: "luna-fast" },
    });
    expect(chatCalls).toBe(1);

    // Generating with promptMeta skips redundant LLM call
    const generated = await studioService.generate(ADMIN_TOKEN, {
      prompt: enhanced.prompt!,
      orientation: "portrait",
      quality: "high",
      proposalKey: MONSTER_SEED.key,
      reviewer: "Mira Voss",
      promptMeta: enhanced.meta,
    });
    expect(chatCalls).toBe(1);
    expect(capturedImagePrompts).toEqual([ENHANCED_MONSTER_PROMPT]);
    expect(generated.promptMeta).toEqual(enhanced.meta);

    // Upload variants & save to D1 SQLite without modifying OpenCatalogueAssetSchema
    const assetId = nextFreeId(MONSTER_SEED, new Set());
    const preview = await studioService.uploadVariant(
      ADMIN_TOKEN,
      assetId,
      "preview",
      makeWebp(240, 320),
      "Mira Voss",
    );
    const display = await studioService.uploadVariant(
      ADMIN_TOKEN,
      assetId,
      "display",
      makeWebp(768, 1024),
      "Mira Voss",
    );
    const asset = buildStudioCatalogueAsset({
      seed: MONSTER_SEED,
      id: assetId,
      alt: "Stone-scaled cavern basilisk.",
      prompt: enhanced.prompt!,
      model: generated.model,
      reviewer: "Mira Voss",
      date: "2026-12-15",
      preview,
      display,
    });
    await catalogueService.save(ADMIN_TOKEN, asset, { reviewer: "Mira Voss" });

    const listed = await catalogueService.list(ADMIN_TOKEN);
    const saved = listed.items.find((row) => row.assetId === assetId)!.asset;
    expect(saved.provenance.prompt).toBe(ENHANCED_MONSTER_PROMPT);
    expect(parseCatalogue([saved])).toHaveLength(1);

    const audits = await listAuditEntries(bucket);
    const promptAudit = audits.find((a) => a.action === "artwork.prompt");
    expect(promptAudit).toMatchObject({
      action: "artwork.prompt",
      target: { kind: "artwork", id: MONSTER_SEED.key },
      actor: "Mira Voss",
    });
    expect(JSON.stringify(promptAudit)).not.toContain("stalagmites");
    expect(JSON.stringify(promptAudit)).not.toContain("cave-stalker");
    expect(JSON.stringify(promptAudit)).not.toContain("eight-legged");
    sqlite.close();
  });

  it("handles inline generation enhancement, fallback, and operator AbortSignal over real CORS", async () => {
    const { env, sqlite } = makeEnv();
    let chatCalls = 0;
    const upstreamFetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).includes("/v1/chat/completions")) {
          chatCalls += 1;
          if (chatCalls === 1) {
            return new Response(
              JSON.stringify({
                choices: [
                  {
                    message: {
                      content: JSON.stringify({
                        prompt: ENHANCED_MONSTER_PROMPT,
                      }),
                    },
                  },
                ],
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          return new Response("down", { status: 502 });
        }
        const body = JSON.parse(String(init?.body ?? "{}"));
        return new Response(
          JSON.stringify({ data: [{ b64_json: btoa(body.prompt) }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    );

    const corsFetch = browserCorsFetch(env, {
      fetchImpl: upstreamFetch as unknown as typeof fetch,
    });
    const studioService = new ArtworkStudioService(corsFetch, WORKER_BASE);

    const basePrompt = housePrompt(MONSTER_SEED);
    // 1. Direct generate enhances inline and returns updated prompt + promptMeta
    const first = await studioService.generate(ADMIN_TOKEN, {
      prompt: basePrompt,
      orientation: "portrait",
      quality: "high",
      proposalKey: MONSTER_SEED.key,
      promptCandidate: buildNonNpcPromptCandidate(
        MONSTER_SEED,
        basePrompt,
        false,
      ),
    });
    expect(first.prompt).toBe(ENHANCED_MONSTER_PROMPT);
    expect(first.promptMeta).toEqual({
      promptVersion: 1,
      source: "llm",
      model: "luna-fast",
    });

    // 2. Fallback during inline generate uses basePrompt without blocking image generation
    const fallback = await studioService.generate(ADMIN_TOKEN, {
      prompt: basePrompt,
      orientation: "portrait",
      quality: "high",
      proposalKey: MONSTER_SEED.key,
      promptCandidate: buildNonNpcPromptCandidate(
        MONSTER_SEED,
        basePrompt,
        false,
      ),
    });
    expect(fallback.prompt).toBeUndefined();
    expect(fallback.promptMeta).toEqual({
      promptVersion: 1,
      source: "fallback",
      fallbackReason: "upstream-error",
    });
    expect(atob(fallback.image)).toBe(basePrompt);

    // 3. Operator AbortSignal aborts /prompt cleanly
    const abortController = new AbortController();
    const pendingFetch = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    const abortService = new ArtworkStudioService(
      browserCorsFetch(env, {
        fetchImpl: pendingFetch as unknown as typeof fetch,
      }),
      WORKER_BASE,
    );
    const pending = abortService.enhancePrompt(
      ADMIN_TOKEN,
      buildNonNpcPromptCandidate(MONSTER_SEED, basePrompt, false)!,
      abortController.signal,
    );
    abortController.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    sqlite.close();
  });

  it("partitions Mirage Cantor monster gap into Studio seed, bounds id/alt, separates authoritative anatomy, and repairs/publishes cleanly (#6002)", async () => {
    const { env, sqlite } = makeEnv();
    const validMiragePrompt =
      "Painterly tabletop RPG creature illustration, vertical 3:4 portrait with a clear full-body silhouette: A large sapient desert chimera standing alert on windswept sandstone, feline forebody with tawny fur and pebbled flanks, split hind hooves gripping desert stone, a pale feathered spine running down its back, three heads in total — a keen-eyed lioness main head, an ibex head emerging from its shoulder, and a serpent-headed tail coiled upward — enveloped by desert heat shimmer. Cohesive fantasy palette. No text, watermarks, borders or UI.";
    const badMiragePrompt = validMiragePrompt.replace(
      "three heads in total",
      "four heads in total",
    );

    const upstreamFetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).includes("/v1/chat/completions")) {
          const body = JSON.parse(String(init?.body ?? "{}"));
          const isRepair = body.messages.some(
            (m: { role: string }) => m.role === "assistant",
          );
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      prompt: isRepair ? validMiragePrompt : badMiragePrompt,
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ data: [{ b64_json: "AQID" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    );

    const corsFetch = browserCorsFetch(env, {
      fetchImpl: upstreamFetch as unknown as typeof fetch,
    });
    const studioService = new ArtworkStudioService(corsFetch, WORKER_BASE);
    const catalogueService = new ArtworkCatalogueService(
      corsFetch,
      WORKER_BASE,
    );

    const seed = gapToStudioSeed({
      gapKey: "gap-mirage-cantor",
      environment: "production",
      genre: "fantasy",
      type: "monster",
      requestedCues: [
        "chimera",
        "large",
        "quadruped",
        "three-heads-total",
        "lioness-main-head",
        "ibex-shoulder-head",
        "serpent-headed-tail",
        "feline-forebody",
        "split-hind-hooves",
        "pale-feathered-spine",
        "desert",
        "tawny-fur",
        "pebbled-flanks",
        "heat-shimmer",
        "sapient",
      ],
      demographicCues: [],
      matchedAssetId: null,
      outcome: "missing",
      hits: 1,
      status: "open",
      firstSeenAt: "2026-12-15T12:00:00.000Z",
      lastSeenAt: "2026-12-15T12:00:00.000Z",
    });

    expect(seed.settingCues).toEqual(["desert"]);
    expect(seed.primaryCues).not.toContain("desert");
    expect(seed.primaryCues).toContain("three-heads-total");
    expect(seed.primaryCues).toContain("tawny-fur");

    const id = nextFreeId(seed, new Set());
    expect(id.length).toBeLessThanOrEqual(100);
    expect(studioIdProblem(id, new Set())).toBe("");
    expect(
      studioIdProblem(`monster-fantasy-${"a".repeat(90)}-01`, new Set()),
    ).not.toBe("");

    const alt = suggestedAlt(seed);
    expect(alt.length).toBeGreaterThan(0);
    expect(alt.length).toBeLessThanOrEqual(240);

    const candidate = buildNonNpcPromptCandidate(
      seed,
      housePrompt(seed),
      false,
    )!;
    expect(candidate.requiredAnatomyCues).toEqual([
      "chimera",
      "large",
      "quadruped",
      "three-heads-total",
      "lioness-main-head",
      "ibex-shoulder-head",
      "serpent-headed-tail",
      "feline-forebody",
      "split-hind-hooves",
      "pale-feathered-spine",
    ]);
    expect(candidate.preferredCues).toEqual([
      "tawny-fur",
      "pebbled-flanks",
      "heat-shimmer",
      "sapient",
    ]);

    const enhanced = await studioService.enhancePrompt(ADMIN_TOKEN, candidate);
    expect(enhanced).toEqual({
      status: "ready",
      prompt: validMiragePrompt,
      meta: { promptVersion: 1, source: "llm", model: "luna-fast" },
    });

    const preview = await studioService.uploadVariant(
      ADMIN_TOKEN,
      id,
      "preview",
      makeWebp(240, 320),
    );
    const display = await studioService.uploadVariant(
      ADMIN_TOKEN,
      id,
      "display",
      makeWebp(768, 1024),
    );
    const asset = buildStudioCatalogueAsset({
      seed,
      id,
      alt,
      prompt: enhanced.prompt!,
      date: "2026-12-15",
      preview,
      display,
    });
    expect(parseCatalogue([asset])).toHaveLength(1);
    await catalogueService.save(ADMIN_TOKEN, asset);
    sqlite.close();
  });
});
