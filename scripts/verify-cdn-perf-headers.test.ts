import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  extractImmutableChunkUrl,
  isSourcemapResponse,
  normalizeBaseUrl,
  parseCliArgs,
  verifyCdnPerfHeaders,
} from "./verify-cdn-perf-headers.mjs";

const CHUNK_PATH = "/_app/immutable/chunks/DWzqetf1.js";
const HOME_HTML = `<!doctype html><html><head><link rel="modulepreload" href="${CHUNK_PATH}"></head><body>Codex Cryptica</body></html>`;
const CLEAN_MARKETING_HTML =
  '<!doctype html><html><head><link rel="stylesheet" href="/_app/immutable/assets/0.abc123.css"></head><body>Codex Cryptica</body></html>';

function makeResponse({
  status = 200,
  headers = {},
  body = "",
}: {
  status?: number;
  headers?: Record<string, string>;
  body?: string;
}) {
  return new Response(body, { status, headers });
}

function createHealthyFetch({
  chunkMapResponse = makeResponse({
    status: 404,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
    body: "<!doctype html><html><body>Not found</body></html>",
  }),
  overrides = {},
}: {
  chunkMapResponse?: Response;
  overrides?: Record<
    string,
    (init?: RequestInit) => Promise<Response> | Response
  >;
} = {}) {
  const calls: string[] = [];
  const defaults: Record<string, () => Response> = {
    "/": () =>
      makeResponse({
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        body: HOME_HTML,
      }),
    [CHUNK_PATH]: () =>
      makeResponse({
        status: 200,
        headers: {
          "content-type": "application/javascript; charset=utf-8",
          "cache-control": "public, max-age=31536000, immutable",
        },
        body: "export const ok = true;",
      }),
    [`${CHUNK_PATH}.map`]: () => chunkMapResponse.clone(),
    "/_app/version.json": () =>
      makeResponse({
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-cache, must-revalidate",
        },
        body: '{"version":"1.2.3"}',
      }),
    "/generators/heist": () =>
      makeResponse({
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        body: CLEAN_MARKETING_HTML,
      }),
    "/answers/how-do-you-run-a-heist-in-a-tabletop-rpg": () =>
      makeResponse({
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        body: CLEAN_MARKETING_HTML,
      }),
  };

  const fetchFn = async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : String(input);
    calls.push(url);
    expect(init?.signal).toBeInstanceOf(AbortSignal);

    const pathname = new URL(url).pathname;
    if (overrides[pathname]) {
      return overrides[pathname](init);
    }
    const handler = defaults[pathname];
    if (handler) {
      return handler();
    }
    throw new Error(`Unexpected URL requested in test: ${url}`);
  };

  return { fetchFn, calls };
}

describe("normalizeBaseUrl", () => {
  test("strips trailing slashes from http/https origins", () => {
    expect(normalizeBaseUrl("https://staging.codexcryptica.com/")).toBe(
      "https://staging.codexcryptica.com",
    );
    expect(normalizeBaseUrl("https://codexcryptica.com///")).toBe(
      "https://codexcryptica.com",
    );
  });

  test("rejects missing, non-http, or malformed URLs", () => {
    expect(() => normalizeBaseUrl("")).toThrow();
    expect(() => normalizeBaseUrl("not-a-url")).toThrow();
    expect(() => normalizeBaseUrl("ftp://codexcryptica.com")).toThrow();
  });
});

describe("extractImmutableChunkUrl", () => {
  test("extracts an immutable chunk JS path and ignores .js.map", () => {
    expect(extractImmutableChunkUrl(HOME_HTML)).toBe(CHUNK_PATH);
    expect(
      extractImmutableChunkUrl(
        '<script src="./_app/immutable/chunks/entry.B1_2-c.js"></script>',
      ),
    ).toBe("/_app/immutable/chunks/entry.B1_2-c.js");
    expect(
      extractImmutableChunkUrl(
        '<a href="/_app/immutable/chunks/DWzqetf1.js.map">map</a>',
      ),
    ).toBeNull();
    expect(
      extractImmutableChunkUrl("<html><body>no chunks</body></html>"),
    ).toBeNull();
  });
});

describe("isSourcemapResponse", () => {
  test("accepts 404 text/html and 200 text/html SPA fallbacks without sourcemap JSON", () => {
    expect(
      isSourcemapResponse({
        status: 404,
        headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
        body: "<!doctype html><html><body>404</body></html>",
      }),
    ).toBe(false);

    expect(
      isSourcemapResponse({
        status: 200,
        headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
        body: HOME_HTML,
      }),
    ).toBe(false);
  });

  test("flags leaked sourcemap JSON or non-HTML 200 responses", () => {
    expect(
      isSourcemapResponse({
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        body: '{"version":3,"sources":[],"mappings":"AAAA"}',
      }),
    ).toBe(true);

    expect(
      isSourcemapResponse({
        status: 200,
        headers: new Headers({ "content-type": "text/plain; charset=utf-8" }),
        body: "not html",
      }),
    ).toBe(true);

    expect(
      isSourcemapResponse({
        status: 200,
        headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
        body: '{"version":3,"mappings":"AAAA"}',
      }),
    ).toBe(true);
  });
});

describe("parseCliArgs", () => {
  test("parses --base-url and optional --timeout-ms and fails on missing --base-url", () => {
    expect(
      parseCliArgs([
        "--base-url",
        "https://staging.codexcryptica.com/",
        "--timeout-ms",
        "5000",
      ]),
    ).toEqual({
      baseUrl: "https://staging.codexcryptica.com",
      timeoutMs: 5000,
    });

    expect(parseCliArgs(["--base-url=https://codexcryptica.com"])).toEqual({
      baseUrl: "https://codexcryptica.com",
      timeoutMs: 15_000,
    });

    expect(() => parseCliArgs([])).toThrow(/--base-url/);
    expect(() =>
      parseCliArgs([
        "--base-url",
        "https://codexcryptica.com",
        "--timeout-ms",
        "0",
      ]),
    ).toThrow(/--timeout-ms/);
  });
});

describe("verifyCdnPerfHeaders", () => {
  test("passes when immutable chunk, 404 .js.map, version.json, and marketing HTML are healthy", async () => {
    const { fetchFn, calls } = createHealthyFetch();

    const result = await verifyCdnPerfHeaders({
      baseUrl: "https://staging.codexcryptica.com/",
      fetchFn,
      retryDelayMs: 0,
    });

    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.baseUrl).toBe("https://staging.codexcryptica.com");
    expect(result.chunkPath).toBe(CHUNK_PATH);
    expect(result.checks.every((check) => check.ok)).toBe(true);
    expect(calls).toEqual([
      "https://staging.codexcryptica.com/",
      `https://staging.codexcryptica.com${CHUNK_PATH}`,
      `https://staging.codexcryptica.com${CHUNK_PATH}.map`,
      "https://staging.codexcryptica.com/_app/version.json",
      "https://staging.codexcryptica.com/generators/heist",
      "https://staging.codexcryptica.com/answers/how-do-you-run-a-heist-in-a-tabletop-rpg",
    ]);
  });

  test("accepts 200 text/html SPA fallback on .js.map", async () => {
    const { fetchFn } = createHealthyFetch({
      chunkMapResponse: makeResponse({
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        body: HOME_HTML,
      }),
    });

    const result = await verifyCdnPerfHeaders({
      baseUrl: "https://codexcryptica.com",
      fetchFn,
      retryDelayMs: 0,
    });

    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
  });

  test("fails when / does not contain an immutable JS chunk URL", async () => {
    const { fetchFn } = createHealthyFetch({
      overrides: {
        "/": () =>
          makeResponse({
            status: 200,
            headers: { "content-type": "text/html" },
            body: "<html><body>empty shell</body></html>",
          }),
      },
    });

    const result = await verifyCdnPerfHeaders({
      baseUrl: "https://staging.codexcryptica.com",
      fetchFn,
      retryDelayMs: 0,
    });

    expect(result.ok).toBe(false);
    expect(result.failures.some((f) => f.check === "immutable-chunk")).toBe(
      true,
    );
    expect(result.failures.some((f) => f.check === "sourcemap-stripped")).toBe(
      true,
    );
  });

  test("fails when immutable chunk lacks max-age=31536000 or immutable", async () => {
    const { fetchFn } = createHealthyFetch({
      overrides: {
        [CHUNK_PATH]: () =>
          makeResponse({
            status: 200,
            headers: {
              "content-type": "application/javascript",
              "cache-control": "public, max-age=14400, must-revalidate",
            },
            body: "export const x = 1;",
          }),
      },
    });

    const result = await verifyCdnPerfHeaders({
      baseUrl: "https://codexcryptica.com",
      fetchFn,
      retryDelayMs: 0,
    });

    expect(result.ok).toBe(false);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0].check).toBe("immutable-chunk");
  });

  test("fails when .js.map leaks application/json sourcemap or 200 text/plain", async () => {
    for (const leakedResponse of [
      makeResponse({
        status: 200,
        headers: { "content-type": "application/json" },
        body: '{"version":3,"sources":["a.js"],"mappings":"AAAA"}',
      }),
      makeResponse({
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8" },
        body: "plain map leak",
      }),
    ]) {
      const { fetchFn } = createHealthyFetch({
        chunkMapResponse: leakedResponse,
      });

      const result = await verifyCdnPerfHeaders({
        baseUrl: "https://staging.codexcryptica.com",
        fetchFn,
        retryDelayMs: 0,
      });

      expect(result.ok).toBe(false);
      expect(result.failures).toHaveLength(1);
      expect(result.failures[0].check).toBe("sourcemap-stripped");
    }
  });

  test("fails when /_app/version.json returns immutable or omits no-cache", async () => {
    for (const cacheControl of [
      "public, max-age=31536000, immutable",
      "public, max-age=60",
    ]) {
      const { fetchFn } = createHealthyFetch({
        overrides: {
          "/_app/version.json": () =>
            makeResponse({
              status: 200,
              headers: {
                "content-type": "application/json",
                "cache-control": cacheControl,
              },
              body: '{"version":"1.2.3"}',
            }),
        },
      });

      const result = await verifyCdnPerfHeaders({
        baseUrl: "https://staging.codexcryptica.com",
        fetchFn,
        retryDelayMs: 0,
      });

      expect(result.ok).toBe(false);
      expect(result.failures).toHaveLength(1);
      expect(result.failures[0].check).toBe("version-json");
    }
  });

  test("fails when /generators/heist or the answer page references app-icons.", async () => {
    for (const route of [
      "/generators/heist",
      "/answers/how-do-you-run-a-heist-in-a-tabletop-rpg",
    ]) {
      const { fetchFn } = createHealthyFetch({
        overrides: {
          [route]: () =>
            makeResponse({
              status: 200,
              headers: { "content-type": "text/html; charset=utf-8" },
              body: '<html><head><link rel="stylesheet" href="/_app/immutable/assets/app-icons.deadbeef.css"></head></html>',
            }),
        },
      });

      const result = await verifyCdnPerfHeaders({
        baseUrl: "https://staging.codexcryptica.com",
        fetchFn,
        retryDelayMs: 0,
      });

      expect(result.ok).toBe(false);
      expect(result.failures).toHaveLength(1);
      expect(result.failures[0].check).toContain("marketing-icon-css");
    }
  });

  test("retries transient 5xx responses and succeeds if edge recovers, or fails after maxAttempts", async () => {
    let versionAttempts = 0;
    const { fetchFn: recoveringFetch } = createHealthyFetch({
      overrides: {
        "/_app/version.json": () => {
          versionAttempts += 1;
          if (versionAttempts < 2) {
            return makeResponse({ status: 503, body: "edge propagating" });
          }
          return makeResponse({
            status: 200,
            headers: {
              "content-type": "application/json",
              "cache-control": "no-cache, must-revalidate",
            },
            body: '{"version":"1.2.3"}',
          });
        },
      },
    });

    const recovered = await verifyCdnPerfHeaders({
      baseUrl: "https://staging.codexcryptica.com",
      fetchFn: recoveringFetch,
      retryDelayMs: 0,
      maxAttempts: 3,
    });
    expect(recovered.ok).toBe(true);
    expect(versionAttempts).toBe(2);

    let mapAttempts = 0;
    const { fetchFn: failingFetch } = createHealthyFetch({
      overrides: {
        [`${CHUNK_PATH}.map`]: () => {
          mapAttempts += 1;
          return makeResponse({ status: 502, body: "bad gateway" });
        },
      },
    });

    const failed = await verifyCdnPerfHeaders({
      baseUrl: "https://staging.codexcryptica.com",
      fetchFn: failingFetch,
      retryDelayMs: 0,
      maxAttempts: 3,
    });
    expect(failed.ok).toBe(false);
    expect(mapAttempts).toBe(3);
    expect(failed.failures.some((f) => f.check === "sourcemap-stripped")).toBe(
      true,
    );
  });

  test("cancels hung requests via AbortSignal.timeout and reports failure cleanly", async () => {
    let aborted = false;
    const { fetchFn } = createHealthyFetch({
      overrides: {
        "/_app/version.json": (init) =>
          new Promise<Response>((_, reject) => {
            const signal = init?.signal;
            if (!signal) {
              reject(new Error("Missing AbortSignal"));
              return;
            }
            if (signal.aborted) {
              aborted = true;
              reject(signal.reason);
              return;
            }
            signal.addEventListener(
              "abort",
              () => {
                aborted = true;
                reject(signal.reason);
              },
              { once: true },
            );
          }),
      },
    });

    const result = await verifyCdnPerfHeaders({
      baseUrl: "https://staging.codexcryptica.com",
      fetchFn,
      timeoutMs: 15,
      retryDelayMs: 0,
      maxAttempts: 2,
    });

    expect(aborted).toBe(true);
    expect(result.ok).toBe(false);
    expect(result.failures.some((f) => f.check === "version-json")).toBe(true);
  });

  test("CLI exits 1 with a clear error when --base-url is missing", () => {
    const proc = spawnSync("bun", ["scripts/verify-cdn-perf-headers.mjs"], {
      encoding: "utf8",
    });

    expect(proc.status).toBe(1);
    expect(proc.stderr).toContain("--base-url");
  });
});
