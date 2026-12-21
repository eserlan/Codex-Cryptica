import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const appCssPath = resolve(process.cwd(), "src/app.css");

async function getProseThemeOverrides() {
  const css = await readFile(appCssPath, "utf8");
  const proseBlockStart = css.lastIndexOf("\n.prose {");
  const proseBlockEnd = css.indexOf("\n}", proseBlockStart);

  return {
    css,
    proseBlock: css.slice(proseBlockStart, proseBlockEnd + 2),
    proseBlockStart,
  };
}

describe("Markdown Typography theme contract", () => {
  it("overrides Typography's utility-layer defaults with world-theme tokens", async () => {
    const { css, proseBlock, proseBlockStart } = await getProseThemeOverrides();

    expect(proseBlockStart).toBeGreaterThan(
      css.lastIndexOf("@layer utilities"),
    );
    expect(proseBlock).toContain("--tw-prose-body: var(--color-text-primary)");
    expect(proseBlock).toContain(
      "--tw-prose-links: var(--link, var(--color-accent-primary))",
    );
    expect(proseBlock).toContain("--tw-prose-kbd: var(--color-text-primary)");
  });

  it("does not leave Markdown prose on Typography's fixed gray palette", async () => {
    const { proseBlock } = await getProseThemeOverrides();

    expect(proseBlock).not.toMatch(
      /--tw-prose-(?:body|links|headings):\s*#(?:[0-9a-f]{3}){1,2}/i,
    );
  });
});

describe("Mobile typography contract (#3718)", () => {
  it("defines semantic type tokens that grow on mobile only", async () => {
    const css = await readFile(appCssPath, "utf8");
    expect(css).toContain("--text-meta: var(--type-meta)");
    expect(css).toContain("--text-body-ui: var(--type-body-ui)");
    expect(css).toContain("--text-nano: var(--type-nano)");
    expect(css).toContain("--text-xs: var(--type-helper)");
    // Desktop keeps Tailwind's stock text-xs line-height (1 / 0.75).
    expect(css).toContain("--type-xs-lh: 1.33333");

    const mobile = css.slice(css.indexOf("@media (max-width: 639.98px)"));
    expect(mobile).toContain("--type-meta: 0.8125rem");
    expect(mobile).toContain("--type-helper: 0.875rem");
    expect(mobile).toContain("--type-body-ui: 1rem");
    // Desktop/tablet values stay unchanged.
    expect(css).toContain("--type-meta: 0.6875rem");
    expect(css).toContain("--type-body-ui: 0.75rem");
  });

  it("forces text-entry controls to at least 16px on mobile", async () => {
    const css = await readFile(appCssPath, "utf8");
    expect(css).toMatch(
      /textarea,\s*select,[\s\S]*font-size: max\(1rem, 16px\) !important/,
    );
  });

  it("keeps touch-target content centred when controls grow", async () => {
    const css = await readFile(appCssPath, "utf8");
    expect(css).toMatch(
      /\.touch-target \{[\s\S]*align-items: center;[\s\S]*justify-content: center/,
    );
  });

  it("provides a mobile-only 44px touch target utility", async () => {
    const css = await readFile(appCssPath, "utf8");
    expect(css).toMatch(
      /\.touch-target \{[\s\S]*min-height: 2\.75rem[\s\S]*min-width: 2\.75rem/,
    );
  });
});

function hexLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((offset) => {
    const channel = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = hexLuminance(hexA);
  const l2 = hexLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractCssVar(block: string, name: string): string {
  const match = block.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6});`, "i"));
  if (!match) {
    throw new Error(`Missing hex declaration for ${name}`);
  }
  return match[1];
}

describe("Chrome accent contract (#5526)", () => {
  it("keeps --chrome-accent appearance-owned with >= 4.5:1 contrast in both appearances", async () => {
    const css = await readFile(appCssPath, "utf8");
    const declarations = css.match(/--chrome-accent:\s*[^;]+;/g) ?? [];

    expect(declarations.length).toBeGreaterThanOrEqual(3);
    for (const decl of declarations) {
      expect(decl).toMatch(/^--chrome-accent:\s*#[0-9a-f]{6};$/i);
    }

    const blocks = [
      css.match(/:root\s*\{[^}]*--chrome-bg:[^}]*\}/)?.[0] ?? "",
      css.match(
        /html\[data-app-appearance="neutral-light"\]\s*\{[^}]*\}/,
      )?.[0] ?? "",
      css.match(
        /html\[data-app-appearance="neutral-dark"\]\s*\{[^}]*\}/,
      )?.[0] ?? "",
    ];

    for (const block of blocks) {
      const bg = extractCssVar(block, "--chrome-bg");
      const surface = extractCssVar(block, "--chrome-surface");
      const accent = extractCssVar(block, "--chrome-accent");

      expect(contrastRatio(accent, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(accent, surface)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("Chrome danger contract", () => {
  it("keeps app chrome danger colors appearance-owned and readable", async () => {
    const css = await readFile(appCssPath, "utf8");
    expect(css).toContain("--color-chrome-danger: var(--chrome-danger)");

    const blocks = [
      css.match(/:root\s*\{[^}]*--chrome-bg:[^}]*\}/)?.[0] ?? "",
      css.match(
        /html\[data-app-appearance="neutral-light"\]\s*\{[^}]*\}/,
      )?.[0] ?? "",
      css.match(
        /html\[data-app-appearance="neutral-dark"\]\s*\{[^}]*\}/,
      )?.[0] ?? "",
    ];

    for (const block of blocks) {
      const surface = extractCssVar(block, "--chrome-surface");
      const danger = extractCssVar(block, "--chrome-danger");
      expect(contrastRatio(danger, surface)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("Theme token sources (#6061)", () => {
  /** `--color-theme-x: var(--y)` pairs in the @theme block. */
  async function themeTokenSources() {
    const css = await readFile(appCssPath, "utf8");
    const start = css.indexOf("@theme {");
    const block = css.slice(start, css.indexOf("\n}", start));
    return [
      ...block.matchAll(/(--color-theme-[\w-]+):\s*var\((--[\w-]+)\)/g),
    ].map(([, token, source]) => ({ token: token!, source: source! }));
  }

  /** Variables a theme sets at runtime, or app.css declares outside @theme. */
  async function definedVariables() {
    const css = await readFile(appCssPath, "utf8");
    const dom = await readFile(
      resolve(process.cwd(), "src/lib/theme/theme-dom.ts"),
      "utf8",
    );
    const start = css.indexOf("@theme {");
    const outsideTheme =
      css.slice(0, start) + css.slice(css.indexOf("\n}", start));
    return new Set([
      ...[...outsideTheme.matchAll(/(--[\w-]+)\s*:/g)].map(([, v]) => v!),
      ...[...dom.matchAll(/setProperty\(\s*["'](--[\w-]+)["']/g)].map(
        ([, v]) => v!,
      ),
    ]);
  }

  it("points every theme colour token at a variable something sets", async () => {
    const pairs = await themeTokenSources();
    const defined = await definedVariables();
    expect(pairs.length).toBeGreaterThan(5);
    expect(pairs.filter(({ source }) => !defined.has(source))).toEqual([]);
  });

  it("gives theme-accent the primary colour, which themes always set", async () => {
    const pairs = await themeTokenSources();
    expect(pairs).toContainEqual({
      token: "--color-theme-accent",
      source: "--color-accent-primary",
    });
  });
});
