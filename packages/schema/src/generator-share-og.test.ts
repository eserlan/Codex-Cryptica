import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHARE_OG_IMAGE,
  escapeHtmlAttr,
  injectShareOgIntoHtml,
  isAllowedLegacyShareImageUrl,
  isAllowedPortraitAssetUrl,
  isAllowedPublicAssetUrl,
  resolveShareOgMetadata,
} from "./generator-share-og";

const VALID_PORTRAIT =
  "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-01-display-719b03cc0e1a.webp";
const VALID_SCREENSHOT =
  "https://assets.codexcryptica.com/screenshots/generator-npc.jpg";

describe("generator share OG URL allowlists", () => {
  it("accepts first-party assets.codexcryptica.com URLs and portraits", () => {
    expect(isAllowedPublicAssetUrl(VALID_PORTRAIT)).toBe(true);
    expect(isAllowedPublicAssetUrl(VALID_SCREENSHOT)).toBe(true);
    expect(
      isAllowedPublicAssetUrl(
        "https://assets.codexcryptica.com/screenshots/generator-puzzle.png",
      ),
    ).toBe(true);
    expect(isAllowedPortraitAssetUrl(VALID_PORTRAIT)).toBe(true);
    expect(isAllowedPortraitAssetUrl(VALID_SCREENSHOT)).toBe(false);
    expect(
      isAllowedPortraitAssetUrl(
        "https://assets.codexcryptica.com/adventure-artwork/npc.png",
      ),
    ).toBe(false);
    expect(
      isAllowedLegacyShareImageUrl("https://codexcryptica.com/og-image.png"),
    ).toBe(true);
  });

  it.each([
    "http://assets.codexcryptica.com/screenshots/generator-npc.jpg",
    "https://evil.example/adventure-artwork/npc.webp",
    "https://assets.codexcryptica.com:443/adventure-artwork/npc.webp",
    "https://user:pass@assets.codexcryptica.com/adventure-artwork/npc.webp",
    "https://assets.codexcryptica.com/adventure-artwork/npc.webp?token=1",
    "https://assets.codexcryptica.com/adventure-artwork/npc.webp#frag",
    "https://assets.codexcryptica.com/adventure-artwork/%2e%2e/secret.webp",
    "https://assets.codexcryptica.com/adventure-artwork/../secret.webp",
    "blob:https://codexcryptica.com/123",
    "data:image/webp;base64,AAAA",
    "/images/local.webp",
    `https://assets.codexcryptica.com/adventure-artwork/${"a".repeat(480)}.webp`,
  ])("rejects untrusted or malformed URL: %s", (badUrl) => {
    expect(isAllowedPortraitAssetUrl(badUrl)).toBe(false);
    expect(isAllowedPublicAssetUrl(badUrl)).toBe(false);
  });
});

describe("resolveShareOgMetadata", () => {
  it("prefers an allowlisted NPC portrait and 3:4 dimensions", () => {
    const meta = resolveShareOgMetadata(
      {
        shareId: "npc-mara-venn-abc123",
        generatorId: "npc",
        title: "Mara Venn",
        createdAt: "2026-12-14T12:00:00.000Z",
        metadata: {
          description: "A watchful guide.",
          imageUrl: VALID_SCREENSHOT,
          portraitUrl: VALID_PORTRAIT,
          portraitAlt: "Hooded wayfarer portrait.",
          imageWidth: 768,
          imageHeight: 1024,
        },
      },
      "https://staging.codexcryptica.com/",
    );

    expect(meta).toEqual({
      title: "Mara Venn | Codex Cryptica",
      description: "A watchful guide.",
      url: "https://staging.codexcryptica.com/share/npc-mara-venn-abc123",
      siteName: "Codex Cryptica",
      type: "article",
      robots: "noindex, follow",
      image: VALID_PORTRAIT,
      imageAlt: "Hooded wayfarer portrait.",
      imageWidth: 768,
      imageHeight: 1024,
      publishedTime: "2026-12-14T12:00:00.000Z",
      twitterCard: "summary_large_image",
    });
  });

  it("ignores forged portraitUrl and falls back to allowlisted imageUrl or default", () => {
    const withPublicFallback = resolveShareOgMetadata({
      shareId: "npc-kava-111222",
      generatorId: "dnd-npc",
      title: "Kava",
      metadata: {
        portraitUrl: "https://evil.example/forged.webp",
        imageUrl: VALID_SCREENSHOT,
      },
    });
    expect(withPublicFallback.image).toBe(VALID_SCREENSHOT);
    expect(withPublicFallback.imageWidth).toBeUndefined();

    const withForgedImage = resolveShareOgMetadata({
      shareId: "npc-kava-111222",
      generatorId: "dnd-npc",
      title: "Kava",
      metadata: {
        portraitUrl: "javascript:alert(1)",
        imageUrl: "https://evil.example/evil.jpg",
      },
    });
    expect(withForgedImage.image).toBe(DEFAULT_SHARE_OG_IMAGE);
    expect(withForgedImage.imageWidth).toBe(1600);
    expect(withForgedImage.imageHeight).toBe(1000);
  });
});

describe("injectShareOgIntoHtml", () => {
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

  it("replaces fallback shell OG tags without duplicating og:image and preserves $ characters", () => {
    const meta = resolveShareOgMetadata({
      shareId: "npc-vex-a1b2c3",
      generatorId: "npc",
      title: 'Vex "$100" & Sons',
      createdAt: "2026-12-14T12:00:00Z",
      metadata: {
        description: "Deals in <secret> $& relics.",
        portraitUrl: VALID_PORTRAIT,
        portraitAlt: 'Portrait of "Vex"',
        imageWidth: 768,
        imageHeight: 1024,
      },
    });

    const out = injectShareOgIntoHtml(SHELL_HTML, meta);

    expect(out.match(/property="og:image"/g)).toHaveLength(1);
    expect(out.match(/name="twitter:image"/g)).toHaveLength(1);
    expect(out.match(/rel="canonical"/g)).toHaveLength(1);
    expect(out).not.toContain(DEFAULT_SHARE_OG_IMAGE);
    expect(out).toContain(
      `<meta property="og:image" content="${VALID_PORTRAIT}" />`,
    );
    expect(out).toContain('<meta property="og:image:width" content="768" />');
    expect(out).toContain('<meta property="og:image:height" content="1024" />');
    expect(out).toContain(
      "<title data-shell-meta>Vex &quot;$100&quot; &amp; Sons | Codex Cryptica</title>",
    );
    expect(out).toContain(
      '<meta name="description" content="Deals in &lt;secret&gt; $&amp; relics." data-shell-meta />',
    );
    expect(out).toContain(
      '<meta property="og:title" content="Vex &quot;$100&quot; &amp; Sons | Codex Cryptica" />',
    );
    expect(out).toContain(
      '<meta property="og:description" content="Deals in &lt;secret&gt; $&amp; relics." />',
    );
    expect(out).toContain('<meta name="robots" content="noindex, follow" />');
    expect(out).toContain('<body><div id="app"></div></body>');

    const reinjected = injectShareOgIntoHtml(out, meta);
    expect(reinjected.match(/<title\b/g)).toHaveLength(1);
    expect(reinjected.match(/name="description"/g)).toHaveLength(1);
    expect(reinjected.match(/property="og:image"/g)).toHaveLength(1);
  });

  it("returns HTML unchanged when no </head> tag exists", () => {
    const broken = "<html><body>missing head</body></html>";
    const meta = resolveShareOgMetadata({
      shareId: "npc-a-123456",
      generatorId: "npc",
      title: "A",
    });
    expect(injectShareOgIntoHtml(broken, meta)).toBe(broken);
    expect(escapeHtmlAttr(`'a' & "b" <c>`)).toBe(
      "&#39;a&#39; &amp; &quot;b&quot; &lt;c&gt;",
    );
  });
});
