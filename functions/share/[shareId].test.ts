import { describe, expect, it, vi } from "vitest";
import { createOnRequest } from "./[shareId]";
import { DEFAULT_SHARE_OG_IMAGE } from "../../packages/schema/src/generator-share-og";
import { generateShareId } from "../../apps/workers/oracle-proxy/src/generator-shares-storage";

const PORTRAIT_URL =
  "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-02-display-ebc65926c657.webp";

const SHELL_HTML = [
  "<!doctype html>",
  '<html lang="en">',
  "<head>",
  '\t<meta charset="utf-8" />',
  "\t<!-- fallback-social-metadata (scripts/inject-shell-og.mjs) -->",
  '\t<link rel="canonical" href="https://codexcryptica.com/" data-shell-canonical />',
  '\t<meta property="og:type" content="website" />',
  '\t<meta property="og:site_name" content="Codex Cryptica" />',
  '\t<meta property="og:title" content="Codex Cryptica — Default" />',
  '\t<meta property="og:description" content="Default desc" />',
  '\t<meta property="og:url" content="https://codexcryptica.com/" />',
  `\t<meta property="og:image" content="${DEFAULT_SHARE_OG_IMAGE}" />`,
  '\t<meta property="og:image:alt" content="Default alt" />',
  '\t<meta property="og:image:width" content="1600" />',
  '\t<meta property="og:image:height" content="1000" />',
  '\t<meta name="twitter:card" content="summary_large_image" />',
  '\t<meta name="twitter:title" content="Default" />',
  '\t<meta name="twitter:description" content="Default desc" />',
  `\t<meta name="twitter:image" content="${DEFAULT_SHARE_OG_IMAGE}" />`,
  '\t<meta name="twitter:image:alt" content="Default alt" />',
  "</head>",
  '<body><div id="app"></div></body>',
  "</html>",
].join("\n");

function makeContext(
  options: {
    shareId?: string;
    url?: string;
    method?: string;
    html?: string;
    status?: number;
    statusText?: string;
    contentType?: string;
    headers?: Record<string, string>;
    bucketGet?: (
      key: string,
    ) => Promise<{ text: () => Promise<string> } | null>;
  } = {},
) {
  const {
    shareId = "npc-mara-venn-abc123",
    method = "GET",
    html = SHELL_HTML,
    status = 200,
    statusText,
    contentType = "text/html; charset=utf-8",
    headers = {},
    bucketGet,
  } = options;
  const url = options.url ?? `https://codexcryptica.com/share/${shareId}`;
  const request = new Request(url, { method });
  const response = new Response(html, {
    status,
    ...(statusText !== undefined ? { statusText } : {}),
    headers: {
      "content-type": contentType,
      "content-length": "999",
      etag: '"stale-etag"',
      ...headers,
    },
  });
  const next = vi.fn().mockResolvedValue(response);
  return {
    context: {
      request,
      params: { shareId },
      env: bucketGet ? { BUCKET: { get: bucketGet } } : {},
      next,
    },
    next,
  };
}

describe("functions/share/[shareId] onRequest", () => {
  it("accepts a maximum-length ID generated for a share", async () => {
    const shareId = generateShareId(
      "g".repeat(80),
      "Long title ".repeat(40),
      "abcdef",
    );
    expect(shareId).toHaveLength(256);
    const bucketGet = vi.fn().mockResolvedValue({
      text: async () =>
        JSON.stringify({
          shareId,
          generatorId: "g".repeat(80),
          title: "Long title",
        }),
    });
    const handler = createOnRequest({
      fetch: vi
        .fn()
        .mockResolvedValue(
          new Response("Service unavailable", { status: 503 }),
        ) as unknown as typeof fetch,
    });
    const { context } = makeContext({ shareId, bucketGet });

    await handler(context as never);

    expect(bucketGet).toHaveBeenCalledWith(`generator-shares/${shareId}.json`);
  });

  it("injects portrait OG tags from R2 BUCKET fallback when proxy errors and sets no-store + noindex headers", async () => {
    const bucketGet = vi.fn().mockResolvedValue({
      text: async () =>
        JSON.stringify({
          shareId: "npc-mara-venn-abc123",
          generatorId: "npc",
          title: "Mara Venn",
          createdAt: "2026-12-14T12:00:00Z",
          metadata: {
            description: "Watchful wayfarer.",
            imageUrl: PORTRAIT_URL,
            portraitUrl: PORTRAIT_URL,
            portraitAlt: "Ranger in green tunic.",
            imageWidth: 768,
            imageHeight: 1024,
          },
        }),
    });
    const handler = createOnRequest({
      fetch: vi
        .fn()
        .mockResolvedValue(
          new Response("Service unavailable", { status: 503 }),
        ) as unknown as typeof fetch,
    });
    const { context } = makeContext({ bucketGet });

    const res = await handler(context as never);
    const html = await res.text();

    expect(bucketGet).toHaveBeenCalledWith(
      "generator-shares/npc-mara-venn-abc123.json",
    );
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(res.headers.get("content-length")).toBeNull();
    expect(res.headers.get("etag")).toBeNull();
    expect(html).toContain(
      `<meta property="og:image" content="${PORTRAIT_URL}" />`,
    );
    expect(html).toContain('<meta property="og:image:width" content="768" />');
    expect(html).toContain(
      '<meta property="og:image:height" content="1024" />',
    );
    expect(html).toContain(
      '<meta name="twitter:image:alt" content="Ranger in green tunic." />',
    );
    expect(html.match(/property="og:image"/g)).toHaveLength(1);
    expect(html).not.toContain(DEFAULT_SHARE_OG_IMAGE);
  });

  it("falls back to oracle-proxy fetch when BUCKET binding is absent", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          shareId: "bbeg-kava-111222",
          generatorId: "bbeg-generator",
          title: "Archon Kava",
          metadata: {
            description: "Schemes from the obsidian spire.",
            portraitUrl: PORTRAIT_URL,
            imageWidth: 768,
            imageHeight: 1024,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });
    const { context } = makeContext({
      shareId: "bbeg-kava-111222",
      url: "https://preview.codex-cryptica.pages.dev/share/bbeg-kava-111222",
    });

    const res = await handler(context as never);
    const html = await res.text();

    expect(mockFetch).toHaveBeenCalledWith(
      "https://oracle-proxy.espen-erlandsen.workers.dev/api/generator-shares/bbeg-kava-111222",
      expect.objectContaining({
        headers: {
          Accept: "application/json",
          "X-Codex-Share-Og": "1",
        },
      }),
    );
    expect(html).toContain(
      '<meta property="og:url" content="https://preview.codex-cryptica.pages.dev/share/bbeg-kava-111222" />',
    );
    expect(html).toContain(
      `<meta property="og:image" content="${PORTRAIT_URL}" />`,
    );
  });

  it("sanitizes untrusted portraitUrl/imageUrl from stored data back to safe default OG image", async () => {
    const bucketGet = vi.fn().mockResolvedValue({
      text: async () =>
        JSON.stringify({
          shareId: "npc-forged-123456",
          generatorId: "npc",
          title: "Forged NPC",
          metadata: {
            portraitUrl: "https://evil.example/evil.webp",
            imageUrl: "javascript:alert(1)",
          },
        }),
    });
    const handler = createOnRequest({
      fetch: vi
        .fn()
        .mockResolvedValue(
          new Response("Service unavailable", { status: 503 }),
        ) as unknown as typeof fetch,
    });
    const { context } = makeContext({
      shareId: "npc-forged-123456",
      bucketGet,
    });

    const res = await handler(context as never);
    const html = await res.text();

    expect(html).not.toContain("evil.example");
    expect(html).not.toContain("javascript:");
    expect(html).toContain(
      `<meta property="og:image" content="${DEFAULT_SHARE_OG_IMAGE}" />`,
    );
  });

  it("prefers oracle-proxy with X-Codex-Share-Og: 1 so D1 shares get OG metadata without requiring R2", async () => {
    const bucketGet = vi.fn().mockResolvedValue(null);
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          shareId: "npc-d1-only-111222",
          generatorId: "npc",
          title: "Kaelen Voss",
          metadata: {
            description: "Harbor informant.",
            portraitUrl: PORTRAIT_URL,
            imageWidth: 768,
            imageHeight: 1024,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });
    const { context } = makeContext({
      shareId: "npc-d1-only-111222",
      bucketGet,
    });

    const res = await handler(context as never);
    const html = await res.text();

    expect(bucketGet).not.toHaveBeenCalled();
    expect(mockFetch).toHaveBeenCalledWith(
      "https://oracle-proxy.espen-erlandsen.workers.dev/api/generator-shares/npc-d1-only-111222",
      expect.objectContaining({
        headers: {
          Accept: "application/json",
          "X-Codex-Share-Og": "1",
        },
      }),
    );
    expect(html).toContain(
      `<meta property="og:image" content="${PORTRAIT_URL}" />`,
    );
  });

  it("returns 404 without leaking metadata when oracle-proxy returns 404 for a D1-revoked share even if a same-ID R2 object exists", async () => {
    const bucketGet = vi.fn().mockResolvedValue({
      text: async () =>
        JSON.stringify({
          shareId: "npc-revoked-dup-123456",
          generatorId: "npc",
          title: "Revoked Secret Title",
          metadata: {
            description: "Revoked secret description.",
            portraitUrl: PORTRAIT_URL,
            imageWidth: 768,
            imageHeight: 1024,
          },
        }),
    });
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Share not found" } }), {
        status: 404,
      }),
    );
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });
    const { context } = makeContext({
      shareId: "npc-revoked-dup-123456",
      status: 200,
      statusText: "OK",
      bucketGet,
    });

    const res = await handler(context as never);
    const body = await res.text();

    expect(res.status).toBe(404);
    expect(res.statusText).not.toBe("OK");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(bucketGet).not.toHaveBeenCalled();
    expect(body).toBe(SHELL_HTML);
    expect(body).not.toContain("Revoked Secret Title");
    expect(body).not.toContain("Revoked secret description.");
    expect(body).not.toContain(PORTRAIT_URL);
  });

  it("returns 404 with no-store/noindex when oracle-proxy returns 404", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(new Response("Not found", { status: 404 }));
    const bucketGet = vi.fn().mockResolvedValue(null);
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });
    const { context } = makeContext({
      shareId: "npc-revoked-000111",
      status: 200,
      statusText: "OK",
      bucketGet,
    });

    const res = await handler(context as never);
    expect(res.status).toBe(404);
    expect(res.statusText).not.toBe("OK");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://oracle-proxy.espen-erlandsen.workers.dev/api/generator-shares/npc-revoked-000111",
      expect.objectContaining({
        headers: {
          Accept: "application/json",
          "X-Codex-Share-Og": "1",
        },
      }),
    );
    expect(await res.text()).toBe(SHELL_HTML);
  });

  it("rewrites a 404 SPA shell from context.next() to 200 with OG metadata for a valid share", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          shareId: "npc-mara-venn-abc123",
          generatorId: "npc",
          title: "Mara Venn",
          metadata: {
            description: "Watchful wayfarer.",
            portraitUrl: PORTRAIT_URL,
            imageWidth: 768,
            imageHeight: 1024,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });
    const { context } = makeContext({
      status: 404,
      statusText: "Not Found",
    });

    const res = await handler(context as never);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(res.statusText).not.toBe("Not Found");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(html).toContain(
      "<title data-shell-meta>Mara Venn | Codex Cryptica</title>",
    );
    expect(html).toContain(
      `<meta property="og:image" content="${PORTRAIT_URL}" />`,
    );
  });

  it("returns 404 when oracle-proxy returns 410 Gone", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(new Response("Gone", { status: 410 }));
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });
    const { context } = makeContext({
      shareId: "npc-gone-000111",
      status: 404,
      statusText: "Not Found",
    });

    const res = await handler(context as never);
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(await res.text()).toBe(SHELL_HTML);
  });

  it.each([
    ["500 error", new Response("Server error", { status: 500 })],
    ["429 rate limit", new Response("Too many requests", { status: 429 })],
    ["invalid JSON", new Response("not-json{", { status: 200 })],
    [
      "missing required fields",
      new Response(JSON.stringify({ shareId: "only-id" }), { status: 200 }),
    ],
  ])(
    "fails open to 200 generic shell on oracle-proxy %s",
    async (_label, upstreamResponse) => {
      const mockFetch = vi.fn().mockResolvedValue(upstreamResponse);
      const handler = createOnRequest({
        fetch: mockFetch as unknown as typeof fetch,
      });
      const { context } = makeContext({
        shareId: "npc-fallback-123456",
        status: 404,
        statusText: "Not Found",
      });

      const res = await handler(context as never);
      expect(res.status).toBe(200);
      expect(res.statusText).not.toBe("Not Found");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-robots-tag")).toBe("noindex, follow");
      expect(await res.text()).toBe(SHELL_HTML);
    },
  );

  it("fails open when proxy fetch fails or times out", async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error("TimeoutError"));
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });
    const { context } = makeContext({
      shareId: "npc-timeout-123456",
      status: 404,
      statusText: "Not Found",
    });

    const res = await handler(context as never);
    expect(res.status).toBe(200);
    expect(res.statusText).not.toBe("Not Found");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(await res.text()).toBe(SHELL_HTML);
  });

  it("handles HEAD requests with matching 200/404 status, empty body, and X-Codex-Share-Og: 1", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            shareId: "npc-mara-venn-abc123",
            generatorId: "npc",
            title: "Mara Venn",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(new Response("Not found", { status: 404 }));
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });

    const foundCtx = makeContext({
      method: "HEAD",
      status: 404,
      statusText: "Not Found",
    });
    const foundRes = await handler(foundCtx.context as never);
    expect(foundRes.status).toBe(200);
    expect(foundRes.statusText).not.toBe("Not Found");
    expect(foundRes.headers.get("cache-control")).toBe("no-store");
    expect(foundRes.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(foundRes.headers.get("content-length")).toBeNull();
    expect(foundRes.headers.get("etag")).toBeNull();
    expect(await foundRes.text()).toBe("");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://oracle-proxy.espen-erlandsen.workers.dev/api/generator-shares/npc-mara-venn-abc123",
      expect.objectContaining({
        headers: {
          Accept: "application/json",
          "X-Codex-Share-Og": "1",
        },
      }),
    );

    const missingCtx = makeContext({
      shareId: "npc-missing-000111",
      method: "HEAD",
      status: 200,
      statusText: "OK",
    });
    const missingRes = await handler(missingCtx.context as never);
    expect(missingRes.status).toBe(404);
    expect(missingRes.statusText).not.toBe("OK");
    expect(missingRes.headers.get("cache-control")).toBe("no-store");
    expect(missingRes.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(await missingRes.text()).toBe("");
  });

  it("returns 404 without calling R2 or oracle-proxy for invalid shareIds or 'public', and skips non-HTML responses", async () => {
    const bucketGet = vi.fn();
    const mockFetch = vi.fn();
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });

    for (const badShareId of ["../etc/passwd", "public", "PUBLIC"]) {
      const badCtx = makeContext({ shareId: badShareId, bucketGet });
      const badRes = await handler(badCtx.context as never);
      expect(badRes.status).toBe(404);
      expect(badRes.headers.get("cache-control")).toBe("no-store");
      expect(badRes.headers.get("x-robots-tag")).toBe("noindex, follow");
      expect(await badRes.text()).toBe(SHELL_HTML);
    }
    expect(bucketGet).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();

    const jsonResCtx = makeContext({
      shareId: "npc-mara-venn-abc123",
      contentType: "application/json",
      html: '{"ok":true}',
      bucketGet,
    });
    const jsonRes = await handler(jsonResCtx.context as never);
    expect(await jsonRes.text()).toBe('{"ok":true}');
    expect(bucketGet).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
