import { describe, expect, it, vi } from "vitest";
import { createOnRequest, type CacheLike } from "./shares";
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

function makeContext(
  options: {
    url?: string;
    method?: string;
    status?: number;
    statusText?: string;
    contentType?: string;
    html?: string;
    waitUntil?: (promise: Promise<unknown>) => void;
  } = {},
) {
  const {
    url = "https://codexcryptica.com/shares",
    method = "GET",
    status = 200,
    statusText,
    contentType = "text/html; charset=utf-8",
    html = SHELL_HTML,
    waitUntil,
  } = options;

  return {
    request: new Request(url, { method }),
    env: {},
    ...(waitUntil ? { waitUntil } : {}),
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

function createMemoryCache(): {
  cache: CacheLike;
  store: Map<string, Response>;
  matchSpy: ReturnType<typeof vi.fn>;
  putSpy: ReturnType<typeof vi.fn>;
} {
  const store = new Map<string, Response>();
  const matchSpy = vi.fn(async (req: Request | string) => {
    const key = typeof req === "string" ? req : req.url;
    const hit = store.get(key);
    return hit ? hit.clone() : undefined;
  });
  const putSpy = vi.fn(async (req: Request | string, res: Response) => {
    const key = typeof req === "string" ? req : req.url;
    store.set(key, res.clone());
  });
  return {
    cache: { match: matchSpy, put: putSpy },
    store,
    matchSpy,
    putSpy,
  };
}

describe("functions/shares", () => {
  it("injects raw HTML items, index, follow, canonical /shares, and edge caches bare GET", async () => {
    const { cache, matchSpy, putSpy } = createMemoryCache();
    const fetchMock = vi.fn().mockResolvedValue(makeGalleryResponse());
    const handler = createOnRequest({
      fetch: fetchMock as unknown as typeof fetch,
      proxyOrigin: "https://oracle-proxy.test",
      cache,
    });

    const waitUntilPromises: Promise<unknown>[] = [];
    const ctx1 = makeContext({
      waitUntil: (p) => waitUntilPromises.push(p),
    });
    const res1 = await handler(ctx1 as never);
    await Promise.all(waitUntilPromises);
    const html1 = await res1.text();

    expect(res1.status).toBe(200);
    expect(res1.headers.get("x-robots-tag")).toBe("index, follow");
    expect(res1.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=300",
    );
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
    expect(matchSpy).toHaveBeenCalledTimes(1);
    expect(putSpy).toHaveBeenCalledTimes(1);

    // Second request hits canonicalised edge cache without hitting upstream
    const ctx2 = makeContext();
    const res2 = await handler(ctx2 as never);
    expect(res2.status).toBe(200);
    expect(await res2.text()).toBe(html1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(ctx2.next).not.toHaveBeenCalled();
  });

  it("maps generator -> generatorId and forwards theme, q, cursor", async () => {
    const { cache, matchSpy, putSpy } = createMemoryCache();
    const fetchMock = vi.fn().mockResolvedValue(makeGalleryResponse());
    const handler = createOnRequest({
      fetch: fetchMock as unknown as typeof fetch,
      proxyOrigin: "https://oracle-proxy.test",
      cache,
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
    expect(matchSpy).not.toHaveBeenCalled();
    expect(putSpy).not.toHaveBeenCalled();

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
      const { cache, putSpy } = createMemoryCache();
      const handler = createOnRequest({
        fetch: vi
          .fn()
          .mockResolvedValue(makeGalleryResponse()) as unknown as typeof fetch,
        cache,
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
      expect(putSpy).not.toHaveBeenCalled();
    },
  );

  it("handles HEAD with matching headers, null body, and no cache write", async () => {
    const { cache, matchSpy, putSpy } = createMemoryCache();
    const handler = createOnRequest({
      fetch: vi
        .fn()
        .mockResolvedValue(makeGalleryResponse()) as unknown as typeof fetch,
      cache,
    });

    const res = await handler(makeContext({ method: "HEAD" }) as never);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toBe("index, follow");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=300",
    );
    expect(await res.text()).toBe("");
    expect(matchSpy).not.toHaveBeenCalled();
    expect(putSpy).not.toHaveBeenCalled();
  });

  it("rewrites a 404 shell status to 200 without Not Found statusText", async () => {
    const { cache } = createMemoryCache();
    const handler = createOnRequest({
      fetch: vi
        .fn()
        .mockResolvedValue(makeGalleryResponse()) as unknown as typeof fetch,
      cache,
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
      const { cache, putSpy } = createMemoryCache();
      const handler = createOnRequest({
        fetch: failingFetch as unknown as typeof fetch,
        cache,
      });

      const res = await handler(makeContext() as never);
      const html = await res.text();

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-robots-tag")).toBe("index, follow");
      expect(html).toContain(SHARES_GALLERY_SSR_ATTR);
      expect(html.toLowerCase()).toContain("unavailable");
      expect(html).not.toContain(SHARES_INITIAL_DATA_ID);
      expect(putSpy).not.toHaveBeenCalled();
    }
  });

  it("drops malformed items and unsafe shareIds while keeping valid items", async () => {
    const { cache } = createMemoryCache();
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
      cache,
    });

    const res = await handler(makeContext() as never);
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain("Valid Share");
    expect(html).not.toContain("Bad ID Share");
    expect(html).not.toContain("npc-missing-title");
  });

  it("works when caches is unavailable or throws, and passes through non-GET/HEAD or non-HTML", async () => {
    const throwingCache: CacheLike = {
      match: vi.fn().mockRejectedValue(new Error("Cache down")),
      put: vi.fn().mockRejectedValue(new Error("Cache down")),
    };
    const fetchMock = vi.fn().mockResolvedValue(makeGalleryResponse());
    const handler = createOnRequest({
      fetch: fetchMock as unknown as typeof fetch,
      cache: throwingCache,
    });

    const res = await handler(makeContext() as never);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Mara Venn");

    const postCtx = makeContext({ method: "POST" });
    const postRes = await handler(postCtx as never);
    expect(postRes.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const jsonCtx = makeContext({
      contentType: "application/json",
      html: '{"ok":true}',
    });
    const jsonRes = await handler(jsonCtx as never);
    expect(await jsonRes.text()).toBe('{"ok":true}');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
