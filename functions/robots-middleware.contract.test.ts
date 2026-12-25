import { describe, expect, it, vi } from "vitest";
import {
  injectShellOg,
  SHELL_PAGES,
} from "../apps/web/scripts/inject-shell-og.mjs";
import {
  GeneratorShareSchema,
  PublicShareGalleryResponseSchema,
} from "../packages/schema/src/generator-share";
import { SHARES_GALLERY_CANONICAL } from "../packages/schema/src/shares-gallery-html";
import { createOnRequest as createMiddlewareOnRequest } from "./_middleware";
import { createOnRequest as createShareOnRequest } from "./share/[shareId]";
import { createOnRequest as createSharesOnRequest } from "./shares";

const REAL_SHELL_TEMPLATE = [
  "<!doctype html>",
  '<html lang="en">',
  "<head>",
  '\t<meta charset="utf-8" />',
  '\t<meta name="viewport" content="width=device-width, initial-scale=1" />',
  "</head>",
  '<body><div style="display: contents"><div id="app"></div></div></body>',
  "</html>",
].join("\n");

function buildSharesShellHtml(): string {
  const sharesPage = SHELL_PAGES.find(({ file }) => file === "shares.html");
  if (!sharesPage) {
    throw new Error("Expected shares.html in SHELL_PAGES");
  }
  const result = injectShellOg(REAL_SHELL_TEMPLATE, sharesPage.meta);
  if (result.status !== "injected") {
    throw new Error(
      `Expected injected shares shell HTML, got ${result.status}`,
    );
  }
  return result.html;
}

function build404ShellHtml(): string {
  const result = injectShellOg(REAL_SHELL_TEMPLATE);
  if (result.status !== "injected") {
    throw new Error(`Expected injected 404 shell HTML, got ${result.status}`);
  }
  return result.html;
}

const VALID_SHARE_PAYLOAD = GeneratorShareSchema.parse({
  shareId: "npc-mara-venn-111111",
  generatorId: "npc",
  title: "Mara Venn",
  content: "# Mara Venn\n\nWatchful harbour ranger.",
  metadata: {
    description: "Watchful harbour ranger on the outer docks.",
    theme: "Fantasy",
    labels: ["NPC", "Harbour"],
    generatorPath: "/generators/npc",
    imageUrl:
      "https://assets.codexcryptica.com/adventure-artwork/loc-contemporary-industrial-01-display-8dae7aa39faf.webp",
    imageWidth: 1200,
    imageHeight: 675,
  },
  createdAt: "2026-12-22T10:00:00.000Z",
  isPublic: true,
  moderationStatus: "approved",
});

const VALID_GALLERY_PAYLOAD = PublicShareGalleryResponseSchema.parse({
  items: [
    {
      shareId: VALID_SHARE_PAYLOAD.shareId,
      generatorId: VALID_SHARE_PAYLOAD.generatorId,
      title: VALID_SHARE_PAYLOAD.title,
      createdAt: VALID_SHARE_PAYLOAD.createdAt,
      viewCount: 5,
      featured: true,
      metadata: {
        description: VALID_SHARE_PAYLOAD.metadata.description,
        theme: VALID_SHARE_PAYLOAD.metadata.theme,
        generatorPath: VALID_SHARE_PAYLOAD.metadata.generatorPath,
      },
    },
  ],
  cursor: null,
});

const HOSTS = [
  { host: "codexcryptica.com", isProd: true },
  { host: "staging.codexcryptica.com", isProd: false },
  { host: "pr-123.codex-cryptica.pages.dev", isProd: false },
  { host: "www.codexcryptica.com", isProd: false },
] as const;

describe("functions/_middleware + route handlers cross-layer contract (#6377)", () => {
  const sharesShellHtml = buildSharesShellHtml();
  const share404ShellHtml = build404ShellHtml();

  async function dispatchThroughEdge(opts: {
    url: string;
    userAgent?: string;
    originResponse: () => Response;
  }) {
    const middleware = createMiddlewareOnRequest();
    const sharesHandler = createSharesOnRequest({
      fetch: vi.fn().mockResolvedValue(
        new Response(JSON.stringify(VALID_GALLERY_PAYLOAD), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ) as unknown as typeof fetch,
      proxyOrigin: "https://oracle-proxy.test",
    });
    const shareDetailHandler = createShareOnRequest({
      fetch: vi.fn(async (input: RequestInfo | URL) => {
        const target = String(input);
        if (target.endsWith("/does-not-exist-000000")) {
          return new Response(JSON.stringify({ error: "Not found" }), {
            status: 404,
          });
        }
        return new Response(JSON.stringify(VALID_SHARE_PAYLOAD), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }) as unknown as typeof fetch,
      proxyOrigin: "https://oracle-proxy.test",
    });

    const parsedUrl = new URL(opts.url);
    const request = new Request(opts.url, {
      headers: {
        "user-agent":
          opts.userAgent ??
          "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      },
    });
    const writeDataPoint = vi.fn();
    const waitUntil = vi.fn();

    const routeNext = () => {
      if (parsedUrl.pathname === "/shares") {
        return sharesHandler({
          request,
          env: {},
          next: async () => opts.originResponse(),
        });
      }
      if (parsedUrl.pathname.startsWith("/share/")) {
        const shareId = parsedUrl.pathname.slice("/share/".length);
        return shareDetailHandler({
          request,
          env: {},
          params: { shareId },
          next: async () => opts.originResponse(),
        });
      }
      return Promise.resolve(opts.originResponse());
    };

    const response = await middleware({
      request,
      env: { AI_CRAWLER_ANALYTICS: { writeDataPoint } },
      next: routeNext,
      waitUntil,
    });

    return { response, waitUntil, writeDataPoint };
  }

  it.each(HOSTS)(
    "enforces host isolation on static /generators/star-system and /vault for $host",
    async ({ host, isProd }) => {
      const { response: generatorRes } = await dispatchThroughEdge({
        url: `https://${host}/generators/star-system`,
        originResponse: () =>
          new Response(
            '<!doctype html><html><head><link rel="canonical" href="https://codexcryptica.com/generators/star-system" /></head><body><h1>Star System Generator</h1></body></html>',
            {
              status: 200,
              headers: {
                "content-type": "text/html; charset=utf-8",
                "cf-cache-status": "HIT",
              },
            },
          ),
      });

      expect(generatorRes.status).toBe(200);
      expect(generatorRes.headers.get("cf-cache-status")).toBe("HIT");
      expect(generatorRes.headers.get("x-robots-tag")).toBe(
        isProd ? null : "noindex, nofollow",
      );
      expect(await generatorRes.text()).toContain(
        'href="https://codexcryptica.com/generators/star-system"',
      );

      // /vault already has X-Robots-Tag: noindex, nofollow from static _headers
      const { response: vaultRes } = await dispatchThroughEdge({
        url: `https://${host}/vault`,
        originResponse: () =>
          new Response("<!doctype html><html><body>Vault</body></html>", {
            status: 200,
            headers: {
              "content-type": "text/html; charset=utf-8",
              "x-robots-tag": "noindex, nofollow",
            },
          }),
      });

      expect(vaultRes.status).toBe(200);
      expect(vaultRes.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    },
  );

  it.each(HOSTS)(
    "wraps real functions/shares.ts for bare and filtered /shares on $host",
    async ({ host, isProd }) => {
      const { response: bareRes } = await dispatchThroughEdge({
        url: `https://${host}/shares`,
        originResponse: () =>
          new Response(sharesShellHtml, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      });
      const bareHtml = await bareRes.text();

      expect(bareRes.status).toBe(200);
      expect(bareRes.headers.get("cache-control")).toBe("no-store");
      expect(bareRes.headers.get("x-robots-tag")).toBe(
        isProd ? "index, follow" : "noindex, nofollow",
      );
      // Shared build artefact canonical stays production-bound across all hosts
      expect(bareHtml).toContain(
        `<link rel="canonical" href="${SHARES_GALLERY_CANONICAL}" data-shell-canonical />`,
      );
      expect(bareHtml).toContain("Mara Venn");

      const { response: filteredRes } = await dispatchThroughEdge({
        url: `https://${host}/shares?generator=npc`,
        originResponse: () =>
          new Response(sharesShellHtml, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      });

      expect(filteredRes.status).toBe(200);
      expect(filteredRes.headers.get("cache-control")).toBe("no-store");
      expect(filteredRes.headers.get("x-robots-tag")).toBe(
        isProd ? "noindex, follow" : "noindex, nofollow",
      );
    },
  );

  it.each(HOSTS)(
    "wraps real functions/share/[shareId].ts for found and 404 shares on $host",
    async ({ host, isProd }) => {
      const { response: foundRes } = await dispatchThroughEdge({
        url: `https://${host}/share/${VALID_SHARE_PAYLOAD.shareId}`,
        originResponse: () =>
          new Response(share404ShellHtml, {
            status: 404,
            statusText: "Not Found",
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      });
      const foundHtml = await foundRes.text();

      expect(foundRes.status).toBe(200);
      expect(foundRes.headers.get("cache-control")).toBe("no-store");
      expect(foundRes.headers.get("x-robots-tag")).toBe(
        isProd ? "noindex, follow" : "noindex, nofollow",
      );
      expect(foundHtml).toContain(
        "<title data-shell-meta>Mara Venn | Codex Cryptica</title>",
      );

      const { response: missingRes } = await dispatchThroughEdge({
        url: `https://${host}/share/does-not-exist-000000`,
        originResponse: () =>
          new Response(share404ShellHtml, {
            status: 404,
            statusText: "Not Found",
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      });

      expect(missingRes.status).toBe(404);
      expect(missingRes.headers.get("cache-control")).toBe("no-store");
      expect(missingRes.headers.get("x-robots-tag")).toBe(
        isProd ? "noindex, follow" : "noindex, nofollow",
      );
    },
  );
});
