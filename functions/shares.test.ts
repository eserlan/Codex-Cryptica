import { afterEach, describe, expect, it, vi } from "vitest";
import { createOnRequest } from "./shares";
import {
  SHARES_GALLERY_CANONICAL,
  SHARES_GALLERY_SSR_ATTR,
  SHARES_INITIAL_DATA_ID,
} from "../packages/schema/src/shares-gallery-html";

const SHELL_HTML = [
  "<!doctype html>",
  '<html lang="en">',
  "<head>",
  '\t<meta charset="utf-8" />',
  "\t<!-- fallback-social-metadata (scripts/inject-shell-og.mjs) -->",
  '\t<meta name="robots" content="index, follow" />',
  '\t<link rel="canonical" href="https://codexcryptica.com/shares" data-shell-canonical />',
  '\t<meta property="og:type" content="website" />',
  '\t<meta property="og:site_name" content="Codex Cryptica" />',
  '\t<meta property="og:title" content="Public Share Gallery | Codex Cryptica" />',
  '\t<meta property="og:description" content="Browse generator results shared by the Codex Cryptica community." />',
  '\t<meta property="og:url" content="https://codexcryptica.com/shares" />',
  '\t<meta property="og:image" content="https://assets.codexcryptica.com/screenshots/feature-connect.jpg" />',
  '\t<meta name="twitter:card" content="summary_large_image" />',
  "</head>",
  '<body><div style="display: contents"><div id="app"></div></div></body>',
  "</html>",
].join("\n");

function makeGalleryResponse(
  items = [makeGalleryItem()],
  cursor: string | null = null,
) {
  return new Response(JSON.stringify({ items, cursor }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function makeGalleryItem(overrides: Record<string, unknown> = {}) {
  return {
    shareId: "npc-mara-venn-abc123",
    generatorId: "npc",
    title: "Mara Venn",
    createdAt: "2026-12-16T12:00:00.000Z",
    viewCount: 9,
    featured: true,
    metadata: {
      description: "Watchful trail guide.",
      theme: "fantasy",
      labels: ["npc", "ranger"],
      generatorPath: "/generators/npc",
    },
    ...overrides,
  };
}

function makeContext({
  url = "https://codexcryptica.com/shares",
  method = "GET",
  status = 200,
  statusText,
  contentType = "text/html; charset=utf-8",
  html = SHELL_HTML,
}: {
  url?: string;
  method?: string;
  status?: number;
  statusText?: string;
  contentType?: string;
  html?: string;
} = {}) {
  return {
    request: new Request(url, { method }),
    env: {},
    next: vi.fn().mockResolvedValue(
      new Response(html, {
        status,
        ...(statusText ? { statusText } : {}),
        headers: {
          "content-type": contentType,
          "content-length": String(html.length),
          etag: '"shell-etag"',
        },
      }),
    ),
  };
}

describe("functions/shares", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("injects raw HTML items, index, follow, canonical /shares, and no-store on bare GET", async () => {
    const cacheMatchSpy = vi.fn();
    const cachePutSpy = vi.fn();
    vi.stubGlobal("caches", {
      default: { match: cacheMatchSpy, put: cachePutSpy },
    });

    const fetchMock = vi.fn().mockResolvedValue(makeGalleryResponse());
    const handler = createOnRequest({
      fetch: fetchMock as unknown as typeof fetch,
      proxyOrigin: "https://oracle-proxy.test",
    });

    const res1 = await handler(makeContext() as never);
    const html1 = await res1.text();

    expect(res1.status).toBe(200);
    expect(res1.headers.get("x-robots-tag")).toBe("index, follow");
    expect(res1.headers.get("cache-control")).toBe("no-store");
    expect(res1.headers.get("content-length")).toBeNull();
    expect(res1.headers.get("etag")).toBeNull();
    expect(html1).toContain(
      '<meta name="robots" content="index, follow" data-shell-meta />',
    );
    expect(html1).toContain(
      `<link rel="canonical" href="${SHARES_GALLERY_CANONICAL}" data-shell-canonical />`,
    );
    expect(html1).toContain('href="/share/npc-mara-venn-abc123"');
    expect(html1).toContain("Mara Venn");
    expect(html1).toContain(`id="${SHARES_INITIAL_DATA_ID}"`);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://oracle-proxy.test/api/generator-shares/public?limit=24",
      expect.objectContaining({
        headers: { Accept: "application/json" },
      }),
    );
    expect(cacheMatchSpy).not.toHaveBeenCalled();
    expect(cachePutSpy).not.toHaveBeenCalled();

    // Second request re-queries live upstream instead of serving stale cached shares
    const res2 = await handler(makeContext() as never);
    expect(res2.status).toBe(200);
    expect(res2.headers.get("cache-control")).toBe("no-store");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("drops revoked or unlisted shares immediately after a warmed gallery response", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        makeGalleryResponse([
          makeGalleryItem({
            shareId: "npc-mara-venn-abc123",
            title: "Mara Venn",
          }),
          makeGalleryItem({
            shareId: "tavern-copper-kettle-222222",
            generatorId: "tavern",
            title: "The Copper Kettle",
          }),
        ]),
      )
      .mockResolvedValueOnce(
        makeGalleryResponse([
          makeGalleryItem({
            shareId: "tavern-copper-kettle-222222",
            generatorId: "tavern",
            title: "The Copper Kettle",
          }),
        ]),
      );

    const handler = createOnRequest({
      fetch: fetchMock as unknown as typeof fetch,
      proxyOrigin: "https://oracle-proxy.test",
    });

    const firstRes = await handler(makeContext() as never);
    const firstHtml = await firstRes.text();
    expect(firstHtml).toContain("Mara Venn");
    expect(firstHtml).toContain('href="/share/npc-mara-venn-abc123"');

    const secondRes = await handler(makeContext() as never);
    const secondHtml = await secondRes.text();
    expect(secondRes.headers.get("cache-control")).toBe("no-store");
    expect(secondHtml).not.toContain("Mara Venn");
    expect(secondHtml).not.toContain("npc-mara-venn-abc123");
    expect(secondHtml).toContain("The Copper Kettle");
  });

  it("maps generator -> generatorId and forwards theme, q, cursor", async () => {
    const fetchMock = vi.fn().mockResolvedValue(makeGalleryResponse());
    const handler = createOnRequest({
      fetch: fetchMock as unknown as typeof fetch,
      proxyOrigin: "https://oracle-proxy.test",
    });

    const res = await handler(
      makeContext({
        url: "https://staging.codexcryptica.com/shares?generator=npc&theme=fantasy&q=Mara&cursor=next-1",
      }) as never,
    );
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(html).toContain(
      '<meta name="robots" content="noindex, follow" data-shell-meta />',
    );
    expect(html).toContain(
      `<link rel="canonical" href="${SHARES_GALLERY_CANONICAL}" data-shell-canonical />`,
    );

    const calledUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(calledUrl.pathname).toBe("/api/generator-shares/public");
    expect(calledUrl.searchParams.get("generatorId")).toBe("npc");
    expect(calledUrl.searchParams.get("generator")).toBeNull();
    expect(calledUrl.searchParams.get("theme")).toBe("fantasy");
    expect(calledUrl.searchParams.get("q")).toBe("Mara");
    expect(calledUrl.searchParams.get("cursor")).toBe("next-1");
    expect(calledUrl.searchParams.get("limit")).toBe("24");
  });

  it.each([
    "https://codexcryptica.com/shares?generator=npc",
    "https://codexcryptica.com/shares?theme=fantasy",
    "https://codexcryptica.com/shares?q=Mara",
    "https://codexcryptica.com/shares?sort=views",
    "https://codexcryptica.com/shares?cursor=abc",
    "https://codexcryptica.com/shares?page=2",
    "https://codexcryptica.com/shares?foo=bar",
  ])(
    "marks %s as noindex, follow with canonical /shares and no-store",
    async (url) => {
      const handler = createOnRequest({
        fetch: vi
          .fn()
          .mockResolvedValue(makeGalleryResponse()) as unknown as typeof fetch,
      });

      const res = await handler(makeContext({ url }) as never);
      const html = await res.text();

      expect(res.status).toBe(200);
      expect(res.headers.get("x-robots-tag")).toBe("noindex, follow");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(html).toContain(
        '<meta name="robots" content="noindex, follow" data-shell-meta />',
      );
      expect(html).toContain(
        `<link rel="canonical" href="${SHARES_GALLERY_CANONICAL}" data-shell-canonical />`,
      );
    },
  );

  it("handles HEAD with matching headers, null body, and no upstream fetch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(makeGalleryResponse());
    const handler = createOnRequest({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const res = await handler(makeContext({ method: "HEAD" }) as never);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toBe("index, follow");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rewrites a 404 shell status to 200 without Not Found statusText", async () => {
    const handler = createOnRequest({
      fetch: vi
        .fn()
        .mockResolvedValue(makeGalleryResponse()) as unknown as typeof fetch,
    });

    const res = await handler(
      makeContext({ status: 404, statusText: "Not Found" }) as never,
    );
    expect(res.status).toBe(200);
    expect(res.statusText).not.toBe("Not Found");
  });

  it("fails open with HTTP 200, unavailable notice, no hydration JSON, and no-store on upstream failures", async () => {
    for (const failingFetch of [
      vi.fn().mockResolvedValue(new Response("Error", { status: 500 })),
      vi.fn().mockResolvedValue(new Response("Bad request", { status: 400 })),
      vi.fn().mockRejectedValue(new Error("TimeoutError")),
      vi.fn().mockResolvedValue(new Response("not-json", { status: 200 })),
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ items: "bad", cursor: null }), {
          status: 200,
        }),
      ),
    ]) {
      const handler = createOnRequest({
        fetch: failingFetch as unknown as typeof fetch,
      });

      const res = await handler(makeContext() as never);
      const html = await res.text();

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-robots-tag")).toBe("index, follow");
      expect(html).toContain(SHARES_GALLERY_SSR_ATTR);
      expect(html.toLowerCase()).toContain("unavailable");
      expect(html).not.toContain(SHARES_INITIAL_DATA_ID);
    }
  });

  it("drops malformed items and unsafe shareIds while keeping valid items", async () => {
    const handler = createOnRequest({
      fetch: vi
        .fn()
        .mockResolvedValue(
          makeGalleryResponse([
            makeGalleryItem({ shareId: "npc-valid-1", title: "Valid Share" }),
            makeGalleryItem({ shareId: "../bad-id", title: "Bad ID Share" }),
            { shareId: "npc-missing-title", generatorId: "npc" },
          ]),
        ) as unknown as typeof fetch,
    });

    const res = await handler(makeContext() as never);
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain("Valid Share");
    expect(html).not.toContain("Bad ID Share");
    expect(html).not.toContain("npc-missing-title");
  });

  it("passes through non-GET/HEAD and non-HTML responses", async () => {
    const fetchMock = vi.fn().mockResolvedValue(makeGalleryResponse());
    const handler = createOnRequest({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const postCtx = makeContext({ method: "POST" });
    const postRes = await handler(postCtx as never);
    expect(postRes.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();

    const jsonCtx = makeContext({
      contentType: "application/json",
      html: '{"ok":true}',
    });
    const jsonRes = await handler(jsonCtx as never);
    expect(await jsonRes.text()).toBe('{"ok":true}');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
