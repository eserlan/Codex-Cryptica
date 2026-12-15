/**
 * Cross-layer contract test (#5963): wires Studio helpers + ArtworkStudioService
 * + ArtworkCatalogueService through CORS preflight & handleAdminRoutes
 * (`/identity`, `/generate`, `/assets`, `/catalogue/assets`) into node:sqlite D1.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import type { ProposalIdentityContextData } from "schema";
import {
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  matchArtwork,
  parseCatalogue,
} from "@codex/adventure-artwork-engine";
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
  defaultIdentityReview,
  toIntendedIdentityProvenance,
  toNpcIdentityCandidate,
  toVisualIdentityProvenance,
} from "./artwork-studio-identity";

const ADMIN_TOKEN = "contract-admin-token";
const WORKER_BASE = "https://oracle-proxy.test";
const ORIGIN = "https://staging.codexcryptica.com";
const MIGRATIONS = [
  "0008_artwork_vocabulary_admin.sql",
  "0009_artwork_catalogue_assets.sql",
  "0010_artwork_catalogue_source.sql",
  "0013_artwork_gaps.sql",
  "0017_artwork_gap_cue_categories.sql",
];

const FILIPINO_IDENTITY = {
  apparentAge: "early thirties",
  physique: "lean, poised build",
  presentation: "female",
  faceMorphology: "oval face, warm dark eyes, defined cheekbones",
  hairAndGrooming: "wavy black hair pinned at the nape",
  complexionAndMarks: "medium-brown skin with a faint chin mole",
  attireAndAccessories: "tailored charcoal blazer over crisp collar",
};

const FILIPINO_LLM_PROMPT =
  "Painterly tabletop RPG character illustration, vertical 3:4 portrait: An adult female Filipino official in her early thirties, lean poised build, oval face, warm dark eyes, defined cheekbones, wavy black hair pinned at the nape, medium-brown skin with a faint chin mole, wearing a tailored charcoal blazer over a crisp collar, seated behind a desk, waist-up half-body framing, eye-level camera angle, focused expression, warm ambient lighting. Cohesive contemporary palette. No text, watermarks, borders or UI.";

function requestedIdentityContext(
  facet: "nationality" | "complexion",
  value: string,
): ProposalIdentityContextData {
  return {
    version: 1,
    variantMode: "requested-identity",
    signalOrigin: "public-generator",
    representativeVariantSuggested: false,
    nonDeterministicContext: true,
    facets: {
      nationality:
        facet === "nationality"
          ? { requirement: "requested", values: [value], status: "explicit" }
          : { requirement: "unknown", values: [], status: "unspecified" },
      culturalHeritage: {
        requirement: "unknown",
        values: [],
        status: "unspecified",
      },
      complexion:
        facet === "complexion"
          ? { requirement: "requested", value, status: "explicit" }
          : { requirement: "unknown", value: null, status: "unspecified" },
      hairColour: {
        requirement: "unknown",
        values: [],
        status: "unspecified",
      },
      hairTexture: {
        requirement: "unknown",
        value: null,
        status: "unspecified",
      },
    },
  };
}

function apoloniaSeed(): StudioSeed {
  return {
    key: "npc:contemporary:official:nationality:filipino",
    type: "npc",
    genre: "contemporary",
    primaryCues: ["official"],
    demographicCues: ["adult", "female"],
    settingCues: [],
    moodCues: [],
    timeCues: [],
    featureCues: [],
    excludes: [],
    identityContext: requestedIdentityContext("nationality", "filipino"),
  };
}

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

function makeEnv() {
  const bucket = new Bucket();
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
    batch: async (stmts: { exec: () => unknown }[]) =>
      stmts.map((s) => s.exec()),
  };
  const env = {
    BUCKET: bucket,
    ANSWER_AGGREGATES: db,
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    OPENAI_API_KEY: "sk-contract-test",
    ALLOWED_ORIGINS: ORIGIN,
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
    requestHeaders.set("Origin", ORIGIN);
    const preflight = handleCorsPreflight(
      new Request(url, {
        method: "OPTIONS",
        headers: {
          Origin: ORIGIN,
          "Access-Control-Request-Method": method,
          "Access-Control-Request-Headers": "authorization, content-type",
        },
      }),
      env,
    );
    if (preflight.headers.get("Access-Control-Allow-Origin") !== ORIGIN) {
      throw new TypeError("CORS preflight failed");
    }
    const response = await handleAdminRoutes(
      new Request(url, { ...init, method, headers: requestHeaders }),
      env,
      url.pathname,
      deps,
    );
    if (!response) throw new Error(`Unhandled route ${url.pathname}`);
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

describe("identity-context enrichment & reviewed catalogue metadata cross-layer contract (#5963)", () => {
  it("preserves Apolonia requested nationality through LLM enrichment, /generate, and 3-layer D1 catalogue persistence without audit leaks", async () => {
    const { env, bucket, sqlite } = makeEnv();
    const capturedUserPrompts: string[] = [];
    const capturedImagePrompts: string[] = [];
    const openAiFetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/chat/completions")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        capturedUserPrompts.push(String(body.messages?.[1]?.content ?? ""));
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    prompt: FILIPINO_LLM_PROMPT,
                    identity: {
                      ...FILIPINO_IDENTITY,
                      speciesTraits: null,
                    },
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 18, completion_tokens: 24 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/images/generations")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        capturedImagePrompts.push(String(body.prompt ?? ""));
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

    const seed = apoloniaSeed();
    const proposal = studioSeedToProposal(seed);
    const planned = planNpcHousePrompt(seed, {
      catalogue: [],
      variantIndex: 0,
    });
    expect(planned.prompt).toContain("Filipino official");

    const candidate = toNpcIdentityCandidate(
      proposal,
      planned.plan.composition,
      planned.plan.clauses,
    );
    expect(
      candidate.proposal.identityContext?.facets.nationality?.values,
    ).toEqual(["filipino"]);

    const enriched = await studio.enrichIdentity(ADMIN_TOKEN, {
      ...candidate,
      reviewer: "mira",
    });
    expect(enriched.status).toBe("ready");
    expect(enriched.meta.promptVersion).toBe(
      NPC_VISUAL_IDENTITY_PROMPT_VERSION,
    );
    expect(capturedUserPrompts[0]).toContain("nationality=filipino");
    expect(capturedUserPrompts[0]).toContain("Archetype: official");
    expect(capturedUserPrompts[0]).not.toMatch(/apolonia|dizon|manila/i);

    const enrichedPrompt = enriched.prompt!;
    expect(enrichedPrompt).toBe(FILIPINO_LLM_PROMPT);

    const generated = await studio.generate(ADMIN_TOKEN, {
      prompt: enrichedPrompt,
      orientation: "portrait",
      quality: "high",
      proposalKey: seed.key,
      reviewer: "mira",
      visualIdentity: enriched.identity!,
      visualIdentityMeta: enriched.meta,
    });
    expect(generated.image).toBe("AQID");
    expect(capturedImagePrompts[0]).toBe(FILIPINO_LLM_PROMPT);

    const assetId = nextFreeId(seed, new Set());
    const display = await studio.uploadVariant(
      ADMIN_TOKEN,
      assetId,
      "display",
      makeWebp(768, 1024),
      "mira",
    );
    const preview = await studio.uploadVariant(
      ADMIN_TOKEN,
      assetId,
      "preview",
      makeWebp(240, 320),
      "mira",
    );
    const defaultReview = defaultIdentityReview(
      generated.visualIdentity!,
      planned.plan.composition,
      false,
    );

    const entry = buildStudioCatalogueAsset({
      seed,
      id: assetId,
      alt: "Filipino official portrait.",
      prompt: enrichedPrompt,
      model: generated.model,
      intendedComposition: planned.plan.composition,
      intendedIdentity: toIntendedIdentityProvenance(seed.identityContext),
      visualIdentity: toVisualIdentityProvenance(
        generated.visualIdentity!,
        generated.identityMeta!,
      ),
      identityReview: {
        ...defaultReview,
        reviewState: "adjusted",
        visibleFeatures: {
          ...defaultReview.visibleFeatures,
          complexion: "medium-brown",
          hairColour: "black",
          hairTexture: "wavy",
        },
        notes: "Operator verified lighting and wardrobe.",
      },
      date: "2026-12-14",
      preview,
      display,
    });

    await catalogue.save(ADMIN_TOKEN, entry, { reviewer: "mira" });

    const row = sqlite
      .prepare("SELECT asset FROM artwork_catalogue_assets WHERE asset_id = ?")
      .get(assetId) as { asset: string };
    const stored = JSON.parse(row.asset);
    expect(
      stored.provenance.intendedIdentity.facets.nationality.values,
    ).toEqual(["filipino"]);
    expect(stored.provenance.visualIdentity.promptVersion).toBe(
      NPC_VISUAL_IDENTITY_PROMPT_VERSION,
    );
    expect(stored.review.identityReview.reviewState).toBe("adjusted");
    expect(stored.review.identityReview.visibleFeatures.complexion).toBe(
      "medium-brown",
    );
    expect(stored.review.identityReview).not.toHaveProperty("nationality");
    expect(stored.review.identityReview).not.toHaveProperty("ethnicity");
    expect(() => parseCatalogue([stored])).not.toThrow();
    expect(
      matchArtwork([stored], {
        type: "npc",
        genre: "contemporary",
        primaryCues: ["official"],
      })?.id,
    ).toBe(assetId);

    const audits = await listAuditEntries(bucket);
    const serialized = JSON.stringify(audits);
    expect(audits.some((a) => a.action === "artwork.identity")).toBe(true);
    expect(serialized).not.toMatch(
      /medium-brown|defined cheekbones|wavy black hair|tailored charcoal|apolonia|dizon|manila|visibleFeatures/i,
    );
  });

  it("preserves Apolonia requested nationality in inline /generate fallback when LLM is unavailable", async () => {
    const { env, sqlite } = makeEnv();
    const capturedImagePrompts: string[] = [];
    const openAiFetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/chat/completions")) {
        return new Response(
          JSON.stringify({ error: { message: "Upstream busy" } }),
          { status: 502 },
        );
      }
      if (url.endsWith("/images/generations")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        capturedImagePrompts.push(String(body.prompt ?? ""));
        return new Response(JSON.stringify({ data: [{ b64_json: "AQID" }] }), {
          status: 200,
        });
      }
      throw new Error(`Unexpected upstream URL: ${url}`);
    });

    const fetcher = browserCorsFetch(env, {
      fetchImpl: openAiFetch as unknown as typeof fetch,
    });
    const studio = new ArtworkStudioService(fetcher, WORKER_BASE);
    const catalogue = new ArtworkCatalogueService(fetcher, WORKER_BASE);
    const seed = apoloniaSeed();
    const proposal = studioSeedToProposal(seed);
    const planned = planNpcHousePrompt(seed, {
      catalogue: [],
      variantIndex: 1,
    });
    const candidate = toNpcIdentityCandidate(
      proposal,
      planned.plan.composition,
      planned.plan.clauses,
    );

    const generated = await studio.generate(ADMIN_TOKEN, {
      prompt: planned.prompt,
      orientation: "portrait",
      quality: "high",
      proposalKey: seed.key,
      npcCandidate: candidate,
    });
    expect(generated.visualIdentity).toBeNull();
    expect(generated.identityMeta?.source).toBe("fallback");
    expect(generated.prompt).toContain("Filipino official");
    expect(capturedImagePrompts[0]).toContain("Filipino official");

    const assetId = nextFreeId(seed, new Set());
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
    await catalogue.save(
      ADMIN_TOKEN,
      buildStudioCatalogueAsset({
        seed,
        id: assetId,
        alt: "Filipino official fallback portrait.",
        prompt: generated.prompt!,
        model: generated.model,
        intendedComposition: planned.plan.composition,
        intendedIdentity: toIntendedIdentityProvenance(seed.identityContext),
        visualIdentity: toVisualIdentityProvenance(
          null,
          generated.identityMeta!,
        ),
        identityReview: defaultIdentityReview(
          null,
          planned.plan.composition,
          false,
        ),
        date: "2026-12-14",
        preview,
        display,
      }),
      { reviewer: "mira" },
    );

    const row = sqlite
      .prepare("SELECT asset FROM artwork_catalogue_assets WHERE asset_id = ?")
      .get(assetId) as { asset: string };
    const stored = JSON.parse(row.asset);
    expect(
      stored.provenance.intendedIdentity.facets.nationality.values,
    ).toEqual(["filipino"]);
    expect(stored.provenance.visualIdentity.source).toBe("fallback");
    expect(() => parseCatalogue([stored])).not.toThrow();
  });

  it("repairs explicit complexion conflict once, returns 400 on persistent contradiction or PII, and parses legacy v1 alongside mixed-heritage v2 assets", async () => {
    const { env } = makeEnv();
    let attempt = 0;
    const repairFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/chat/completions")) {
        attempt += 1;
        const candidatePayload =
          attempt === 1
            ? {
                prompt:
                  "Painterly tabletop RPG character illustration, vertical 3:4 portrait: An adult female elf British and Filipino official in her early thirties, pale porcelain skin, wavy black hair, tailored charcoal blazer, waist-up framing, eye-level camera angle, focused expression, warm ambient lighting. Cohesive fantasy palette. No text, watermarks, borders or UI.",
                identity: {
                  ...FILIPINO_IDENTITY,
                  complexionAndMarks: "pale porcelain skin",
                  speciesTraits: "delicate pointed elf ears",
                },
              }
            : {
                prompt:
                  "Painterly tabletop RPG character illustration, vertical 3:4 portrait: An adult female elf British and Filipino official in her early thirties, lean poised build, subtly pointed elf ears, oval face, warm dark eyes, wavy black hair pinned at the nape, warm olive skin with fine laugh lines, tailored charcoal blazer over crisp collar, waist-up framing, eye-level camera angle, focused expression, warm ambient lighting. Cohesive fantasy palette. No text, watermarks, borders or UI.",
                identity: {
                  ...FILIPINO_IDENTITY,
                  complexionAndMarks: "warm olive skin with fine laugh lines",
                  speciesTraits: "delicate pointed elf ears",
                },
              };
        return new Response(
          JSON.stringify({
            choices: [
              { message: { content: JSON.stringify(candidatePayload) } },
            ],
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      throw new Error(`Unexpected upstream URL: ${url}`);
    });
    const studio = new ArtworkStudioService(
      browserCorsFetch(env, {
        fetchImpl: repairFetch as unknown as typeof fetch,
      }),
      WORKER_BASE,
    );

    const explicitSeed: StudioSeed = {
      ...apoloniaSeed(),
      key: "npc:fantasy:elf+official:complexion:olive",
      genre: "fantasy",
      primaryCues: ["elf", "official"],
      identityContext: {
        ...requestedIdentityContext("complexion", "olive"),
        facets: {
          ...requestedIdentityContext("complexion", "olive").facets,
          nationality: {
            requirement: "requested",
            values: ["british", "filipino"],
            status: "explicit",
          },
        },
      },
    };
    const planned = planNpcHousePrompt(explicitSeed, {
      catalogue: [],
      variantIndex: 0,
    });
    expect(planned.prompt).toContain(
      "adult female elf British and Filipino official",
    );
    const candidate = toNpcIdentityCandidate(
      studioSeedToProposal(explicitSeed),
      planned.plan.composition,
      planned.plan.clauses,
    );

    const repaired = await studio.enrichIdentity(ADMIN_TOKEN, candidate);
    expect(repaired.status).toBe("ready");
    expect(repaired.identity?.complexionAndMarks).toContain("olive");
    expect(repairFetch).toHaveBeenCalledTimes(2);

    // Persistent LLM contradiction falls back cleanly from /identity, while /generate rejects contradictory supplied identity with 400
    const badFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    prompt:
                      "Painterly tabletop RPG character illustration, vertical 3:4 portrait: An adult female elf British and Filipino official in her early thirties, pale porcelain skin, wavy black hair, tailored charcoal blazer, waist-up framing, eye-level angle, focused expression. Cohesive fantasy palette. No text, watermarks, borders or UI.",
                    identity: {
                      ...FILIPINO_IDENTITY,
                      complexionAndMarks: "pale porcelain skin",
                      speciesTraits: "delicate pointed elf ears",
                    },
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    const badStudio = new ArtworkStudioService(
      browserCorsFetch(env, { fetchImpl: badFetch as unknown as typeof fetch }),
      WORKER_BASE,
    );
    const unresolved = await badStudio.enrichIdentity(ADMIN_TOKEN, candidate);
    expect(unresolved).toMatchObject({
      status: "fallback",
      identity: null,
      meta: { source: "fallback", fallbackReason: "validation-failed" },
    });
    await expect(
      badStudio.generate(ADMIN_TOKEN, {
        prompt: planned.prompt,
        orientation: "portrait",
        quality: "high",
        proposalKey: explicitSeed.key,
        npcCandidate: candidate,
        visualIdentity: {
          ...FILIPINO_IDENTITY,
          complexionAndMarks: "pale porcelain skin",
        },
        visualIdentityMeta: repaired.meta,
      }),
    ).rejects.toMatchObject({ status: 400 });

    // Direct PII / freeform prose inside identityContext is rejected with 400 INVALID_REQUEST
    await expect(
      studio.enrichIdentity(ADMIN_TOKEN, {
        ...candidate,
        proposal: {
          ...candidate.proposal,
          identityContext: requestedIdentityContext(
            "nationality",
            "Apolonia from Manila",
          ),
        },
      } as never),
    ).rejects.toMatchObject({ status: 400 });

    // Legacy promptVersion: 1 NPC catalogue entry parses cleanly alongside #5963 entries
    const legacySeed: StudioSeed = {
      ...apoloniaSeed(),
      identityContext: undefined,
    };
    const legacyPlan = planNpcHousePrompt(legacySeed, {
      catalogue: [],
      variantIndex: 0,
    });
    const legacyEntry = buildStudioCatalogueAsset({
      seed: legacySeed,
      id: "npc-contemporary-official-99",
      alt: "Legacy NPC portrait.",
      prompt: legacyPlan.prompt,
      intendedComposition: legacyPlan.plan.composition,
      visualIdentity: {
        schemaVersion: 1,
        promptVersion: 1,
        source: "llm",
        model: "luna-fast",
        identity: FILIPINO_IDENTITY,
      },
      date: "2026-12-01",
      preview: {
        key: "adventure-artwork/legacy-preview.webp",
        url: "https://assets.codexcryptica.com/adventure-artwork/legacy-preview.webp",
        sha256: "a".repeat(64),
        bytes: 1200,
        width: 240,
        height: 320,
        existed: false,
      },
      display: {
        key: "adventure-artwork/legacy-display.webp",
        url: "https://assets.codexcryptica.com/adventure-artwork/legacy-display.webp",
        sha256: "b".repeat(64),
        bytes: 4800,
        width: 768,
        height: 1024,
        existed: false,
      },
    });
    expect(() => parseCatalogue([legacyEntry])).not.toThrow();
  });
});
