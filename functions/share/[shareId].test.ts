import { describe, expect, it, vi } from "vitest";
import { createOnRequest, onRequest } from "./[shareId]";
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
    contentType = "text/html; charset=utf-8",
    headers = {},
    bucketGet,
  } = options;
  const url = options.url ?? `https://codexcryptica.com/share/${shareId}`;
  const request = new Request(url, { method });
  const response = new Response(html, {
    status,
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
    const { context } = makeContext({ shareId, bucketGet });

    await onRequest(context as never);

    expect(bucketGet).toHaveBeenCalledWith(`generator-shares/${shareId}.json`);
  });

  it("injects portrait OG tags from R2 BUCKET and sets no-store + noindex headers", async () => {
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
    const { context } = makeContext({ bucketGet });

    const res = await onRequest(context as never);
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
    const { context } = makeContext({
      shareId: "npc-forged-123456",
      bucketGet,
    });

    const res = await onRequest(context as never);
    const html = await res.text();

    expect(html).not.toContain("evil.example");
    expect(html).not.toContain("javascript:");
    expect(html).toContain(
      `<meta property="og:image" content="${DEFAULT_SHARE_OG_IMAGE}" />`,
    );
  });

  it("falls back to oracle-proxy with X-Codex-Share-Og: 1 on R2 miss so D1 shares get OG metadata", async () => {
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

    expect(bucketGet).toHaveBeenCalledWith(
      "generator-shares/npc-d1-only-111222.json",
    );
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

  it("fails open with no-store/noindex when R2 misses and oracle-proxy returns 404", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(new Response("Not found", { status: 404 }));
    const bucketGet = vi.fn().mockResolvedValue(null);
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });
    const { context } = makeContext({
      shareId: "npc-revoked-000111",
      bucketGet,
    });

    const res = await handler(context as never);
    expect(res.status).toBe(200);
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

  it("fails open when proxy fetch fails or times out", async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error("TimeoutError"));
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });
    const { context } = makeContext({ shareId: "npc-timeout-123456" });

    const res = await handler(context as never);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(await res.text()).toBe(SHELL_HTML);
  });

  it("skips rewriting invalid shareIds and non-HTML responses", async () => {
    const bucketGet = vi.fn();
    const badId = makeContext({ shareId: "../etc/passwd", bucketGet });
    const badRes = await onRequest(badId.context as never);
    expect(await badRes.text()).toBe(SHELL_HTML);
    expect(bucketGet).not.toHaveBeenCalled();

    const jsonResCtx = makeContext({
      shareId: "npc-mara-venn-abc123",
      contentType: "application/json",
      html: '{"ok":true}',
      bucketGet,
    });
    const jsonRes = await onRequest(jsonResCtx.context as never);
    expect(await jsonRes.text()).toBe('{"ok":true}');
    expect(bucketGet).not.toHaveBeenCalled();
  });
});
