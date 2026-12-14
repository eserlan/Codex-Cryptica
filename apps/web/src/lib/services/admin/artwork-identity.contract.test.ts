/**
 * Cross-layer contract test (#5955): wires real `@codex/adventure-artwork-engine/curation`
 * + real `ArtworkCurationService` + `ArtworkVocabularyService` + `catalogueEntry`
 * through CORS preflight & `handleAdminRoutes` (`/identity`, `/generate`, `/assets`,
 * `/vocabulary/assets`) backed by in-memory R2 and `node:sqlite` D1.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import {
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  parseCatalogue,
} from "@codex/adventure-artwork-engine";
import type { ArtProposal } from "@codex/adventure-artwork-engine/curation";
import {
  handleAdminRoutes,
  type AdminRouteDeps,
} from "../../../../../workers/oracle-proxy/src/admin-routes";
import type { AdminArtworkEnv } from "../../../../../workers/oracle-proxy/src/admin-artwork";
import { handleCorsPreflight } from "../../../../../workers/oracle-proxy/src/cors";
import { Bucket } from "../../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";
import {
  ArtworkCurationService,
  catalogueEntry,
  nextFreeId,
  planNpcHousePrompt,
} from "./artwork-curation";
import {
  toNpcIdentityCandidate,
  toVisualIdentityProvenance,
} from "./artwork-studio-identity";
import { ArtworkVocabularyService } from "./artwork-vocabulary";

const ADMIN_TOKEN = "contract-admin-token";
const OPENAI_KEY = "sk-contract-test";
const WORKER_BASE = "https://oracle-proxy.test";
const ORIGIN = "https://staging.codexcryptica.com";
const MIGRATIONS = [
  "0006_artwork_candidate_words.sql",
  "0008_artwork_vocabulary_admin.sql",
  "0009_artwork_catalogue_assets.sql",
  "0010_artwork_catalogue_source.sql",
  "0011_artwork_candidate_source.sql",
];

const PIRATE_PROPOSAL: ArtProposal = {
  key: "npc:pirate:official",
  type: "npc",
  genre: "pirate",
  archetype: "official",
  action: "generate",
  review: "pending",
  unmetObservations: 5,
  coverableObservations: 5,
  remainingObservations: 5,
  distinctSignatures: 2,
  lastSeenAt: "2026-04-01T00:00:00.000Z",
  requiredPrimary: ["official"],
  requiredDemographic: [],
  optionalCues: ["brass"],
  evidenceSignatures: ["npc|pirate|official|brass"],
  existingArchetypeAssetIds: [],
  variantSearchLimited: false,
  brief: null,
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

describe("NPC visual identity cross-layer contract (#5955)", () => {
  it("enriches identity, reuses it across /generate, uploads variants, and persists provenance in D1 without audit prose leaks", async () => {
    const { env, bucket, sqlite } = makeEnv();
    const openAiFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/chat/completions")) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify(VALID_IDENTITY) } }],
            usage: { prompt_tokens: 10, completion_tokens: 20 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/images/generations")) {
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
    const curation = new ArtworkCurationService(fetcher, WORKER_BASE);
    const vocabulary = new ArtworkVocabularyService(fetcher, WORKER_BASE);

    const planned = planNpcHousePrompt(PIRATE_PROPOSAL, {
      catalogue: [],
      variantIndex: 0,
    });
    const candidate = toNpcIdentityCandidate(
      PIRATE_PROPOSAL,
      planned.plan.composition,
      planned.plan.clauses,
    );

    const enriched = await curation.enrichIdentity(ADMIN_TOKEN, {
      ...candidate,
      reviewer: "alice",
    });
    expect(enriched).toEqual({
      status: "ready",
      identity: VALID_IDENTITY,
      meta: {
        schemaVersion: 1,
        promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
        source: "llm",
        model: "luna-fast",
      },
    });

    const enrichedPlan = planNpcHousePrompt(PIRATE_PROPOSAL, {
      catalogue: [],
      variantIndex: 0,
      identity: enriched.identity!,
      composition: planned.plan.composition,
    });
    const generated = await curation.generate(ADMIN_TOKEN, {
      prompt: enrichedPlan.prompt,
      orientation: "portrait",
      quality: "high",
      proposalKey: PIRATE_PROPOSAL.key,
      reviewer: "alice",
      visualIdentity: enriched.identity!,
      visualIdentityMeta: enriched.meta,
    });
    expect(generated.image).toBe("AQID");
    expect(generated.visualIdentity).toEqual(VALID_IDENTITY);
    expect(generated.identityMeta).toMatchObject({ source: "llm" });
    // Only 1 LLM chat completions call + 1 image generation call (reused pre-rolled identity)
    expect(
      openAiFetch.mock.calls.filter(([u]) =>
        String(u).endsWith("/chat/completions"),
      ),
    ).toHaveLength(1);
    expect(
      openAiFetch.mock.calls.filter(([u]) =>
        String(u).endsWith("/images/generations"),
      ),
    ).toHaveLength(1);

    const assetId = nextFreeId(PIRATE_PROPOSAL, new Set());
    const display = await curation.upload(
      ADMIN_TOKEN,
      assetId,
      "display",
      makeWebp(768, 1024),
      "alice",
    );
    const preview = await curation.upload(
      ADMIN_TOKEN,
      assetId,
      "preview",
      makeWebp(240, 320),
      "alice",
    );

    const entry = catalogueEntry({
      proposal: PIRATE_PROPOSAL,
      id: assetId,
      alt: "Harbourmaster portrait",
      prompt: enrichedPlan.prompt,
      model: generated.model,
      intendedComposition: planned.plan.composition,
      visualIdentity: toVisualIdentityProvenance(
        generated.visualIdentity!,
        generated.identityMeta!,
      ),
      date: "2026-12-14",
      preview,
      display,
    });

    const added = await vocabulary.addAsset(ADMIN_TOKEN, entry, {
      reviewer: "alice",
    });
    expect(added.assetId).toBe(assetId);

    const row = sqlite
      .prepare("SELECT asset FROM artwork_catalogue_assets WHERE asset_id = ?")
      .get(assetId) as { asset: string };
    const storedAsset = JSON.parse(row.asset);
    expect(storedAsset.provenance.visualIdentity).toEqual({
      schemaVersion: 1,
      promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
      source: "llm",
      model: "luna-fast",
      identity: VALID_IDENTITY,
    });
    expect(() => parseCatalogue([storedAsset])).not.toThrow();

    const audits = await listAuditEntries(bucket);
    const serializedAudits = JSON.stringify(audits);
    expect(audits.some((a) => a.action === "artwork.identity")).toBe(true);
    expect(audits.some((a) => a.action === "artwork.generate")).toBe(true);
    expect(serializedAudits).not.toContain("sharp cheekbones");
    expect(serializedAudits).not.toContain("navy coat");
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
    const curation = new ArtworkCurationService(fetcher, WORKER_BASE);
    const vocabulary = new ArtworkVocabularyService(fetcher, WORKER_BASE);

    const planned = planNpcHousePrompt(PIRATE_PROPOSAL, {
      catalogue: [],
      variantIndex: 1,
    });
    const enriched = await curation.enrichIdentity(
      ADMIN_TOKEN,
      toNpcIdentityCandidate(PIRATE_PROPOSAL, planned.plan.composition),
    );
    expect(enriched.status).toBe("fallback");
    expect(enriched.identity).toBeNull();
    expect(enriched.meta.source).toBe("fallback");
    expect(enriched.meta.fallbackReason).toBe("upstream-error");

    const generated = await curation.generate(ADMIN_TOKEN, {
      prompt: planned.prompt,
      orientation: "portrait",
      quality: "high",
      proposalKey: PIRATE_PROPOSAL.key,
      visualIdentityMeta: enriched.meta,
    });
    expect(generated.identityMeta).toEqual(enriched.meta);
    expect(generated.visualIdentity ?? null).toBeNull();

    const assetId = nextFreeId(PIRATE_PROPOSAL, new Set());
    const display = await curation.upload(
      ADMIN_TOKEN,
      assetId,
      "display",
      makeWebp(768, 1024),
    );
    const preview = await curation.upload(
      ADMIN_TOKEN,
      assetId,
      "preview",
      makeWebp(240, 320),
    );
    const entry = catalogueEntry({
      proposal: PIRATE_PROPOSAL,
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
    await vocabulary.addAsset(ADMIN_TOKEN, entry, { reviewer: "alice" });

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
            choices: [{ message: { content: JSON.stringify(VALID_IDENTITY) } }],
            usage: { prompt_tokens: 10, completion_tokens: 20 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/images/generations")) {
        imageCalls += 1;
        const body = JSON.parse(String(init?.body ?? "{}"));
        expect(body.prompt).toContain("sharp cheekbones");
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

    const curation = new ArtworkCurationService(
      browserCorsFetch(env, {
        fetchImpl: openAiFetch as unknown as typeof fetch,
      }),
      WORKER_BASE,
    );
    const planned = planNpcHousePrompt(PIRATE_PROPOSAL, {
      catalogue: [],
      variantIndex: 0,
    });
    const candidate = toNpcIdentityCandidate(
      PIRATE_PROPOSAL,
      planned.plan.composition,
      planned.plan.clauses,
    );

    // Direct inline /generate on first attempt when image fails with 502
    await expect(
      curation.generate(ADMIN_TOKEN, {
        prompt: planned.prompt,
        orientation: "portrait",
        quality: "high",
        proposalKey: PIRATE_PROPOSAL.key,
        npcCandidate: candidate,
      }),
    ).rejects.toMatchObject({ status: 502 });

    // Second attempt succeeds and returns identity when sent npcCandidate or pre-rolled identity
    const second = await curation.generate(ADMIN_TOKEN, {
      prompt: planned.prompt,
      orientation: "portrait",
      quality: "high",
      proposalKey: PIRATE_PROPOSAL.key,
      npcCandidate: candidate,
    });
    expect(second.visualIdentity).toEqual(VALID_IDENTITY);
    expect(second.prompt).toContain("sharp cheekbones");

    // Reusing the returned identity skips LLM enrichment
    const third = await curation.generate(ADMIN_TOKEN, {
      prompt: second.prompt!,
      orientation: "portrait",
      quality: "high",
      proposalKey: PIRATE_PROPOSAL.key,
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

    const planned = planNpcHousePrompt(PIRATE_PROPOSAL, {
      catalogue: [],
      variantIndex: 0,
    });
    const candidate = toNpcIdentityCandidate(
      PIRATE_PROPOSAL,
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
    const curation = new ArtworkCurationService(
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
    const pending = curation.enrichIdentity(
      ADMIN_TOKEN,
      candidate,
      clientAbort.signal,
    );
    clientAbort.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
