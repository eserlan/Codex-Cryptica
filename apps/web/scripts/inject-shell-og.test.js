import { describe, it, expect } from "vitest";
import {
  DEFAULT_SHELL_META,
  SHELL_PAGES,
  buildOgBlock,
  escapeAttribute,
  injectShellOg,
} from "./inject-shell-og.mjs";

const SHELL =
  '<!doctype html>\n<html>\n<head>\n\t<meta charset="utf-8" />\n</head>\n<body></body>\n</html>';

describe("escapeAttribute", () => {
  it("encodes the characters that would break a double-quoted attribute", () => {
    expect(escapeAttribute('Notes & "lore" <tags>')).toBe(
      "Notes &amp; &quot;lore&quot; &lt;tags&gt;",
    );
  });

  it("encodes & first so entities are not double-encoded", () => {
    expect(escapeAttribute("a & b")).toBe("a &amp; b");
    expect(escapeAttribute("&amp;")).toBe("&amp;amp;");
  });
});

describe("buildOgBlock", () => {
  it("escapes interpolated metadata rather than emitting it raw", () => {
    const block = buildOgBlock({
      ...DEFAULT_SHELL_META,
      title: 'Codex & Co "quoted"',
    });
    expect(block).toContain(
      '<meta property="og:title" content="Codex &amp; Co &quot;quoted&quot;" />',
    );
    expect(block).not.toContain('content="Codex & Co "quoted"" />');
  });

  it("declares the apex homepage as canonical, matching og:url", () => {
    const block = buildOgBlock();
    expect(block).toContain(
      '<link rel="canonical" href="https://codexcryptica.com/" data-shell-canonical />',
    );
    expect(block).toContain(
      '<meta property="og:url" content="https://codexcryptica.com/" />',
    );
    expect(block.match(/rel="canonical"/g)).toHaveLength(1);
  });

  it("emits both og: and twitter: tags", () => {
    const block = buildOgBlock();
    expect(block).toContain('property="og:image"');
    expect(block).toContain(
      'name="twitter:card" content="summary_large_image"',
    );
  });
});

describe("SHELL_PAGES", () => {
  it("gives /play/solo its own image and URL, once, and keeps it unindexed", () => {
    const page = SHELL_PAGES.find(({ file }) => file === "play/solo.html");
    const { status, html } = injectShellOg(SHELL, page.meta);

    expect(status).toBe("injected");
    expect(html.match(/property="og:image"/g)).toHaveLength(1);
    expect(html).toContain(
      '<meta property="og:image" content="https://assets.codexcryptica.com/og/solo-play.jpg" />',
    );
    expect(html).toContain(
      '<meta property="og:url" content="https://codexcryptica.com/play/solo" />',
    );
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).not.toContain(DEFAULT_SHELL_META.image);
  });

  it("gives /shares its own metadata, 1600x1000 feature-connect image, and noindex, follow", () => {
    const page = SHELL_PAGES.find(({ file }) => file === "shares.html");
    expect(page).toBeDefined();
    const { status, html } = injectShellOg(SHELL, page.meta);

    expect(status).toBe("injected");
    expect(html).toContain(
      '<link rel="canonical" href="https://codexcryptica.com/shares" data-shell-canonical />',
    );
    expect(html).toContain(
      '<meta property="og:url" content="https://codexcryptica.com/shares" />',
    );
    expect(html).toContain(
      '<meta property="og:title" content="Public Share Gallery | Codex Cryptica" />',
    );
    expect(html).toContain(
      '<meta property="og:description" content="Browse generator results shared by the Codex Cryptica community." />',
    );
    expect(html).toContain(
      '<meta property="og:image" content="https://assets.codexcryptica.com/screenshots/feature-connect.jpg" />',
    );
    expect(html).toContain('<meta property="og:image:width" content="1600" />');
    expect(html).toContain(
      '<meta property="og:image:height" content="1000" />',
    );
    expect(html).toContain('<meta name="robots" content="noindex, follow" />');
    expect(html).not.toContain(DEFAULT_SHELL_META.image);
  });

  it("does not mark the default shell as noindex", () => {
    expect(injectShellOg(SHELL).html).not.toContain('name="robots"');
  });
});

describe("injectShellOg", () => {
  it("injects the block immediately before </head>", () => {
    const { status, html } = injectShellOg(SHELL);
    expect(status).toBe("injected");
    expect(html).toContain('property="og:image"');
    expect(html.indexOf('property="og:image"')).toBeLessThan(
      html.indexOf("</head>"),
    );
  });

  it("leaves the rest of the document untouched", () => {
    const { html } = injectShellOg(SHELL);
    expect(html).toContain('<meta charset="utf-8" />');
    expect(html).toContain("<body></body>");
  });

  it("is idempotent — a second pass makes no further changes", () => {
    const once = injectShellOg(SHELL).html;
    const twice = injectShellOg(once);
    expect(twice.status).toBe("already-present");
    expect(twice.html).toBe(once);
  });

  it("skips a document that already has a real og:image, so SSR tags are never duplicated", () => {
    const withRealTags = SHELL.replace(
      "</head>",
      '\t<meta property="og:image" content="https://example.test/specific.png" />\n</head>',
    );
    const { status, html } = injectShellOg(withRealTags);
    expect(status).toBe("already-present");
    expect(html).toBe(withRealTags);
    expect(html.match(/property="og:image"/g)).toHaveLength(1);
  });

  it("reports no-head instead of mangling a document without </head>", () => {
    const { status, html } = injectShellOg("<html><body>no head</body></html>");
    expect(status).toBe("no-head");
    expect(html).toBe("<html><body>no head</body></html>");
  });
});
