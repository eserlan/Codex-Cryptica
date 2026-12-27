import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  APP_ONLY_ICON_PLACEHOLDER_MARKER,
  collectMarketingClosureIcons,
  extractRuntimeImportSpecifiers,
  splitIconCss,
} from "./split-icon-css.mjs";
import {
  VIRTUAL_APP_ICONS_ID,
  createIconSplitPlugin,
} from "./vite-plugin-icon-split.mjs";

const WEB_DIR = resolve(process.cwd());

describe("splitIconCss", () => {
  it("keeps marketing icons in sharedCss and moves app-only icons to appIconsCss", () => {
    const mktRule =
      '.icon-\\[lucide--sparkles\\]{--svg:url("data:image/svg+xml,%3Csvg/%3E")}';
    const appRule1 =
      '.icon-\\[heroicons--academic-cap\\]{--svg:url("data:image/svg+xml,%3Csvg/%3E")}';
    const appRule2 =
      '.icon-\\[mdi--dice-d20\\]{--svg:url("data:image/svg+xml,%3Csvg/%3E")}';
    const utilityRule = ".flex{display:flex}";
    const css = [
      "@layer theme{:root{--a:1}}",
      '@layer components{[class^="icon-["]{display:inline-block}}',
      `@layer utilities{${utilityRule}${mktRule}${appRule1}${appRule2}}`,
    ].join("");

    const result = splitIconCss({
      css,
      marketingIcons: new Set(["lucide--sparkles"]),
    });

    expect(result.warnings).toEqual([]);
    expect(result.keptCount).toBe(1);
    expect(result.movedCount).toBe(2);
    expect(result.sharedCss).toBe(
      `@layer theme{:root{--a:1}}@layer components{[class^="icon-["]{display:inline-block}}@layer utilities{${utilityRule}${mktRule}}`,
    );
    expect(result.appIconsCss).toBe(`@layer utilities{${appRule1}${appRule2}}`);
  });

  it("preserves comma-merged alias rules atomically across shared and app-only splits", () => {
    const allAppAlias =
      '.icon-\\[lucide--grid-3x3\\],.icon-\\[lucide--grid\\]{--svg:url("data:image/svg+xml,%3Csvg/%3E")}';
    const mixedAlias =
      '.icon-\\[lucide--loader-2\\],.icon-\\[lucide--loader-circle\\]{--svg:url("data:image/svg+xml,%3Csvg/%3E")}';
    const css = `@layer utilities{${allAppAlias}${mixedAlias}}`;

    const result = splitIconCss({
      css,
      marketingIcons: new Set(["lucide--loader-2"]),
    });

    expect(result.keptCount).toBe(1);
    expect(result.movedCount).toBe(1);
    expect(result.sharedCss).toBe(`@layer utilities{${mixedAlias}}`);
    expect(result.appIconsCss).toBe(`@layer utilities{${allAppAlias}}`);
    expect(result.appIconsCss).not.toContain("loader-circle");
  });

  it("handles SVG data URIs containing quotes, braces, semicolons, and CSS escapes", () => {
    const trickySvgRule =
      '.icon-\\[lucide--wand-2\\],.icon-\\[lucide--wand-sparkles\\]{--svg:url("data:image/svg+xml,%3Csvg data-x=\\"a;b{c}d\\"%3E%3Cpath d=\'M0 0\'/%3E%3C/svg%3E")}';
    const mktSvgRule =
      ".icon-\\[game-icons--western-hat\\]{--svg:url(\"data:image/svg+xml,%3Csvg data-q='{ok;}'/%3E\")}";
    const css = `@layer utilities{${trickySvgRule}${mktSvgRule}}`;

    const result = splitIconCss({
      css,
      marketingIcons: new Set(["game-icons--western-hat"]),
    });

    expect(result.movedCount).toBe(1);
    expect(result.keptCount).toBe(1);
    expect(result.sharedCss).toBe(`@layer utilities{${mktSvgRule}}`);
    expect(result.appIconsCss).toBe(`@layer utilities{${trickySvgRule}}`);
  });

  it("keeps unknown or complex icon selectors safely in sharedCss with a warning", () => {
    const complexRule =
      '.nav-item:hover .icon-\\[lucide--secret\\]{--svg:url("data:image/svg+xml,%3Csvg/%3E")}';
    const pseudoRule =
      '.icon-\\[lucide--eye\\]:hover{--svg:url("data:image/svg+xml,%3Csvg/%3E")}';
    const appRule =
      '.icon-\\[heroicons--bell\\]{--svg:url("data:image/svg+xml,%3Csvg/%3E")}';
    const css = `@layer utilities{${complexRule}${pseudoRule}${appRule}}`;

    const result = splitIconCss({
      css,
      marketingIcons: new Set(),
    });

    expect(result.movedCount).toBe(1);
    expect(result.sharedCss).toContain(complexRule);
    expect(result.sharedCss).toContain(pseudoRule);
    expect(result.sharedCss).not.toContain("heroicons--bell");
    expect(result.appIconsCss).toBe(`@layer utilities{${appRule}}`);
    expect(result.warnings.length).toBe(2);
  });

  it("returns empty appIconsCss when no app-only icons exist", () => {
    const mktRule =
      '.icon-\\[lucide--check\\]{--svg:url("data:image/svg+xml,%3Csvg/%3E")}';
    const css = `@layer utilities{.block{display:block}${mktRule}}`;

    const result = splitIconCss({
      css,
      marketingIcons: new Set(["lucide--check"]),
    });

    expect(result.movedCount).toBe(0);
    expect(result.keptCount).toBe(1);
    expect(result.sharedCss).toBe(css);
    expect(result.appIconsCss).toBe("");
  });

  it("throws on malformed, unbalanced, unclosed, or empty CSS input", () => {
    expect(() => splitIconCss({ css: "", marketingIcons: new Set() })).toThrow(
      /empty/i,
    );
    expect(() =>
      splitIconCss({
        css: "@layer utilities{.a{color:red}",
        marketingIcons: new Set(),
      }),
    ).toThrow(/unbalanced/i);
    expect(() =>
      splitIconCss({
        css: "@layer utilities{.a{color:red}}}",
        marketingIcons: new Set(),
      }),
    ).toThrow(/unexpected closing brace/i);
    expect(() =>
      splitIconCss({
        css: '@layer utilities{.icon-\\[lucide--a\\]{--svg:url("unterminated)}}',
        marketingIcons: new Set(),
      }),
    ).toThrow(/unclosed string/i);
    expect(() =>
      splitIconCss({
        css: "@layer utilities{/* unterminated",
        marketingIcons: new Set(),
      }),
    ).toThrow(/unclosed comment/i);
  });
});

describe("extractRuntimeImportSpecifiers & collectMarketingClosureIcons", () => {
  it("extracts static, re-export, and dynamic imports while skipping type-only imports", () => {
    const source = `
      import type { Foo } from "./type-only.js";
      export type { Bar } from "./export-type-only.js";
      import { thing } from "./runtime.js";
      export {
        featureA,
        type FeatureMeta,
      } from "./seo-features.js";
      import {
        multiA,
        multiB,
      } from "./multiline-import.js";
      import * as ns from "./namespace.js";
      import "./side-effect.js";
      const lazy = () => import("./lazy-chunk.svelte");
      // import { ignored } from "./commented.js";
      const fake = "import { x } from './inside-string.js'";
    `;

    expect(extractRuntimeImportSpecifiers(source)).toEqual([
      "./runtime.js",
      "./seo-features.js",
      "./multiline-import.js",
      "./namespace.js",
      "./side-effect.js",
      "./lazy-chunk.svelte",
    ]);
  });

  it("resolves re-exports and ignores test files and type-only app imports", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "codex-icon-split-"));
    try {
      const srcDir = join(tempDir, "src");
      mkdirSync(join(srcDir, "routes/(marketing)"), { recursive: true });
      mkdirSync(join(srcDir, "routes/(app)"), { recursive: true });
      mkdirSync(join(srcDir, "lib/config"), { recursive: true });

      writeFileSync(
        join(srcDir, "routes/+layout.svelte"),
        '<span class="icon-[lucide--menu]"></span>',
      );
      writeFileSync(
        join(srcDir, "routes/+error.svelte"),
        '<span class="icon-[lucide--triangle-alert]"></span>',
      );
      writeFileSync(
        join(srcDir, "routes/(marketing)/+page.svelte"),
        `<script lang="ts">
          import { items } from "#lib/config/seo-pages.js";
          import type { AppOnly } from "../(app)/app-only.js";
        </script>
        <span class="icon-[lucide--sparkles]"></span>`,
      );
      writeFileSync(
        join(srcDir, "lib/config/seo-pages.ts"),
        'export { features } from "./seo-features.js";',
      );
      writeFileSync(
        join(srcDir, "lib/config/seo-features.ts"),
        'export const features = [{ icon: "icon-[lucide--git-fork]" }, { icon: "icon-[lucide--user-x]" }];',
      );
      writeFileSync(
        join(srcDir, "routes/(app)/app-only.ts"),
        'export const appIcon = "icon-[heroicons--academic-cap]";',
      );
      writeFileSync(
        join(srcDir, "routes/(marketing)/page.test.ts"),
        'export const testIcon = "icon-[mdi--account-group]";',
      );

      const { icons } = collectMarketingClosureIcons({ appDir: tempDir });
      expect(icons.has("lucide--menu")).toBe(true);
      expect(icons.has("lucide--triangle-alert")).toBe(true);
      expect(icons.has("lucide--sparkles")).toBe(true);
      expect(icons.has("lucide--git-fork")).toBe(true);
      expect(icons.has("lucide--user-x")).toBe(true);
      expect(icons.has("heroicons--academic-cap")).toBe(false);
      expect(icons.has("mdi--account-group")).toBe(false);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("includes known marketing re-export icons and excludes app-only sets in apps/web", () => {
    const { icons } = collectMarketingClosureIcons({ appDir: WEB_DIR });
    expect(icons.has("lucide--git-fork")).toBe(true);
    expect(icons.has("lucide--user-x")).toBe(true);
    expect(icons.has("lucide--search-check")).toBe(true);
    expect(icons.has("lucide--folder-sync")).toBe(true);
    expect(icons.has("game-icons--western-hat")).toBe(true);
    expect(icons.has("mdi--patreon")).toBe(true);
    expect(icons.has("heroicons--academic-cap")).toBe(false);
    expect(icons.has("mdi--dice-d20")).toBe(false);
  });

  it("keeps admin, cif, and test routes free of app-only icons outside shared CSS", async () => {
    const { readdirSync, readFileSync, existsSync } = await import("node:fs");
    const { icons: sharedIcons } = collectMarketingClosureIcons({
      appDir: WEB_DIR,
    });
    for (const group of ["admin", "cif", "test"]) {
      const dir = join(WEB_DIR, "src/routes", group);
      if (!existsSync(dir)) continue;
      const walk = (current) => {
        for (const entry of readdirSync(current, { withFileTypes: true })) {
          const full = join(current, entry.name);
          if (entry.isDirectory()) walk(full);
          else if (/\.(svelte|ts|js)$/.test(entry.name)) {
            const content = readFileSync(full, "utf8");
            for (const m of content.matchAll(
              /icon-\[([a-z0-9-]+--[a-z0-9-]+)\]/g,
            )) {
              expect(sharedIcons.has(m[1])).toBe(true);
            }
          }
        }
      };
      walk(dir);
    }
  });
});

describe("createIconSplitPlugin", () => {
  it("resolves virtual:codex-app-icons.css in dev/vitest passthrough without splitting", () => {
    const plugin = createIconSplitPlugin({
      appDir: WEB_DIR,
      getMarketingIcons: () => new Set(["lucide--check"]),
    });
    const resolved = plugin.resolveId(VIRTUAL_APP_ICONS_ID);
    expect(resolved).toBe(`\0${VIRTUAL_APP_ICONS_ID}`);
    const loaded = plugin.load(resolved);
    expect(loaded).toContain(APP_ONLY_ICON_PLACEHOLDER_MARKER);
  });

  it("splits app.*.css into app-icons.<hash>.css and updates chunk metadata and manifest", () => {
    const plugin = createIconSplitPlugin({
      appDir: WEB_DIR,
      getMarketingIcons: () => new Set(["lucide--sparkles"]),
    });
    plugin.configResolved({ command: "build" });

    const oldAppCss = "_app/immutable/assets/app.OLDHASH1.css";
    const oldAppIconsCss = "_app/immutable/assets/codex-app-icons.OLDHASH2.css";

    const mktRule =
      '.icon-\\[lucide--sparkles\\]{--svg:url("data:image/svg+xml,%3Csvg/%3E")}';
    const appRule =
      '.icon-\\[heroicons--bell\\]{--svg:url("data:image/svg+xml,%3Csvg/%3E")}';

    const bundle = {
      [oldAppCss]: {
        type: "asset",
        fileName: oldAppCss,
        names: ["app.css"],
        originalFileNames: ["src/app.css"],
        source: `@layer utilities{.flex{display:flex}${mktRule}${appRule}}`,
      },
      [oldAppIconsCss]: {
        type: "asset",
        fileName: oldAppIconsCss,
        names: ["codex-app-icons.css"],
        originalFileNames: [VIRTUAL_APP_ICONS_ID],
        source: `${APP_ONLY_ICON_PLACEHOLDER_MARKER}\n`,
      },
      "_app/immutable/nodes/2.js": {
        type: "chunk",
        fileName: "_app/immutable/nodes/2.js",
        imports: [],
        viteMetadata: {
          importedCss: new Set([oldAppCss, oldAppIconsCss]),
          importedAssets: new Set(),
        },
      },
      "_app/immutable/nodes/3.js": {
        type: "chunk",
        fileName: "_app/immutable/nodes/3.js",
        imports: [],
        viteMetadata: {
          importedCss: new Set([oldAppCss]),
          importedAssets: new Set(),
        },
      },
      "_app/immutable/entry/app.js": {
        type: "chunk",
        fileName: "_app/immutable/entry/app.js",
        code: `const d=["../assets/app.OLDHASH1.css","../assets/codex-app-icons.OLDHASH2.css"];`,
        imports: [],
        viteMetadata: {
          importedCss: new Set(),
          importedAssets: new Set(),
        },
      },
      ".vite/manifest.json": {
        type: "asset",
        fileName: ".vite/manifest.json",
        source: JSON.stringify({
          "nodes/2.js": {
            file: "_app/immutable/nodes/2.js",
            css: [oldAppCss, oldAppIconsCss],
          },
          "nodes/3.js": {
            file: "_app/immutable/nodes/3.js",
            css: [oldAppCss],
          },
          "_app.OLDHASH1.css": { file: oldAppCss, src: "_app.OLDHASH1.css" },
        }),
      },
    };

    const handler =
      typeof plugin.generateBundle === "function"
        ? plugin.generateBundle
        : plugin.generateBundle.handler;
    handler.call({ environment: { name: "client" } }, {}, bundle);

    expect(bundle[oldAppCss]).toBeUndefined();
    expect(bundle[oldAppIconsCss]).toBeUndefined();

    const appCssAsset = Object.values(bundle).find(
      (a) => a.type === "asset" && a.fileName.includes("/app."),
    );
    const appIconsAsset = Object.values(bundle).find(
      (a) => a.type === "asset" && a.fileName.includes("/app-icons."),
    );
    expect(appCssAsset).toBeDefined();
    expect(appIconsAsset).toBeDefined();
    expect(appCssAsset.fileName).not.toBe(oldAppCss);
    expect(appIconsAsset.fileName).not.toBe(oldAppIconsCss);
    expect(appCssAsset.source).toContain("lucide--sparkles");
    expect(appCssAsset.source).not.toContain("heroicons--bell");
    expect(appIconsAsset.source).toContain("heroicons--bell");

    expect(
      bundle["_app/immutable/nodes/3.js"].viteMetadata.importedCss,
    ).toEqual(new Set([appCssAsset.fileName]));
    expect(
      bundle["_app/immutable/nodes/2.js"].viteMetadata.importedCss,
    ).toEqual(new Set([appCssAsset.fileName, appIconsAsset.fileName]));
    expect(bundle["_app/immutable/entry/app.js"].code).toContain(
      appCssAsset.fileName.replace("_app/immutable/", "../"),
    );
    expect(bundle["_app/immutable/entry/app.js"].code).toContain(
      appIconsAsset.fileName.replace("_app/immutable/", "../"),
    );
    expect(bundle["_app/immutable/entry/app.js"].code).not.toContain(
      "OLDHASH1",
    );
    expect(bundle["_app/immutable/entry/app.js"].code).not.toContain(
      "OLDHASH2",
    );

    const updatedManifest = JSON.parse(bundle[".vite/manifest.json"].source);
    expect(updatedManifest["nodes/3.js"].css).toEqual([appCssAsset.fileName]);
    expect(updatedManifest["nodes/2.js"].css).toEqual([
      appCssAsset.fileName,
      appIconsAsset.fileName,
    ]);
  });

  it("skips ssr and serviceWorker environments without throwing", () => {
    const plugin = createIconSplitPlugin({
      appDir: WEB_DIR,
      getMarketingIcons: () => new Set(),
    });
    plugin.configResolved({ command: "build" });
    const handler =
      typeof plugin.generateBundle === "function"
        ? plugin.generateBundle
        : plugin.generateBundle.handler;

    expect(() =>
      handler.call({ environment: { name: "ssr" } }, {}, {}),
    ).not.toThrow();
    expect(() =>
      handler.call({ environment: { name: "serviceWorker" } }, {}, {}),
    ).not.toThrow();
  });

  it("throws explicitly in generateBundle if the virtual app-icons placeholder asset is missing", () => {
    const plugin = createIconSplitPlugin({
      appDir: WEB_DIR,
      getMarketingIcons: () => new Set(["lucide--sparkles"]),
    });
    plugin.configResolved({ command: "build" });

    const bundle = {
      "_app/immutable/assets/app.ABC12345.css": {
        type: "asset",
        fileName: "_app/immutable/assets/app.ABC12345.css",
        names: ["app.css"],
        originalFileNames: [],
        source:
          '@layer utilities{.icon-\\[heroicons--bell\\]{--svg:url("data:image/svg+xml,%3Csvg/%3E")}}',
      },
    };

    const handler =
      typeof plugin.generateBundle === "function"
        ? plugin.generateBundle
        : plugin.generateBundle.handler;

    expect(() =>
      handler.call({ environment: { name: "client" } }, {}, bundle),
    ).toThrow(/virtual:codex-app-icons\.css/);
  });
});
