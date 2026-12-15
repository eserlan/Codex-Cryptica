import { describe, expect, it, vi } from "vitest";
import { NPC_VISUAL_IDENTITY_PROMPT_VERSION } from "../../../../../packages/schema/src/admin-artwork";
import {
  ARTWORK_IMAGE_MODEL,
  GENERATE_TIMEOUT_MS,
  handleAdminArtworkGenerate,
  variantProblem,
  type AdminArtworkEnv,
} from "../admin-artwork";
import { handleAdminRoutes } from "../admin-routes";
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
    const env = makeEnv();
    for (const [method, path] of [
      ["GET", "/api/admin/artwork/gaps"],
      ["PATCH", `/api/admin/artwork/gaps/${"a".repeat(64)}`],
      ["GET", "/api/admin/artwork/catalogue/assets"],
      ["PUT", "/api/admin/artwork/catalogue/assets/npc-fantasy-smith-03"],
      ["DELETE", "/api/admin/artwork/catalogue/assets/npc-fantasy-smith-03"],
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

    // 2. npcCandidate without visualIdentity -> enriches inline via chat/completions and uses LLM prompt directly
    const inlinePrompt =
      "Painterly tabletop RPG character illustration, vertical 3:4 portrait: A middle-aged female smith in her late forties with a broad-shouldered sturdy build, square jaw, warm hazel eyes, chestnut braid with an iron pin, soot-smudged olive skin, wearing a waxed leather apron over rolled linen tunic, side view working at craft gear in three-quarter framing, subtle low-angle perspective, focused expression, warm ambient glow. Cohesive fantasy palette. No text, watermarks, borders or UI.";
    const inlineEnv = makeEnv();
    const inlineFetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).includes("/v1/chat/completions")) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      prompt: inlinePrompt,
                      identity: {
                        ...suppliedIdentity,
                        speciesTraits: null,
                      },
                    }),
                  },
                },
              ],
            }),
            { status: 200 },
          );
        }
        expect(JSON.parse(String(init?.body ?? "{}")).prompt).toBe(
          inlinePrompt,
        );
        return new Response(JSON.stringify({ data: [{ b64_json: "BAUG" }] }));
      },
    );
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
      promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
      source: "llm",
      model: "luna-fast",
    });
    expect(inlineBody.prompt).toBe(inlinePrompt);
    expect(inlineFetch).toHaveBeenCalledTimes(2);
    // Audit entry still omits identity/prompt prose
    expect(JSON.stringify(auditActions(inlineEnv))).not.toContain("square jaw");

    // 2b. promptEdited: true skips inline LLM enrichment and preserves manual prompt verbatim
    const editedEnv = makeEnv();
    const editedFetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        expect(String(url)).toContain("/v1/images/generations");
        expect(JSON.parse(String(init?.body ?? "{}")).prompt).toBe(
          "Operator custom hand-edited portrait prompt.",
        );
        return new Response(JSON.stringify({ data: [{ b64_json: "EDIT" }] }));
      },
    );
    const editedRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify({
          ...valid,
          prompt: "Operator custom hand-edited portrait prompt.",
          promptEdited: true,
          npcCandidate,
        }),
      }),
      editedEnv,
      editedFetch as unknown as typeof fetch,
    );
    expect(editedRes.status).toBe(200);
    expect(await editedRes.json()).toEqual({
      image: "EDIT",
      model: ARTWORK_IMAGE_MODEL,
    });
    expect(editedFetch).toHaveBeenCalledTimes(1);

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
        promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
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

  it("handles inline non-NPC prompt enhancement, promptMeta reuse, promptEdited verbatim pass-through, and fallback (#5983)", async () => {
    const promptCandidate = {
      key: "gap:monster-wyvern",
      type: "monster" as const,
      genre: "fantasy",
      primaryCues: ["wyvern"],
      settingCues: ["basalt-crag"],
      moodCues: ["fierce"],
      timeCues: ["dusk"],
      excludes: ["saddle"],
    };
    const enhancedPrompt =
      "Painterly tabletop RPG creature illustration, vertical 3:4 portrait with a clear full-body silhouette: A ragged slate-scaled wyvern perched on a jagged basalt crag at dusk, barbed tail coiled, tattered leathery wings spread wide for balance, scarred hide and fierce amber eyes, rim-lit by dying embers. Cohesive fantasy palette. No text, watermarks, borders or UI.";
    const basePrompt =
      "Painterly tabletop RPG creature illustration, vertical 3:4 portrait, clear full-body silhouette: wyvern. Atmospheric lighting, cohesive fantasy palette. No text, watermarks, borders or UI.";

    // 1. Inline enhancement on generate when promptCandidate is attached
    const inlineEnv = makeEnv();
    const inlineFetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).includes("/v1/chat/completions")) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({ prompt: enhancedPrompt }),
                  },
                },
              ],
            }),
            { status: 200 },
          );
        }
        expect(JSON.parse(String(init?.body ?? "{}")).prompt).toBe(
          enhancedPrompt,
        );
        return new Response(JSON.stringify({ data: [{ b64_json: "WYVN" }] }));
      },
    );
    const inlineRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify({
          prompt: basePrompt,
          orientation: "portrait",
          quality: "high",
          proposalKey: promptCandidate.key,
          promptCandidate,
        }),
      }),
      inlineEnv,
      inlineFetch as unknown as typeof fetch,
    );
    expect(inlineRes.status).toBe(200);
    expect(await inlineRes.json()).toEqual({
      image: "WYVN",
      model: ARTWORK_IMAGE_MODEL,
      prompt: enhancedPrompt,
      promptMeta: {
        promptVersion: 1,
        source: "llm",
        model: "luna-fast",
      },
    });
    expect(inlineFetch).toHaveBeenCalledTimes(2);

    // 2. Subsequent regenerate with promptMeta skips LLM call completely
    const regenFetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        expect(String(url)).toContain("/v1/images/generations");
        expect(JSON.parse(String(init?.body ?? "{}")).prompt).toBe(
          enhancedPrompt,
        );
        return new Response(JSON.stringify({ data: [{ b64_json: "RGN2" }] }));
      },
    );
    const regenRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify({
          prompt: enhancedPrompt,
          orientation: "portrait",
          quality: "high",
          proposalKey: promptCandidate.key,
          promptMeta: { promptVersion: 1, source: "llm", model: "luna-fast" },
        }),
      }),
      makeEnv(),
      regenFetch as unknown as typeof fetch,
    );
    expect(regenRes.status).toBe(200);
    expect(await regenRes.json()).toEqual({
      image: "RGN2",
      model: ARTWORK_IMAGE_MODEL,
      promptMeta: { promptVersion: 1, source: "llm", model: "luna-fast" },
    });
    expect(regenFetch).toHaveBeenCalledTimes(1);

    // 3. promptEdited: true skips LLM and uses operator prompt verbatim
    const editedFetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        expect(String(url)).toContain("/v1/images/generations");
        expect(JSON.parse(String(init?.body ?? "{}")).prompt).toBe(
          "Operator custom monster prompt.",
        );
        return new Response(JSON.stringify({ data: [{ b64_json: "EDMN" }] }));
      },
    );
    const editedRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify({
          prompt: "Operator custom monster prompt.",
          promptEdited: true,
          orientation: "portrait",
          quality: "high",
          proposalKey: promptCandidate.key,
          promptCandidate,
        }),
      }),
      makeEnv(),
      editedFetch as unknown as typeof fetch,
    );
    expect(editedRes.status).toBe(200);
    expect(await editedRes.json()).toEqual({
      image: "EDMN",
      model: ARTWORK_IMAGE_MODEL,
    });
    expect(editedFetch).toHaveBeenCalledTimes(1);

    // 4. Inline LLM failure falls back cleanly to housePrompt() without blocking gpt-image-2
    const fallbackFetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).includes("/v1/chat/completions")) {
          return new Response("down", { status: 502 });
        }
        expect(JSON.parse(String(init?.body ?? "{}")).prompt).toBe(basePrompt);
        return new Response(JSON.stringify({ data: [{ b64_json: "FLBK" }] }));
      },
    );
    const fallbackRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify({
          prompt: basePrompt,
          orientation: "portrait",
          quality: "high",
          proposalKey: promptCandidate.key,
          promptCandidate,
        }),
      }),
      makeEnv(),
      fallbackFetch as unknown as typeof fetch,
    );
    expect(fallbackRes.status).toBe(200);
    expect(await fallbackRes.json()).toEqual({
      image: "FLBK",
      model: ARTWORK_IMAGE_MODEL,
      promptMeta: {
        promptVersion: 1,
        source: "fallback",
        fallbackReason: "upstream-error",
      },
    });
    expect(fallbackFetch).toHaveBeenCalledTimes(2);
  });

  it("gates ANCESTRY_CONFLICTS on supplied visualIdentity in generate via FEATURE_FLAGS.npcAncestryConflicts", async () => {
    const halfOrcCandidate = {
      proposal: {
        key: "npc:fantasy:half-orc+warrior:adult:female",
        genre: "fantasy",
        archetype: "half-orc+warrior",
        requiredPrimary: ["half-orc", "warrior"],
        requiredDemographic: ["adult", "female"],
        optionalCues: [],
      },
      composition: {
        pose: "standing-alert",
        framing: "waist-up",
        cameraAngle: "eye-level",
        expression: "focused-calm",
        age: "adult",
        physique: "broad-stocky",
        genderPresentation: "female",
        lightingMood: "warm-ambient",
      },
    };
    const payload = {
      prompt:
        "Painterly tabletop RPG character illustration, vertical 3:4 portrait: An adult female half-orc warrior with elven ears in boiled leather armor.",
      orientation: "portrait",
      quality: "medium",
      proposalKey: halfOrcCandidate.proposal.key,
      npcCandidate: halfOrcCandidate,
      visualIdentity: {
        apparentAge: "late twenties",
        physique: "broad-shouldered build",
        presentation: "female",
        faceMorphology: "strong jaw, amber eyes",
        hairAndGrooming: "dark braided hair",
        complexionAndMarks: "olive-grey skin",
        attireAndAccessories: "boiled leather armor",
        speciesTraits: "delicate elven ears",
      },
    };

    // Off by default when FEATURE_FLAGS is unset
    const defaultRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
      makeEnv(),
      vi.fn(
        async () =>
          new Response(JSON.stringify({ data: [{ b64_json: "AQID" }] })),
      ) as unknown as typeof fetch,
    );
    expect(defaultRes.status).toBe(200);

    // Enforced when FEATURE_FLAGS enables npcAncestryConflicts
    const enforcedEnv = makeEnv({
      FEATURE_FLAGS: {
        get: async (key: string) =>
          key === "flags:prod"
            ? JSON.stringify({ npcAncestryConflicts: true })
            : null,
      },
    });
    const enforcedRes = await handleAdminArtworkGenerate(
      new Request("https://example.test/api/admin/artwork/generate", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
      enforcedEnv,
      vi.fn() as unknown as typeof fetch,
    );
    expect(enforcedRes.status).toBe(400);
    expect(await enforcedRes.json()).toMatchObject({
      error: { code: "INVALID_VISUAL_IDENTITY" },
    });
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
