import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";

const appCssPath = resolve(process.cwd(), "src/app.css");
const srcRoot = resolve(process.cwd(), "src");
const webRoot = resolve(process.cwd());
const require = createRequire(import.meta.url);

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

const REQUIRED_ICON_BASE_DECLS = [
  "display: inline-block",
  "width: 1em",
  "height: 1em",
  "background-color: currentColor",
  "-webkit-mask-image: var(--svg)",
  "mask-image: var(--svg)",
  "-webkit-mask-repeat: no-repeat",
  "mask-repeat: no-repeat",
  "-webkit-mask-size: 100% 100%",
  "mask-size: 100% 100%",
];

const HEX_CRAWL_SAFELISTED_ICONS = [
  "lucide--wheat",
  "lucide--trees",
  "lucide--land-plot",
  "lucide--mountain",
  "lucide--droplets",
  "lucide--sun",
  "lucide--waves",
  "lucide--anchor",
  "lucide--snowflake",
  "lucide--map-pin",
];

function findClosingBrace(text: string, openBrace: number): number {
  let depth = 0;
  for (let i = openBrace; i < text.length; i += 1) {
    if (text[i] === "{") depth += 1;
    else if (text[i] === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function extractAllBraceBlocks(css: string, headerRegex: RegExp): string[] {
  const flags = headerRegex.flags.includes("g")
    ? headerRegex.flags
    : `${headerRegex.flags}g`;
  const blocks: string[] = [];
  for (const match of css.matchAll(new RegExp(headerRegex.source, flags))) {
    const openBrace =
      match.index === undefined ? -1 : css.indexOf("{", match.index);
    const closeBrace = openBrace === -1 ? -1 : findClosingBrace(css, openBrace);
    if (match.index !== undefined && closeBrace !== -1) {
      blocks.push(css.slice(match.index, closeBrace + 1));
    }
  }
  return blocks;
}

function validateIconBaseRulePlacement(css: string): string[] {
  const errors: string[] = [];
  const componentsBlocks = extractAllBraceBlocks(
    css,
    /@layer\s+components\s*\{/,
  );
  const utilitiesBlocks = extractAllBraceBlocks(css, /@layer\s+utilities\s*\{/);

  if (componentsBlocks.length === 0) {
    errors.push("Missing @layer components block");
  } else {
    const combined = componentsBlocks.join("\n");
    if (
      !combined.includes('[class^="icon-["]') ||
      !combined.includes('[class*=" icon-["]')
    ) {
      errors.push(
        '@layer components must contain [class^="icon-["] and [class*=" icon-["]',
      );
    }
    for (const decl of REQUIRED_ICON_BASE_DECLS) {
      if (!combined.includes(decl)) {
        errors.push(`@layer components icon rule missing "${decl}"`);
      }
    }
  }

  if (utilitiesBlocks.some((block) => block.includes('class^="icon-["'))) {
    errors.push(
      "Shared icon mask rule must not sit inside @layer utilities (utilities would not override it)",
    );
  }

  const outsideComponents = componentsBlocks.reduce(
    (acc, block) => acc.replace(block, ""),
    css,
  );
  if (outsideComponents.includes('class^="icon-["')) {
    errors.push(
      "Shared icon mask rule must not appear outside @layer components",
    );
  }

  return errors;
}

async function listProductionSourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "tests" && entry.name !== "test-utils") {
        files.push(...(await listProductionSourceFiles(full)));
      }
      continue;
    }
    if (
      /\.(svelte|ts|html)$/.test(entry.name) &&
      !/\.(test|spec)\.(ts|js)$/.test(entry.name)
    ) {
      files.push(full);
    }
  }
  return files;
}

async function compileAppCss() {
  const css = await readFile(appCssPath, "utf8");
  return compile(css, {
    base: srcRoot,
    loadStylesheet: async (id, fromBase) => {
      const resolved =
        id === "tailwindcss"
          ? require.resolve("tailwindcss/index.css")
          : resolve(fromBase, id);
      return {
        path: resolved,
        base: dirname(resolved),
        content: await readFile(resolved, "utf8"),
      };
    },
    loadModule: async (id, fromBase) => {
      const resolved = require.resolve(id, { paths: [fromBase, webRoot] });
      const mod = await import(resolved);
      return {
        path: resolved,
        base: dirname(resolved),
        module: mod.default ?? mod,
      };
    },
  });
}

describe("Iconify override-only & source scope contract (#6505)", () => {
  it("disables Tailwind auto-detection, excludes test sources, and drops dead packages glob", async () => {
    const css = await readFile(appCssPath, "utf8");
    expect(css).toContain('@import "tailwindcss" source(none);');
    expect(css).toContain('@source "./**/*.{svelte,ts,html}";');
    expect(css).toContain('@source not "./**/*.{test,spec}.{ts,js}";');
    expect(css).toContain('@source not "./**/tests/**";');
    expect(css).toContain('@source not "./**/test-utils/**";');
    expect(css).not.toContain("../../packages/");
    expect(css).toMatch(
      /@plugin\s+"@iconify\/tailwind4"\s*\{[\s\S]*override-only:\s*true;/,
    );
  });

  it("places the shared icon mask rule in @layer components only", async () => {
    const css = await readFile(appCssPath, "utf8");
    expect(validateIconBaseRulePlacement(css)).toEqual([]);

    // Negative checks: moving to @layer utilities, unlayering, or omitting mask-image must fail.
    const movedToUtilities = css.replace(
      /@layer\s+components\s*\{/,
      "@layer utilities {",
    );
    expect(
      validateIconBaseRulePlacement(movedToUtilities).length,
    ).toBeGreaterThan(0);

    const componentsBlock = extractAllBraceBlocks(
      css,
      /@layer\s+components\s*\{/,
    )[0]!;
    const innerRule = componentsBlock
      .slice(componentsBlock.indexOf("{") + 1, componentsBlock.lastIndexOf("}"))
      .trim();
    const unlayered = css.replace(componentsBlock, innerRule);
    expect(validateIconBaseRulePlacement(unlayered).length).toBeGreaterThan(0);

    const missingMaskImage = css.replace("mask-image: var(--svg);", "");
    expect(
      validateIconBaseRulePlacement(missingMaskImage).length,
    ).toBeGreaterThan(0);
  });

  it("compiles with Tailwind 4 override-only and keeps components layered below utilities", async () => {
    const compiled = await compileAppCss();

    expect(compiled.root).toBe("none");
    expect(compiled.sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          pattern: "./**/*.{svelte,ts,html}",
          negated: false,
        }),
        expect.objectContaining({
          pattern: "./**/*.{test,spec}.{ts,js}",
          negated: true,
        }),
        expect.objectContaining({
          pattern: "./**/tests/**",
          negated: true,
        }),
        expect.objectContaining({
          pattern: "./**/test-utils/**",
          negated: true,
        }),
      ]),
    );
    expect(
      compiled.sources.some((s) => s.pattern.includes("../../packages/")),
    ).toBe(false);

    const output = compiled.build(["icon-[lucide--check]", "w-4", "h-4"]);
    const iconRuleMatch = output.match(
      /\.icon-\\\[lucide--check\\\]\s*\{[^}]*\}/,
    );
    expect(iconRuleMatch).not.toBeNull();
    expect(iconRuleMatch![0]).toContain('--svg: url("data:image/svg+xml,');
    expect(iconRuleMatch![0]).not.toContain("mask-image:");
    expect(iconRuleMatch![0]).not.toContain("display:");

    expect(output).toMatch(
      /@layer\s+theme,\s*base,\s*components,\s*utilities;/,
    );
    const componentsLayers = extractAllBraceBlocks(
      output,
      /@layer\s+components\s*\{/,
    );
    const utilitiesLayers = extractAllBraceBlocks(
      output,
      /@layer\s+utilities\s*\{/,
    );
    expect(componentsLayers.length).toBeGreaterThan(0);
    expect(componentsLayers.join("\n")).toContain("mask-image: var(--svg)");
    expect(utilitiesLayers.length).toBeGreaterThan(0);
    for (const layer of utilitiesLayers) {
      expect(layer).not.toContain('class^="icon-["');
    }
  });

  it("excludes test-only mdi--account-group while retaining safelisted hex-crawl icons", async () => {
    const productionFiles = await listProductionSourceFiles(srcRoot);
    const contents = await Promise.all(
      productionFiles.map((filePath) => readFile(filePath, "utf8")),
    );
    const combinedSource = contents.join("\n");

    expect(combinedSource).not.toContain("mdi--account-group");
    for (const hexIcon of HEX_CRAWL_SAFELISTED_ICONS) {
      expect(combinedSource).toContain(`icon-[${hexIcon}]`);
    }
  });
});
