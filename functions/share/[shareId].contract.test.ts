import { describe, expect, it, vi } from "vitest";
import { createOnRequest } from "./[shareId]";
import { injectShellOg } from "../../apps/web/scripts/inject-shell-og.mjs";
import { GeneratorShareSchema } from "../../packages/schema/src/generator-share";
import { DEFAULT_SHARE_OG_IMAGE } from "../../packages/schema/src/generator-share-og";

const REAL_SHELL_TEMPLATE = [
  "<!doctype html>",
  '<html lang="en">',
  "<head>",
  '\t<meta charset="utf-8" />',
  '\t<meta name="viewport" content="width=device-width, initial-scale=1" />',
  "</head>",
  '<body><div id="app"></div></body>',
  "</html>",
].join("\n");

function buildReal404ShellHtml(): string {
  const result = injectShellOg(REAL_SHELL_TEMPLATE);
  if (result.status !== "injected") {
    throw new Error(`Expected injected shell HTML, got ${result.status}`);
  }
  return result.html;
}

const VALID_IMAGE_URL =
  "https://assets.codexcryptica.com/adventure-artwork/loc-contemporary-industrial-01-display-8dae7aa39faf.webp";

function makeSharePayload(
  overrides: Partial<{
    shareId: string;
    title: string;
    description: string;
    imageUrl: string;
  }> = {},
) {
  return {
    shareId:
      overrides.shareId ??
      "adventure-generator-three-days-without-a-sky-a58fe8",
    generatorId: "adventure-generator",
    title: overrides.title ?? "Three Days Without a Sky",
    content:
      "# Three Days Without a Sky\n\nA dark cloud settles over the dockyards.",
    metadata: {
      description:
        overrides.description ??
        "A three-day urban survival mystery in the flooded industrial district.",
      theme: "Contemporary",
      labels: ["Urban", "Mystery"],
      generatorPath: "/generators/adventure-generator",
      imageUrl: overrides.imageUrl ?? VALID_IMAGE_URL,
      imageWidth: 1200,
      imageHeight: 675,
      silhouette: "location",
      illustrationId: "loc-contemporary-industrial-01",
    },
    createdAt: "2026-12-22T10:00:00.000Z",
    isPublic: true,
    moderationStatus: "approved",
  };
}

describe("functions/share/[shareId] cross-layer contract", () => {
  it("serves a schema-validated share on top of the real injectShellOg 404.html shell with HTTP 200 and share OG metadata", async () => {
    const shellHtml = buildReal404ShellHtml();
    const sharePayload = GeneratorShareSchema.parse(makeSharePayload());

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(sharePayload), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });

    const context = {
      request: new Request(
        `https://staging.codexcryptica.com/share/${sharePayload.shareId}`,
        { method: "GET" },
      ),
      params: { shareId: sharePayload.shareId },
      env: {},
      next: vi.fn().mockResolvedValue(
        new Response(shellHtml, {
          status: 404,
          statusText: "Not Found",
          headers: {
            "content-type": "text/html; charset=utf-8",
            "content-length": String(shellHtml.length),
            etag: '"shell-etag"',
          },
        }),
      ),
    };

    const res = await handler(context as never);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(res.statusText).not.toBe("Not Found");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(mockFetch).toHaveBeenCalledWith(
      `https://oracle-proxy.espen-erlandsen.workers.dev/api/generator-shares/${sharePayload.shareId}`,
      expect.objectContaining({
        headers: {
          Accept: "application/json",
          "X-Codex-Share-Og": "1",
        },
      }),
    );

    expect(html).toContain(
      "<title data-shell-meta>Three Days Without a Sky | Codex Cryptica</title>",
    );
    expect(html).toContain(
      '<meta name="description" content="A three-day urban survival mystery in the flooded industrial district." data-shell-meta />',
    );
    expect(html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(html.match(/property="og:image"/g)).toHaveLength(1);
    expect(html.match(/name="twitter:image"/g)).toHaveLength(1);
    expect(html).toContain(
      `<meta property="og:image" content="${VALID_IMAGE_URL}" />`,
    );
    expect(html).toContain(
      `<meta name="twitter:image" content="${VALID_IMAGE_URL}" />`,
    );
    expect(html).toContain('<meta name="robots" content="noindex, follow" />');
    expect(html).not.toContain(DEFAULT_SHARE_OG_IMAGE);
  });

  it("falls back to DEFAULT_SHARE_OG_IMAGE when untrusted imageUrl is returned and escapes XSS characters", async () => {
    const shellHtml = buildReal404ShellHtml();
    const basePayload = makeSharePayload({
      shareId: "npc-xss-test-123456",
      title: `Vex "$&" <script>alert('x')</script>`,
      description: `Desc & <img src=x onerror="alert('xss')"> $&`,
    });
    const rawPayload = {
      ...basePayload,
      metadata: {
        ...basePayload.metadata,
        imageUrl: "https://evil.example/payload.png",
      },
    };

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(rawPayload), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const handler = createOnRequest({
      fetch: mockFetch as unknown as typeof fetch,
    });

    const res = await handler({
      request: new Request(
        "https://codexcryptica.com/share/npc-xss-test-123456",
      ),
      params: { shareId: "npc-xss-test-123456" },
      env: {},
      next: vi.fn().mockResolvedValue(
        new Response(shellHtml, {
          status: 404,
          statusText: "Not Found",
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      ),
    } as never);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).not.toContain("evil.example");
    expect(html).toContain(
      `<meta property="og:image" content="${DEFAULT_SHARE_OG_IMAGE}" />`,
    );
    expect(html).not.toContain("<script>alert");
    expect(html).toContain(
      "<title data-shell-meta>Vex &quot;$&amp;&quot; &lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; | Codex Cryptica</title>",
    );
    expect(html).toContain(
      '<meta name="description" content="Desc &amp; &lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt; $&amp;" data-shell-meta />',
    );
  });

  it("returns 404 with intact generic shell on upstream 404 and 200 with intact generic shell on upstream 500 or timeout", async () => {
    const shellHtml = buildReal404ShellHtml();

    const notFoundHandler = createOnRequest({
      fetch: vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error: { message: "Share not found" } }),
          {
            status: 404,
          },
        ),
      ) as unknown as typeof fetch,
    });
    const notFoundRes = await notFoundHandler({
      request: new Request(
        "https://codexcryptica.com/share/does-not-exist-000000",
      ),
      params: { shareId: "does-not-exist-000000" },
      env: {},
      next: vi.fn().mockResolvedValue(
        new Response(shellHtml, {
          status: 404,
          statusText: "Not Found",
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      ),
    } as never);

    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get("cache-control")).toBe("no-store");
    expect(notFoundRes.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(await notFoundRes.text()).toBe(shellHtml);

    for (const failingFetch of [
      vi
        .fn()
        .mockResolvedValue(new Response("Upstream error", { status: 500 })),
      vi.fn().mockRejectedValue(new Error("TimeoutError")),
    ]) {
      const errorHandler = createOnRequest({
        fetch: failingFetch as unknown as typeof fetch,
      });
      const errorRes = await errorHandler({
        request: new Request(
          "https://codexcryptica.com/share/adventure-generator-three-days-without-a-sky-a58fe8",
        ),
        params: {
          shareId: "adventure-generator-three-days-without-a-sky-a58fe8",
        },
        env: {},
        next: vi.fn().mockResolvedValue(
          new Response(shellHtml, {
            status: 404,
            statusText: "Not Found",
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
        ),
      } as never);

      expect(errorRes.status).toBe(200);
      expect(errorRes.statusText).not.toBe("Not Found");
      expect(errorRes.headers.get("cache-control")).toBe("no-store");
      expect(errorRes.headers.get("x-robots-tag")).toBe("noindex, follow");
      expect(await errorRes.text()).toBe(shellHtml);
    }
  });
});
