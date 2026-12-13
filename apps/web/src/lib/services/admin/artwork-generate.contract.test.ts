/**
 * Cross-layer contract test (#5926): wires the real frontend `ArtworkCurationService`
 * through a CORS-enforcing browser fetch simulator into the real `oracle-proxy`
 * `handleCorsPreflight` + `handleAdminRoutes` + `handleAdminArtworkGenerate`
 * handlers backed by an in-memory R2 bucket.
 */
import { describe, expect, it, vi } from "vitest";
import { AdminConsoleError } from "./admin-console";
import { ArtworkCurationService } from "./artwork-curation";
import {
  handleAdminRoutes,
  type AdminRouteDeps,
} from "../../../../../workers/oracle-proxy/src/admin-routes";
import type { AdminArtworkEnv } from "../../../../../workers/oracle-proxy/src/admin-artwork";
import { handleCorsPreflight } from "../../../../../workers/oracle-proxy/src/cors";
import { Bucket } from "../../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";

const ADMIN_TOKEN = "contract-admin-token";
const OPENAI_KEY = "sk-contract-test";
const WORKER_BASE = "https://oracle-proxy.test";

const SAMPLE_INPUT = {
  prompt: "Painterly tabletop RPG character illustration: pirate official.",
  orientation: "portrait" as const,
  quality: "high" as const,
  proposalKey: "npc:pirate:official",
};

function makeEnv(overrides: Partial<AdminArtworkEnv> = {}): AdminArtworkEnv {
  return {
    BUCKET: new Bucket(),
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    OPENAI_API_KEY: OPENAI_KEY,
    ALLOWED_ORIGINS: "https://staging.codexcryptica.com",
    ...overrides,
  };
}

function browserCorsFetch(
  origin: string,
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
    requestHeaders.set("Origin", origin);
    const preflightRequest = new Request(url, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": method,
        ...(requestedHeaders.length
          ? { "Access-Control-Request-Headers": requestedHeaders.join(", ") }
          : {}),
      },
    });
    const preflightResponse = handleCorsPreflight(preflightRequest, env);
    if (
      preflightResponse.headers.get("Access-Control-Allow-Origin") !== origin
    ) {
      throw new TypeError("CORS preflight failed");
    }
    const allowedMethods = (
      preflightResponse.headers.get("Access-Control-Allow-Methods") ?? ""
    )
      .split(",")
      .map((item) => item.trim().toUpperCase());
    if (!allowedMethods.includes(method)) {
      throw new TypeError(`CORS preflight disallowed method ${method}`);
    }
    const allowedHeaders = (
      preflightResponse.headers.get("Access-Control-Allow-Headers") ?? ""
    )
      .split(",")
      .map((item) => item.trim().toLowerCase());
    for (const header of requestedHeaders) {
      if (!allowedHeaders.includes(header.toLowerCase())) {
        throw new TypeError(`CORS preflight disallowed header ${header}`);
      }
    }

    const workerRequest = new Request(url, {
      ...init,
      method,
      headers: requestHeaders,
    });
    const signal = init?.signal;
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException("Aborted", "AbortError");
    }
    const response = await new Promise<Response | null>((resolve, reject) => {
      const onAbort = () =>
        reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
      signal?.addEventListener("abort", onAbort, { once: true });
      handleAdminRoutes(workerRequest, env, url.pathname, deps)
        .then(resolve, reject)
        .finally(() => signal?.removeEventListener("abort", onAbort));
    });
    if (!response) {
      throw new Error(`Unhandled route ${url.pathname}`);
    }
    if (response.headers.get("Access-Control-Allow-Origin") !== origin) {
      throw new TypeError("CORS response missing Access-Control-Allow-Origin");
    }
    return response;
  }) as typeof fetch;
}

describe("Artwork generation cross-layer contract (#5926)", () => {
  it("completes preflight + generation over real CORS and admin route handlers", async () => {
    const env = makeEnv();
    const openAiFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [{ b64_json: "AQID" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const service = new ArtworkCurationService(
      browserCorsFetch("https://staging.codexcryptica.com", env, {
        fetchImpl: openAiFetch as unknown as typeof fetch,
      }),
      WORKER_BASE,
    );

    const result = await service.generate(ADMIN_TOKEN, SAMPLE_INPUT);
    expect(result).toEqual({ image: "AQID", model: "gpt-image-2" });
    expect(openAiFetch).toHaveBeenCalledTimes(1);
  });

  it("returns CORS-valid 504 UPSTREAM_TIMEOUT when OpenAI stalls before headers instead of masking as network error", async () => {
    const env = makeEnv();
    const stalledOpenAiFetch = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(
              init.signal?.reason ?? new DOMException("aborted", "AbortError"),
            );
          });
        }),
    );
    const service = new ArtworkCurationService(
      browserCorsFetch("https://staging.codexcryptica.com", env, {
        fetchImpl: stalledOpenAiFetch as unknown as typeof fetch,
        generateTimeoutMs: 20,
      }),
      WORKER_BASE,
    );

    const error = await service
      .generate(ADMIN_TOKEN, SAMPLE_INPUT)
      .catch((cause) => cause);

    expect(error).toBeInstanceOf(AdminConsoleError);
    expect(error.status).toBe(504);
    expect(error.details).toEqual({ code: "UPSTREAM_TIMEOUT" });
    expect(error.message).toBe("The image service timed out.");
  });

  it("returns CORS-valid 504 UPSTREAM_TIMEOUT when OpenAI stalls while streaming the JSON body", async () => {
    const env = makeEnv();
    const slowBodyOpenAiFetch = vi.fn(async () => {
      const stream = new ReadableStream<Uint8Array>({
        start() {},
      });
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const service = new ArtworkCurationService(
      browserCorsFetch("https://staging.codexcryptica.com", env, {
        fetchImpl: slowBodyOpenAiFetch as unknown as typeof fetch,
        generateTimeoutMs: 20,
      }),
      WORKER_BASE,
    );

    const error = await service
      .generate(ADMIN_TOKEN, SAMPLE_INPUT)
      .catch((cause) => cause);

    expect(error).toBeInstanceOf(AdminConsoleError);
    expect(error.status).toBe(504);
    expect(error.details).toEqual({ code: "UPSTREAM_TIMEOUT" });
  });

  it("preserves real upstream 502 error details across CORS", async () => {
    const env = makeEnv();
    const failingOpenAiFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { message: "Safety system rejected this prompt." },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );
    const service = new ArtworkCurationService(
      browserCorsFetch("https://staging.codexcryptica.com", env, {
        fetchImpl: failingOpenAiFetch as unknown as typeof fetch,
      }),
      WORKER_BASE,
    );

    const error = await service
      .generate(ADMIN_TOKEN, SAMPLE_INPUT)
      .catch((cause) => cause);

    expect(error).toBeInstanceOf(AdminConsoleError);
    expect(error.status).toBe(502);
    expect(error.details).toEqual({ code: "UPSTREAM_ERROR" });
    expect(error.message).toContain("Safety system rejected this prompt.");
  });

  it("rejects disallowed origins at both preflight and admin route dispatch", async () => {
    const env = makeEnv();
    const preflight = handleCorsPreflight(
      new Request(`${WORKER_BASE}/api/admin/artwork/generate`, {
        method: "OPTIONS",
        headers: { Origin: "https://evil.example" },
      }),
      env,
    );
    expect(preflight.headers.has("Access-Control-Allow-Origin")).toBe(false);
    expect(preflight.headers.get("Vary")).toBe("Origin");

    const direct = await handleAdminRoutes(
      new Request(`${WORKER_BASE}/api/admin/artwork/generate`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ADMIN_TOKEN}`,
          Origin: "https://evil.example",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(SAMPLE_INPUT),
      }),
      env,
      "/api/admin/artwork/generate",
    );
    expect(direct?.status).toBe(403);
    expect(direct?.headers.has("Access-Control-Allow-Origin")).toBe(false);
    expect(direct?.headers.get("Vary")).toBe("Origin");
  });

  it("propagates operator AbortSignal to the upstream fetch and rethrows AbortError", async () => {
    const env = makeEnv();
    const controller = new AbortController();
    let upstreamAborted = false;
    const openAiFetch = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            upstreamAborted = true;
            reject(new DOMException("Aborted", "AbortError"));
          });
          controller.abort();
        }),
    );

    const directWorkerResponse = await handleAdminRoutes(
      new Request(`${WORKER_BASE}/api/admin/artwork/generate`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ADMIN_TOKEN}`,
          Origin: "https://staging.codexcryptica.com",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(SAMPLE_INPUT),
        signal: controller.signal,
      }),
      env,
      "/api/admin/artwork/generate",
      { fetchImpl: openAiFetch as unknown as typeof fetch },
    );
    expect(upstreamAborted).toBe(true);
    expect(directWorkerResponse?.status).toBe(499);
    expect(await directWorkerResponse?.json()).toEqual({
      error: { message: "Generation cancelled", code: "GENERATION_CANCELLED" },
    });

    const clientController = new AbortController();
    const service = new ArtworkCurationService(
      browserCorsFetch("https://staging.codexcryptica.com", env, {
        fetchImpl: vi.fn(
          (_url: string, init: RequestInit) =>
            new Promise<Response>((_resolve, reject) => {
              if (init.signal?.aborted) {
                reject(new DOMException("Aborted", "AbortError"));
                return;
              }
              init.signal?.addEventListener("abort", () => {
                reject(new DOMException("Aborted", "AbortError"));
              });
            }),
        ) as unknown as typeof fetch,
      }),
      WORKER_BASE,
    );
    const pending = service.generate(
      ADMIN_TOKEN,
      SAMPLE_INPUT,
      clientController.signal,
    );
    clientController.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("returns CORS-safe 500 ADMIN_INTERNAL_ERROR on unhandled worker errors", async () => {
    const env = makeEnv({
      BUCKET: {
        list: async () => {
          throw new Error(`boom ${ADMIN_TOKEN}`);
        },
      },
    });
    const service = new ArtworkCurationService(
      browserCorsFetch("https://staging.codexcryptica.com", env),
      WORKER_BASE,
    );

    const error = await service
      .listAudit(ADMIN_TOKEN, null)
      .catch((cause) => cause);

    expect(error).toBeInstanceOf(AdminConsoleError);
    expect(error.status).toBe(500);
    expect(error.details).toEqual({ code: "ADMIN_INTERNAL_ERROR" });
    expect(error.message).not.toContain(ADMIN_TOKEN);
  });

  it("surfaces CORS-safe 429 RATE_LIMITED when ADMIN_ARTWORK_GENERATE_RATE_LIMITER denies", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const openAiFetch = vi.fn();
    const env = makeEnv({
      ADMIN_ARTWORK_GENERATE_RATE_LIMITER: { limit },
    });
    const service = new ArtworkCurationService(
      browserCorsFetch("https://staging.codexcryptica.com", env, {
        fetchImpl: openAiFetch as unknown as typeof fetch,
      }),
      WORKER_BASE,
    );

    const error = await service
      .generate(ADMIN_TOKEN, { ...SAMPLE_INPUT, reviewer: "Mira" })
      .catch((cause) => cause);

    expect(error).toBeInstanceOf(AdminConsoleError);
    expect(error.status).toBe(429);
    expect(error.details).toEqual({ code: "RATE_LIMITED" });
    expect(error.message).toMatch(/Too many/i);
    expect(limit).toHaveBeenCalledTimes(1);
    expect(openAiFetch).not.toHaveBeenCalled();
  });

  it("records actor, key, and sha256 in audit logs across generate, upload, and listAudit", async () => {
    const env = makeEnv();
    const openAiFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [{ b64_json: "AQID" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const service = new ArtworkCurationService(
      browserCorsFetch("https://staging.codexcryptica.com", env, {
        fetchImpl: openAiFetch as unknown as typeof fetch,
      }),
      WORKER_BASE,
    );

    await service.generate(ADMIN_TOKEN, {
      ...SAMPLE_INPUT,
      reviewer: "Mira Voss",
    });

    // Minimal valid lossy VP8 WebP matching portrait display dimensions (768x1024).
    const webp = new Uint8Array(40);
    webp.set(new TextEncoder().encode("RIFF"), 0);
    webp.set(new TextEncoder().encode("WEBPVP8 "), 8);
    webp.set([32, 0, 0, 0], 4);
    webp.set([20, 0, 0, 0], 16);
    webp[20] = 0x30;
    webp.set([0x9d, 0x01, 0x2a], 23);
    webp[26] = 768 & 0xff;
    webp[27] = (768 >> 8) & 0x3f;
    webp[28] = 1024 & 0xff;
    webp[29] = (1024 >> 8) & 0x3f;
    webp[30] = 0x01;

    const uploaded = await service.upload(
      ADMIN_TOKEN,
      "npc-pirate-official-01",
      "display",
      new Blob([webp], { type: "image/webp" }),
      "Mira Voss",
    );

    const audit = await service.listAudit(ADMIN_TOKEN, null);
    const uploadEntry = audit.entries.find(
      (entry) => entry.action === "artwork.upload",
    );
    const generateEntry = audit.entries.find(
      (entry) => entry.action === "artwork.generate",
    );
    expect(generateEntry).toMatchObject({
      action: "artwork.generate",
      target: { kind: "artwork", id: SAMPLE_INPUT.proposalKey },
      actor: "Mira Voss",
    });
    expect(uploadEntry).toMatchObject({
      action: "artwork.upload",
      target: { kind: "artwork", id: "npc-pirate-official-01-display" },
      actor: "Mira Voss",
      key: uploaded.key,
      sha256: uploaded.sha256,
    });
  });
});
