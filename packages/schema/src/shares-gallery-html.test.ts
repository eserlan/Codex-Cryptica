import { describe, expect, it } from "vitest";
import {
  MAX_GALLERY_RAW_ITEMS,
  SHARES_GALLERY_CANONICAL,
  SHARES_GALLERY_SSR_ATTR,
  SHARES_INITIAL_DATA_ID,
  escapeJsonForScript,
  injectSharesGalleryIntoHtml,
  isSafeShareId,
  renderSharesGalleryMarkup,
  type SharesGalleryHeadMeta,
  type SharesGalleryRawItem,
} from "./shares-gallery-html";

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
  '\t<meta property="og:description" content="Default desc" />',
  '\t<meta property="og:url" content="https://codexcryptica.com/shares" />',
  '\t<meta property="og:image" content="https://assets.codexcryptica.com/screenshots/feature-connect.jpg" />',
  '\t<meta property="og:image:alt" content="Default alt" />',
  '\t<meta property="og:image:width" content="1600" />',
  '\t<meta property="og:image:height" content="1000" />',
  '\t<meta name="twitter:card" content="summary_large_image" />',
  '\t<meta name="twitter:title" content="Default" />',
  '\t<meta name="twitter:description" content="Default desc" />',
  '\t<meta name="twitter:image" content="https://assets.codexcryptica.com/screenshots/feature-connect.jpg" />',
  '\t<meta name="twitter:image:alt" content="Default alt" />',
  "</head>",
  '<body><div style="display: contents"><div id="app"></div></div></body>',
  "</html>",
].join("\n");

const DEFAULT_HEAD: SharesGalleryHeadMeta = {
  title: "Public Share Gallery | Codex Cryptica",
  description:
    "Browse generator results shared by the Codex Cryptica community.",
  canonicalUrl: SHARES_GALLERY_CANONICAL,
  robots: "index, follow",
  image: "https://assets.codexcryptica.com/screenshots/feature-connect.jpg",
  imageAlt: "Codex Cryptica public share gallery",
  imageWidth: 1600,
  imageHeight: 1000,
};

function makeItem(
  overrides: Partial<SharesGalleryRawItem> = {},
): SharesGalleryRawItem {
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
      imageUrl:
        "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
    },
    ...overrides,
  };
}

describe("isSafeShareId", () => {
  it("accepts alphanumeric hyphenated IDs and rejects traversal, spaces, or oversized IDs", () => {
    expect(isSafeShareId("npc-mara-venn-abc123")).toBe(true);
    expect(isSafeShareId("a1")).toBe(true);
    expect(isSafeShareId("")).toBe(false);
    expect(isSafeShareId("../secret")).toBe(false);
    expect(isSafeShareId("npc mara")).toBe(false);
    expect(isSafeShareId("npc--double")).toBe(false);
    expect(isSafeShareId(`a-${"x".repeat(260)}`)).toBe(false);
  });
});

describe("escapeJsonForScript", () => {
  it("escapes HTML/script breakouts and Unicode line separators", () => {
    const json = escapeJsonForScript({
      text: "</script><script>alert('xss')</script> & \u2028\u2029",
    });
    expect(json).not.toContain("</script>");
    expect(json).not.toContain("<");
    expect(json).not.toContain(">");
    expect(json).not.toContain("&");
    expect(json).not.toContain("\u2028");
    expect(json).not.toContain("\u2029");
    expect(json).toContain("\\u003c/script\\u003e");
    expect(json).toContain("\\u0026");
    expect(json).toContain("\\u2028");
    expect(json).toContain("\\u2029");
    expect(JSON.parse(json)).toEqual({
      text: "</script><script>alert('xss')</script> & \u2028\u2029",
    });
  });
});

describe("renderSharesGalleryMarkup", () => {
  it("renders semantic gallery items, drops unsafe shareIds, omits <img> tags, and escapes HTML & $ tokens", () => {
    const markup = renderSharesGalleryMarkup(
      [
        makeItem({
          shareId: "npc-xss-123",
          title: `Vex "$&" <script>alert('x')</script> $' $$`,
          metadata: {
            description: `Desc & <img src=x onerror="alert('xss')"> $& ${"a".repeat(320)}`,
            theme: `dark'fantasy"<>`,
            generatorPath: "/generators/npc",
            imageUrl:
              "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
          },
        }),
        makeItem({
          shareId: "../evil-traversal",
          title: "Should Be Dropped",
        }),
      ],
      { generator: "", theme: "", q: "" },
    );

    expect(markup).toContain(`<main ${SHARES_GALLERY_SSR_ATTR}="true"`);
    expect(markup).toContain(">Public Share Gallery</h1>");
    expect(markup).toContain('<ul aria-label="Public community shares"');
    expect(markup).toContain('href="/share/npc-xss-123"');
    expect(markup).toContain(
      "Vex &quot;$&amp;&quot; &lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; $&#39; $$",
    );
    expect(markup).toContain("dark&#39;fantasy&quot;&lt;&gt;");
    expect(markup).not.toContain("<script>alert");
    expect(markup).not.toContain("<img");
    expect(markup).not.toContain("Should Be Dropped");
    expect(markup).not.toContain("evil-traversal");
    expect(markup).toContain('<time datetime="2026-12-16T12:00:00.000Z">');
  });

  it("renders empty state when items is empty and unavailable notice when unavailable is true", () => {
    const emptyMarkup = renderSharesGalleryMarkup([], {
      generator: "npc",
      theme: "",
      q: "",
    });
    expect(emptyMarkup).toContain("Active filter:");
    expect(emptyMarkup).not.toContain("<ul");
    expect(emptyMarkup.toLowerCase()).toContain("no public");

    const unavailableMarkup = renderSharesGalleryMarkup(
      [],
      { generator: "", theme: "", q: "" },
      { unavailable: true },
    );
    expect(unavailableMarkup.toLowerCase()).toContain("unavailable");
    expect(unavailableMarkup).not.toContain("<ul");
  });
});

describe("injectSharesGalleryIntoHtml", () => {
  it("injects head tags, SSR markup, and escaped hydration JSON cleanly and idempotently", () => {
    const items = [
      makeItem({
        title: "Mara $& </script> Venn",
        metadata: {
          description: "Watchful $' guide.",
          theme: "fantasy",
          generatorPath: "/generators/npc",
        },
      }),
    ];

    const once = injectSharesGalleryIntoHtml(SHELL_HTML, {
      items,
      cursor: "next-1",
      query: { generator: "", theme: "", q: "" },
      head: DEFAULT_HEAD,
    });

    expect(once).toContain(
      '<meta name="robots" content="index, follow" data-shell-meta />',
    );
    expect(once).toContain(
      `<link rel="canonical" href="${SHARES_GALLERY_CANONICAL}" data-shell-canonical />`,
    );
    expect(once.match(/rel="canonical"/g)).toHaveLength(1);
    expect(once.match(/name="robots"/g)).toHaveLength(1);
    expect(once.match(/property="og:url"/g)).toHaveLength(1);
    expect(once).toContain("Mara $&amp; &lt;/script&gt; Venn");
    expect(once).toContain(`id="${SHARES_INITIAL_DATA_ID}"`);
    expect(once).not.toContain("</script> Venn");
    expect(once.indexOf(`<main ${SHARES_GALLERY_SSR_ATTR}`)).toBeGreaterThan(
      once.indexOf('<div style="display: contents">'),
    );

    const twice = injectSharesGalleryIntoHtml(once, {
      items,
      cursor: "next-1",
      query: { generator: "", theme: "", q: "" },
      head: { ...DEFAULT_HEAD, robots: "noindex, follow" },
      isFiltered: true,
    });

    expect(twice.match(/rel="canonical"/g)).toHaveLength(1);
    expect(twice.match(/name="robots"/g)).toHaveLength(1);
    expect(twice.match(/property="og:url"/g)).toHaveLength(1);
    expect(twice.match(new RegExp(SHARES_GALLERY_SSR_ATTR, "g"))).toHaveLength(
      1,
    );
    expect(twice.match(new RegExp(SHARES_INITIAL_DATA_ID, "g"))).toHaveLength(
      1,
    );
    expect(twice).toContain(
      '<meta name="robots" content="noindex, follow" data-shell-meta />',
    );
  });

  it("omits hydration JSON when unavailable is true and caps raw items at MAX_GALLERY_RAW_ITEMS", () => {
    const unavailableHtml = injectSharesGalleryIntoHtml(SHELL_HTML, {
      items: [],
      cursor: null,
      query: { generator: "", theme: "", q: "" },
      head: DEFAULT_HEAD,
      unavailable: true,
    });
    expect(unavailableHtml).toContain(SHARES_GALLERY_SSR_ATTR);
    expect(unavailableHtml).not.toContain(SHARES_INITIAL_DATA_ID);

    const manyItems = Array.from(
      { length: MAX_GALLERY_RAW_ITEMS + 6 },
      (_, i) =>
        makeItem({
          shareId: `npc-item-${i}`,
          title: `Item ${i}`,
        }),
    );
    const cappedHtml = injectSharesGalleryIntoHtml(SHELL_HTML, {
      items: manyItems,
      cursor: null,
      query: { generator: "", theme: "", q: "" },
      head: DEFAULT_HEAD,
    });
    expect(cappedHtml).toContain(`Item ${MAX_GALLERY_RAW_ITEMS - 1}`);
    expect(cappedHtml).not.toContain(`Item ${MAX_GALLERY_RAW_ITEMS}`);
  });
});
