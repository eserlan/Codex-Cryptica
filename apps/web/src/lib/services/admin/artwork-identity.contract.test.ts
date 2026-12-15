/**
 * Cross-layer contract test (#5955): wires Studio helpers + `ArtworkStudioService`
 * + `ArtworkCatalogueService` through CORS preflight & `handleAdminRoutes`
 * (`/identity`, `/generate`, `/assets`, `/catalogue/assets`) backed by
 * in-memory R2 and `node:sqlite` D1.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import {
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  parseCatalogue,
} from "@codex/adventure-artwork-engine";
import { buildPortraitCollectionSummary } from "@codex/adventure-artwork-engine/curation";
import type { OpenCatalogueAsset } from "@codex/adventure-artwork-engine/gaps-contract";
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
  buildStudioCatalogueAsset,
  nextFreeId,
  planNpcHousePrompt,
  studioSeedToProposal,
  type StudioSeed,
} from "./artwork-studio";
import {
  toNpcIdentityCandidate,
  toVisualIdentityProvenance,
} from "./artwork-studio-identity";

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

const PIRATE_SEED: StudioSeed = {
  key: "npc:pirate:official",
  type: "npc",
  genre: "pirate",
  primaryCues: ["official"],
  demographicCues: [],
  settingCues: [],
  moodCues: [],
  timeCues: [],
  featureCues: [],
  excludes: [],
};

const VALID_IDENTITY = {
  apparentAge: "mid thirties",
  physique: "lean, wiry build",
  presentation: "androgynous",
  faceMorphology: "sharp cheekbones, flinty grey eyes, narrow nose",
  hairAndGrooming: "auburn hair braided tightly beneath a tricorn",
  complexionAndMarks: "wind-tanned skin with a crescent eyebrow scar",
  attireAndAccessories: "salt-stained navy coat with brass harbour insignia",
};

const VALID_LLM_PROMPT =
  "Painterly tabletop RPG character illustration, vertical 3:4 portrait: An androgynous pirate official in their mid thirties, lean wiry build, sharp cheekbones, flinty grey eyes, auburn hair braided tightly beneath a tricorn, wind-tanned skin with a crescent eyebrow scar, wearing a salt-stained navy coat with brass harbour insignia, seated behind a carved timber desk, waist-up half-body framing, eye-level camera angle, focused expression, warm ambient glow. Cohesive pirate palette. No text, watermarks, borders or UI.";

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

describe("NPC visual identity cross-layer contract (#5955, #5975)", () => {
  it("feeds collectionSummary from existing assets, authors { prompt, identity } in /identity, preserves prompt into D1, and supports Vary composition + manual edits", async () => {
    const { env, bucket, sqlite } = makeEnv();
    const capturedUserMessages: string[] = [];
    const capturedImagePrompts: string[] = [];
    const variatedPrompt =
      "Painterly tabletop RPG character illustration, vertical 3:4 portrait: The same androgynous pirate official in their mid thirties, lean wiry build, sharp cheekbones, flinty grey eyes, auburn hair braided tightly beneath a tricorn, wind-tanned skin with a crescent eyebrow scar, salt-stained navy coat with brass harbour insignia, leaning forward mid-negotiation across a timber counter, three-quarter length framing, subtle low-angle perspective, wry smile, crisp rim lighting. Cohesive pirate palette. No text, watermarks, borders or UI.";
    let chatCall = 0;

    const openAiFetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/chat/completions")) {
        chatCall += 1;
        const reqBody = JSON.parse(String(init?.body ?? "{}"));
        capturedUserMessages.push(String(reqBody.messages?.[1]?.content ?? ""));
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    prompt: chatCall === 1 ? VALID_LLM_PROMPT : variatedPrompt,
                    identity: {
                      ...VALID_IDENTITY,
                      speciesTraits: null,
                    },
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 20 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/images/generations")) {
        const reqBody = JSON.parse(String(init?.body ?? "{}"));
        capturedImagePrompts.push(String(reqBody.prompt ?? ""));
        return new Response(JSON.stringify({ data: [{ b64_json: "AQID" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected upstream URL: ${url}`);
    });

    const fetcher = browserCorsFetch(env, {
      fetchImpl: openAiFetch as unknown as typeof fetch,
    });
    const studio = new ArtworkStudioService(fetcher, WORKER_BASE);
    const catalogue = new ArtworkCatalogueService(fetcher, WORKER_BASE);

    const existingPeer: OpenCatalogueAsset = buildStudioCatalogueAsset({
      seed: PIRATE_SEED,
      id: "npc-pirate-official-98",
      alt: "Existing pirate official.",
      prompt: "Existing pirate official portrait.",
      intendedComposition: {
        pose: "seated-command",
        framing: "waist-up",
        cameraAngle: "eye-level",
        expression: "focused-calm",
        age: "adult",
        physique: "lean-wiry",
        genderPresentation: "androgynous",
        lightingMood: "warm-ambient",
      },
      visualIdentity: {
        schemaVersion: 1,
        promptVersion: 2,
        source: "llm",
        model: "luna-fast",
        identity: VALID_IDENTITY,
      },
      date: "2026-12-10",
      preview: {
        key: "adventure-artwork/peer-prev.webp",
        url: "https://assets.codexcryptica.com/adventure-artwork/peer-prev.webp",
        sha256: "a".repeat(64),
        bytes: 1200,
        width: 240,
        height: 320,
        existed: false,
      },
      display: {
        key: "adventure-artwork/peer-disp.webp",
        url: "https://assets.codexcryptica.com/adventure-artwork/peer-disp.webp",
        sha256: "b".repeat(64),
        bytes: 4800,
        width: 768,
        height: 1024,
        existed: false,
      },
    });
    const peer2: OpenCatalogueAsset = {
      ...structuredClone(existingPeer),
      id: "npc-pirate-official-97",
    };

    const planned = planNpcHousePrompt(PIRATE_SEED, {
      catalogue: [existingPeer, peer2],
      variantIndex: 0,
    });
    const proposal = studioSeedToProposal(PIRATE_SEED);
    const collectionSummary = buildPortraitCollectionSummary(
      [existingPeer, peer2],
      proposal,
    );
    expect(collectionSummary).toContain("Collection NPCs (2, pirate)");

    const candidate = toNpcIdentityCandidate(
      proposal,
      planned.plan.composition,
      planned.plan.clauses,
    );

    const enriched = await studio.enrichIdentity(ADMIN_TOKEN, {
      ...candidate,
      collectionSummary,
      reviewer: "alice",
    });
    expect(enriched).toEqual({
      status: "ready",
      prompt: VALID_LLM_PROMPT,
      identity: VALID_IDENTITY,
      meta: {
        schemaVersion: 1,
        promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
        source: "llm",
        model: "luna-fast",
      },
    });
    expect(capturedUserMessages[0]).toContain("Collection context");
    expect(capturedUserMessages[0]).toContain("auburn hair (2/2)");

    // Vary composition preserves identity and sends preservedIdentity
    const variedPlan = planNpcHousePrompt(PIRATE_SEED, {
      catalogue: [existingPeer, peer2],
      variantIndex: 1,
      lockedAxes: {
        age: planned.plan.composition.age,
        physique: planned.plan.composition.physique,
        genderPresentation: planned.plan.composition.genderPresentation,
      },
    });
    const varied = await studio.enrichIdentity(ADMIN_TOKEN, {
      ...toNpcIdentityCandidate(
        proposal,
        variedPlan.plan.composition,
        variedPlan.plan.clauses,
      ),
      preservedIdentity: enriched.identity!,
      reviewer: "alice",
    });
    expect(varied.prompt).toBe(variatedPrompt);
    expect(capturedUserMessages[1]).toContain("Preserved character identity");

    // Generate uses LLM prompt verbatim (no assemblePortraitFromClauses overwrite)
    const generated = await studio.generate(ADMIN_TOKEN, {
      prompt: varied.prompt!,
      orientation: "portrait",
      quality: "high",
      proposalKey: PIRATE_SEED.key,
      reviewer: "alice",
      npcCandidate: toNpcIdentityCandidate(
        proposal,
        variedPlan.plan.composition,
        variedPlan.plan.clauses,
      ),
      visualIdentity: varied.identity!,
      visualIdentityMeta: varied.meta,
    });
    expect(generated.image).toBe("AQID");
    expect(capturedImagePrompts[0]).toBe(variatedPrompt);

    // Manual edit + Regenerate Image preserves edited prompt verbatim with 0 LLM calls
    const manualPrompt = "Operator hand-edited portrait prompt override.";
    await studio.generate(ADMIN_TOKEN, {
      prompt: manualPrompt,
      promptEdited: true,
      orientation: "portrait",
      quality: "high",
      proposalKey: PIRATE_SEED.key,
      reviewer: "alice",
    });
    expect(capturedImagePrompts[1]).toBe(manualPrompt);

    // 2 LLM chat completions calls (enrich + vary) + 2 image generation calls
    expect(
      openAiFetch.mock.calls.filter(([u]) =>
        String(u).endsWith("/chat/completions"),
      ),
    ).toHaveLength(2);
    expect(
      openAiFetch.mock.calls.filter(([u]) =>
        String(u).endsWith("/images/generations"),
      ),
    ).toHaveLength(2);

    const assetId = nextFreeId(PIRATE_SEED, new Set());
    const display = await studio.uploadVariant(
      ADMIN_TOKEN,
      assetId,
      "display",
      makeWebp(768, 1024),
      "alice",
    );
    const preview = await studio.uploadVariant(
      ADMIN_TOKEN,
      assetId,
      "preview",
      makeWebp(240, 320),
      "alice",
    );

    const entry = buildStudioCatalogueAsset({
      seed: PIRATE_SEED,
      id: assetId,
      alt: "Harbourmaster portrait",
      prompt: variatedPrompt,
      model: generated.model,
      intendedComposition: variedPlan.plan.composition,
      visualIdentity: toVisualIdentityProvenance(
        generated.visualIdentity!,
        generated.identityMeta!,
      ),
      date: "2026-12-14",
      preview,
      display,
    });

    const added = await catalogue.save(ADMIN_TOKEN, entry, {
      reviewer: "alice",
    });
    expect(added.assetId).toBe(assetId);

    const row = sqlite
      .prepare("SELECT asset FROM artwork_catalogue_assets WHERE asset_id = ?")
      .get(assetId) as { asset: string };
    const storedAsset = JSON.parse(row.asset);
    expect(storedAsset.provenance.prompt).toBe(variatedPrompt);
    expect(storedAsset.provenance.visualIdentity).toEqual({
      schemaVersion: 1,
      promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
      source: "llm",
      model: "luna-fast",
      identity: VALID_IDENTITY,
    });
    expect(() => parseCatalogue([existingPeer, storedAsset])).not.toThrow();

    const audits = await listAuditEntries(bucket);
    const serializedAudits = JSON.stringify(audits);
    expect(audits.some((a) => a.action === "artwork.identity")).toBe(true);
    expect(audits.some((a) => a.action === "artwork.generate")).toBe(true);
    expect(serializedAudits).not.toContain("sharp cheekbones");
    expect(serializedAudits).not.toContain("navy coat");
    expect(serializedAudits).not.toContain("hand-edited");
  });

  it("falls back cleanly to procedural prompt on LLM failure and persists fallback provenance in D1", async () => {
    const { env, sqlite } = makeEnv();
    const openAiFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/chat/completions")) {
        return new Response(
          JSON.stringify({ error: { message: "Temporary upstream failure" } }),
          { status: 502, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/images/generations")) {
        return new Response(JSON.stringify({ data: [{ b64_json: "AQID" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    const fetcher = browserCorsFetch(env, {
      fetchImpl: openAiFetch as unknown as typeof fetch,
    });
    const studio = new ArtworkStudioService(fetcher, WORKER_BASE);
    const catalogue = new ArtworkCatalogueService(fetcher, WORKER_BASE);

    const planned = planNpcHousePrompt(PIRATE_SEED, {
      catalogue: [],
      variantIndex: 1,
    });
    const enriched = await studio.enrichIdentity(
      ADMIN_TOKEN,
      toNpcIdentityCandidate(
        studioSeedToProposal(PIRATE_SEED),
        planned.plan.composition,
      ),
    );
    expect(enriched.status).toBe("fallback");
    expect(enriched.identity).toBeNull();
    expect(enriched.meta.source).toBe("fallback");
    expect(enriched.meta.fallbackReason).toBe("upstream-error");

    const generated = await studio.generate(ADMIN_TOKEN, {
      prompt: planned.prompt,
      orientation: "portrait",
      quality: "high",
      proposalKey: PIRATE_SEED.key,
      visualIdentityMeta: enriched.meta,
    });
    expect(generated.identityMeta).toEqual(enriched.meta);
    expect(generated.visualIdentity ?? null).toBeNull();

    const assetId = nextFreeId(PIRATE_SEED, new Set());
    const display = await studio.uploadVariant(
      ADMIN_TOKEN,
      assetId,
      "display",
      makeWebp(768, 1024),
    );
    const preview = await studio.uploadVariant(
      ADMIN_TOKEN,
      assetId,
      "preview",
      makeWebp(240, 320),
    );
    const entry = buildStudioCatalogueAsset({
      seed: PIRATE_SEED,
      id: assetId,
      alt: "Harbourmaster fallback portrait",
      prompt: planned.prompt,
      model: generated.model,
      intendedComposition: planned.plan.composition,
      visualIdentity: toVisualIdentityProvenance(null, generated.identityMeta!),
      date: "2026-12-14",
      preview,
      display,
    });
    await catalogue.save(ADMIN_TOKEN, entry, { reviewer: "alice" });

    const row = sqlite
      .prepare("SELECT asset FROM artwork_catalogue_assets WHERE asset_id = ?")
      .get(assetId) as { asset: string };
    const storedAsset = JSON.parse(row.asset);
    expect(storedAsset.provenance.visualIdentity).toEqual({
      schemaVersion: 1,
      promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
      source: "fallback",
      fallbackReason: "upstream-error",
    });
  });

  it("supports inline /generate enrichment via npcCandidate and reuses the returned identity on retry", async () => {
    const { env } = makeEnv();
    let imageCalls = 0;
    const openAiFetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/chat/completions")) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    prompt: VALID_LLM_PROMPT,
                    identity: {
                      ...VALID_IDENTITY,
                      speciesTraits: null,
                    },
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 20 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/images/generations")) {
        imageCalls += 1;
        const body = JSON.parse(String(init?.body ?? "{}"));
        expect(body.prompt).toBe(VALID_LLM_PROMPT);
        if (imageCalls === 1) {
          return new Response(
            JSON.stringify({ error: { message: "Image backend busy" } }),
            { status: 502, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ data: [{ b64_json: "AQID" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const studio = new ArtworkStudioService(
      browserCorsFetch(env, {
        fetchImpl: openAiFetch as unknown as typeof fetch,
      }),
      WORKER_BASE,
    );
    const planned = planNpcHousePrompt(PIRATE_SEED, {
      catalogue: [],
      variantIndex: 0,
    });
    const candidate = toNpcIdentityCandidate(
      studioSeedToProposal(PIRATE_SEED),
      planned.plan.composition,
      planned.plan.clauses,
    );

    // Direct inline /generate on first attempt when image fails with 502
    await expect(
      studio.generate(ADMIN_TOKEN, {
        prompt: planned.prompt,
        orientation: "portrait",
        quality: "high",
        proposalKey: PIRATE_SEED.key,
        npcCandidate: candidate,
      }),
    ).rejects.toMatchObject({ status: 502 });

    // Second attempt succeeds and returns LLM-authored prompt directly
    const second = await studio.generate(ADMIN_TOKEN, {
      prompt: planned.prompt,
      orientation: "portrait",
      quality: "high",
      proposalKey: PIRATE_SEED.key,
      npcCandidate: candidate,
    });
    expect(second.visualIdentity).toEqual(VALID_IDENTITY);
    expect(second.prompt).toBe(VALID_LLM_PROMPT);

    // Reusing the returned identity skips LLM enrichment
    const third = await studio.generate(ADMIN_TOKEN, {
      prompt: second.prompt!,
      orientation: "portrait",
      quality: "high",
      proposalKey: PIRATE_SEED.key,
      visualIdentity: second.visualIdentity!,
      visualIdentityMeta: second.identityMeta!,
    });
    expect(third.visualIdentity).toEqual(VALID_IDENTITY);
    expect(
      openAiFetch.mock.calls.filter(([u]) =>
        String(u).endsWith("/chat/completions"),
      ),
    ).toHaveLength(2);
  });

  it("propagates operator AbortSignal across CORS and /identity without writing audit entries", async () => {
    const { env, bucket } = makeEnv();
    let upstreamAborted = false;
    const directAbort = new AbortController();
    const stalledFetch = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            upstreamAborted = true;
            reject(new DOMException("Aborted", "AbortError"));
          });
          directAbort.abort();
        }),
    );

    const planned = planNpcHousePrompt(PIRATE_SEED, {
      catalogue: [],
      variantIndex: 0,
    });
    const candidate = toNpcIdentityCandidate(
      studioSeedToProposal(PIRATE_SEED),
      planned.plan.composition,
      planned.plan.clauses,
    );

    const directResponse = await handleAdminRoutes(
      new Request(`${WORKER_BASE}/api/admin/artwork/identity`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ADMIN_TOKEN}`,
          Origin: ORIGIN,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(candidate),
        signal: directAbort.signal,
      }),
      env,
      "/api/admin/artwork/identity",
      { fetchImpl: stalledFetch as unknown as typeof fetch },
    );
    expect(upstreamAborted).toBe(true);
    expect(directResponse?.status).toBe(499);
    expect(await listAuditEntries(bucket)).toHaveLength(0);

    const clientAbort = new AbortController();
    const studio = new ArtworkStudioService(
      browserCorsFetch(env, {
        fetchImpl: vi.fn(
          (_url: string, init: RequestInit) =>
            new Promise<Response>((_resolve, reject) => {
              init.signal?.addEventListener("abort", () => {
                reject(new DOMException("Aborted", "AbortError"));
              });
            }),
        ) as unknown as typeof fetch,
      }),
      WORKER_BASE,
    );
    const pending = studio.enrichIdentity(
      ADMIN_TOKEN,
      candidate,
      clientAbort.signal,
    );
    clientAbort.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
