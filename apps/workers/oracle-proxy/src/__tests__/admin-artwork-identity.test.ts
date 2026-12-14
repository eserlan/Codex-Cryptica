import { describe, expect, it, vi } from "vitest";
import type { AdminArtworkEnv } from "../admin-artwork";
import { NPC_VISUAL_IDENTITY_PROMPT_VERSION } from "../../../../../packages/schema/src/admin-artwork";
import {
  IDENTITY_PRIMARY_TIMEOUT_MS,
  IDENTITY_TIMEOUT_MS,
  MAX_IDENTITY_ATTEMPTS,
  enrichNpcVisualIdentity,
  handleAdminArtworkIdentity,
} from "../admin-artwork-identity";
import { handleAdminRoutes } from "../admin-routes";
import { Bucket } from "./r2-memory-bucket";

const ADMIN_TOKEN = "admin-secret";
const OPENAI_KEY = "sk-test-openai";
const GEMINI_KEY = "gemini-test-key";

const CANDIDATE = {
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

const VALID_IDENTITY = {
  apparentAge: "late forties",
  physique: "broad-shouldered, sturdy build",
  presentation: "female",
  faceMorphology: "square jaw, prominent brow, warm hazel eyes, short nose",
  hairAndGrooming: "thick chestnut braid pinned with an iron bodkin",
  complexionAndMarks: "soot-smudged olive skin with faint forearm burn scars",
  attireAndAccessories: "heavy waxed leather apron over a rolled linen tunic",
};

function makeEnv(overrides: Partial<AdminArtworkEnv> = {}) {
  return {
    BUCKET: new Bucket(),
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    OPENAI_API_KEY: OPENAI_KEY,
    GEMINI_API_KEY: GEMINI_KEY,
    ...overrides,
  } as AdminArtworkEnv & { BUCKET: Bucket };
}

function withWireSpeciesTraits(content: unknown) {
  if (
    content &&
    typeof content === "object" &&
    !Array.isArray(content) &&
    "attireAndAccessories" in content &&
    !("speciesTraits" in content)
  ) {
    return { ...content, speciesTraits: null };
  }
  return content;
}

function openAiJsonResponse(content: unknown, status = 200) {
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: { content: JSON.stringify(withWireSpeciesTraits(content)) },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 20 },
    }),
    { status, headers: { "Content-Type": "application/json" } },
  );
}

function geminiJsonResponse(content: unknown, status = 200) {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          content: {
            parts: [{ text: JSON.stringify(withWireSpeciesTraits(content)) }],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 },
    }),
    { status, headers: { "Content-Type": "application/json" } },
  );
}

function auditActions(env: { BUCKET: Bucket }) {
  return [...env.BUCKET.store.entries()]
    .filter(([key]) => key.startsWith("moderation/audit/"))
    .map(([, entry]) => JSON.parse(entry.body));
}

describe("admin artwork identity enrichment", () => {
  it("enriches a valid identity via luna-fast and records metadata-only audit entry", async () => {
    const env = makeEnv();
    const fetchImpl = vi.fn(async () => openAiJsonResponse(VALID_IDENTITY));

    const res = await handleAdminRoutes(
      new Request("https://example.test/api/admin/artwork/identity", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ADMIN_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...CANDIDATE, reviewer: "Mira Voss" }),
      }),
      env,
      "/api/admin/artwork/identity",
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    expect(res?.status).toBe(200);
    const body = await res?.json();
    expect(body).toEqual({
      status: "ready",
      identity: VALID_IDENTITY,
      meta: {
        schemaVersion: 1,
        promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
        source: "llm",
        model: "luna-fast",
      },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const entries = auditActions(env);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: "artwork.identity",
      target: { kind: "artwork", id: CANDIDATE.proposal.key },
      actor: "Mira Voss",
    });
    expect(JSON.stringify(entries[0])).not.toContain("square jaw");
    expect(JSON.stringify(entries[0])).not.toContain("leather apron");
  });

  it("performs at most 1 targeted semantic repair retry when LLM output contradicts constraints", async () => {
    const env = makeEnv();
    const contradictory = {
      ...VALID_IDENTITY,
      apparentAge: "youthful early twenties", // contradicts middle-aged
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(openAiJsonResponse(contradictory))
      .mockResolvedValueOnce(openAiJsonResponse(VALID_IDENTITY));

    const result = await enrichNpcVisualIdentity(CANDIDATE, env, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result.status).toBe("ready");
    expect(result.meta).toEqual({
      schemaVersion: 1,
      promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
      source: "llm",
      model: "luna-fast",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(MAX_IDENTITY_ATTEMPTS);
    const secondCallBody = JSON.parse(
      String((fetchImpl.mock.calls[1] as [unknown, RequestInit])[1].body),
    );
    expect(JSON.stringify(secondCallBody.messages)).toMatch(/age/i);
  });

  it("falls back from luna-fast to gemini-flash-lite on primary upstream failure", async () => {
    const env = makeEnv();
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes("openai.com")) {
        return new Response("upstream error", { status: 502 });
      }
      return geminiJsonResponse(VALID_IDENTITY);
    });

    const result = await enrichNpcVisualIdentity(CANDIDATE, env, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({
      status: "ready",
      identity: VALID_IDENTITY,
      meta: {
        schemaVersion: 1,
        promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
        source: "llm",
        model: "gemini-flash-lite",
      },
    });
  });

  it("falls back from luna-fast to gemini-flash-lite when primary times out within the 30 s budget", async () => {
    vi.useFakeTimers();
    try {
      const env = makeEnv();
      const fetchImpl = vi.fn(
        (url: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((resolve, reject) => {
            if (String(url).includes("openai.com")) {
              init?.signal?.addEventListener("abort", () => {
                reject(
                  init.signal?.reason ??
                    new DOMException("Timeout", "TimeoutError"),
                );
              });
              return;
            }
            resolve(geminiJsonResponse(VALID_IDENTITY));
          }),
      );

      const pending = enrichNpcVisualIdentity(CANDIDATE, env, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });

      await vi.advanceTimersByTimeAsync(IDENTITY_PRIMARY_TIMEOUT_MS - 1);
      expect(fetchImpl).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      const result = await pending;

      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(String(fetchImpl.mock.calls[0]?.[0])).toContain("openai.com");
      expect(String(fetchImpl.mock.calls[1]?.[0])).toContain(
        "generativelanguage.googleapis.com",
      );
      expect(result).toEqual({
        status: "ready",
        identity: VALID_IDENTITY,
        meta: {
          schemaVersion: 1,
          promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
          source: "llm",
          model: "gemini-flash-lite",
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("allows luna-fast the full 30 s budget when Gemini fallback is unconfigured", async () => {
    vi.useFakeTimers();
    try {
      const env = makeEnv({ GEMINI_API_KEY: undefined });
      const fetchImpl = vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            setTimeout(
              () => resolve(openAiJsonResponse(VALID_IDENTITY)),
              25_000,
            );
          }),
      );

      const pending = enrichNpcVisualIdentity(CANDIDATE, env, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });

      await vi.advanceTimersByTimeAsync(25_000);
      const result = await pending;

      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        status: "ready",
        identity: VALID_IDENTITY,
        meta: {
          schemaVersion: 1,
          promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
          source: "llm",
          model: "luna-fast",
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns 200 fallback with fallbackReason timeout when both providers exceed the 30 s total budget", async () => {
    vi.useFakeTimers();
    try {
      const env = makeEnv();
      const stalledFetch = vi.fn(
        (_url: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(
                init.signal?.reason ??
                  new DOMException("Timeout", "TimeoutError"),
              );
            });
          }),
      );

      const resPromise = handleAdminArtworkIdentity(
        new Request("https://example.test/api/admin/artwork/identity", {
          method: "POST",
          body: JSON.stringify(CANDIDATE),
        }),
        env,
        stalledFetch as unknown as typeof fetch,
      );

      await vi.advanceTimersByTimeAsync(IDENTITY_PRIMARY_TIMEOUT_MS);
      expect(stalledFetch).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(
        IDENTITY_TIMEOUT_MS - IDENTITY_PRIMARY_TIMEOUT_MS,
      );
      const res = await resPromise;
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        status: "fallback",
        identity: null,
        meta: {
          schemaVersion: 1,
          promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
          source: "fallback",
          fallbackReason: "timeout",
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns 200 fallback when unconfigured, timed out, or exhausted validation retries", async () => {
    expect(IDENTITY_TIMEOUT_MS).toBe(30_000);
    expect(IDENTITY_PRIMARY_TIMEOUT_MS).toBe(20_000);

    // 1. Unconfigured
    const unconfiguredEnv = makeEnv({
      OPENAI_API_KEY: undefined,
      GEMINI_API_KEY: undefined,
    });
    const fetchUnconfigured = vi.fn();
    const unconfiguredRes = await handleAdminArtworkIdentity(
      new Request("https://example.test/api/admin/artwork/identity", {
        method: "POST",
        body: JSON.stringify(CANDIDATE),
      }),
      unconfiguredEnv,
      fetchUnconfigured as unknown as typeof fetch,
    );
    expect(unconfiguredRes.status).toBe(200);
    expect(await unconfiguredRes.json()).toEqual({
      status: "fallback",
      identity: null,
      meta: {
        schemaVersion: 1,
        promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
        source: "fallback",
        fallbackReason: "unconfigured",
      },
    });
    expect(fetchUnconfigured).not.toHaveBeenCalled();

    // 2. Timeout
    const stalledFetch = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(
              init.signal?.reason ??
                new DOMException("Timeout", "TimeoutError"),
            );
          });
        }),
    );
    const timeoutRes = await handleAdminArtworkIdentity(
      new Request("https://example.test/api/admin/artwork/identity", {
        method: "POST",
        body: JSON.stringify(CANDIDATE),
      }),
      makeEnv(),
      stalledFetch as unknown as typeof fetch,
      20,
    );
    expect(timeoutRes.status).toBe(200);
    expect(await timeoutRes.json()).toMatchObject({
      status: "fallback",
      identity: null,
      meta: { source: "fallback", fallbackReason: "timeout" },
    });

    // 3. Exhausted semantic retries -> validation-failed
    const badFetch = vi.fn(async () =>
      openAiJsonResponse({
        ...VALID_IDENTITY,
        apparentAge: "youthful twenties",
      }),
    );
    const exhaustedRes = await enrichNpcVisualIdentity(CANDIDATE, makeEnv(), {
      fetchImpl: badFetch as unknown as typeof fetch,
    });
    expect(exhaustedRes).toEqual({
      status: "fallback",
      identity: null,
      meta: {
        schemaVersion: 1,
        promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
        source: "fallback",
        fallbackReason: "validation-failed",
      },
    });
    expect(badFetch).toHaveBeenCalledTimes(MAX_IDENTITY_ATTEMPTS);
  });

  it("returns 499 GENERATION_CANCELLED without audit log on caller abort, and enforces rate limits & auth", async () => {
    const env = makeEnv();
    const controller = new AbortController();
    const abortingFetch = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
          controller.abort();
        }),
    );

    const abortedRes = await handleAdminArtworkIdentity(
      new Request("https://example.test/api/admin/artwork/identity", {
        method: "POST",
        body: JSON.stringify(CANDIDATE),
        signal: controller.signal,
      }),
      env,
      abortingFetch as unknown as typeof fetch,
    );
    expect(abortedRes.status).toBe(499);
    expect(await abortedRes.json()).toEqual({
      error: { message: "Generation cancelled", code: "GENERATION_CANCELLED" },
    });
    expect(auditActions(env)).toEqual([]);

    // Wrong admin token -> 404
    const unauth = await handleAdminRoutes(
      new Request("https://example.test/api/admin/artwork/identity", {
        method: "POST",
        headers: { Authorization: "Bearer wrong" },
        body: JSON.stringify(CANDIDATE),
      }),
      env,
      "/api/admin/artwork/identity",
    );
    expect(unauth?.status).toBe(404);

    // Rate limiter -> 429
    const limit = vi.fn(async () => ({ success: false }));
    const limited = await handleAdminRoutes(
      new Request("https://example.test/api/admin/artwork/identity", {
        method: "POST",
        headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
        body: JSON.stringify(CANDIDATE),
      }),
      makeEnv({ ADMIN_ARTWORK_GENERATE_RATE_LIMITER: { limit } }),
      "/api/admin/artwork/identity",
    );
    expect(limited?.status).toBe(429);
  });

  it("forwards identityContext for Apolonia, repairs explicit appearance overrides, and rejects PII/malformed identityContext (#5963)", async () => {
    const unspecifiedList = {
      requirement: "unknown" as const,
      values: [],
      status: "unspecified" as const,
    };
    const unspecifiedSingle = {
      requirement: "unknown" as const,
      value: null,
      status: "unspecified" as const,
    };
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
            culturalHeritage: unspecifiedList,
            complexion: unspecifiedSingle,
            hairColour: unspecifiedList,
            hairTexture: unspecifiedSingle,
          },
        },
      },
      composition: {
        ...CANDIDATE.composition,
        age: "adult",
        physique: "lean-wiry",
      },
    };
    const apoloniaIdentity = {
      ...VALID_IDENTITY,
      apparentAge: "early thirties",
      physique: "lean, poised build",
      complexionAndMarks: "olive-tan skin with faint laugh lines",
      hairAndGrooming: "wavy dark-brown hair in a low clip",
      attireAndAccessories:
        "tailored charcoal blazer with forensic audit badge",
    };

    const env = makeEnv();
    const fetchImpl = vi.fn(async () => openAiJsonResponse(apoloniaIdentity));
    const res = await handleAdminArtworkIdentity(
      new Request("https://example.test/api/admin/artwork/identity", {
        method: "POST",
        body: JSON.stringify(apoloniaCandidate),
      }),
      env,
      fetchImpl as unknown as typeof fetch,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ready");
    expect(body.meta.promptVersion).toBe(NPC_VISUAL_IDENTITY_PROMPT_VERSION);

    const sentBody = JSON.parse(
      String((fetchImpl.mock.calls[0] as [unknown, RequestInit])[1].body),
    );
    expect(sentBody.messages[1].content).toContain("nationality=filipino");
    expect(sentBody.messages[0].content).toContain("Never stereotype");

    // Explicit appearance override triggers repair retry and validation-failed fallback if repeated
    const explicitCandidate = {
      ...apoloniaCandidate,
      proposal: {
        ...apoloniaCandidate.proposal,
        identityContext: {
          ...apoloniaCandidate.proposal.identityContext,
          facets: {
            ...apoloniaCandidate.proposal.identityContext.facets,
            complexion: {
              requirement: "requested" as const,
              value: "dark-brown",
              status: "explicit" as const,
            },
          },
        },
      },
    };
    const overrideFetch = vi.fn(async () =>
      openAiJsonResponse({
        ...apoloniaIdentity,
        complexionAndMarks: "pale porcelain skin",
      }),
    );
    const fallbackRes = await enrichNpcVisualIdentity(
      explicitCandidate,
      makeEnv(),
      { fetchImpl: overrideFetch as unknown as typeof fetch },
    );
    expect(fallbackRes.status).toBe("fallback");
    expect(fallbackRes.meta.fallbackReason).toBe("validation-failed");
    expect(overrideFetch).toHaveBeenCalledTimes(MAX_IDENTITY_ATTEMPTS);

    // Rejects PII/prose in identityContext with 400 INVALID_REQUEST
    const piiRes = await handleAdminArtworkIdentity(
      new Request("https://example.test/api/admin/artwork/identity", {
        method: "POST",
        body: JSON.stringify({
          ...apoloniaCandidate,
          proposal: {
            ...apoloniaCandidate.proposal,
            identityContext: {
              ...apoloniaCandidate.proposal.identityContext,
              facets: {
                ...apoloniaCandidate.proposal.identityContext.facets,
                nationality: {
                  requirement: "requested",
                  values: ["Apolonia from Manila"],
                  status: "explicit",
                },
              },
            },
          },
        }),
      }),
      makeEnv(),
      vi.fn() as unknown as typeof fetch,
    );
    expect(piiRes.status).toBe(400);
    expect(await piiRes.json()).toMatchObject({
      error: { code: "INVALID_REQUEST" },
    });
  });
});
