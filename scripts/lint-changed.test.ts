import { describe, expect, test } from "bun:test";
import {
  buildEslintArgs,
  buildOxfmtArgs,
  buildOxlintArgs,
  filterAnswerPageFiles,
  filterConcurrencyPatternFiles,
  filterFormattableFiles,
  filterLintableFiles,
  filterUiPatternFiles,
  getChangedFiles,
  isIgnoredPath,
  partitionByTool,
  touchesDiscoveryContent,
} from "./lint-changed.mjs";

describe("lint-changed", () => {
  test("selects changed Answer pages for the editorial check", () => {
    const page =
      "apps/web/src/lib/content/answers/pages/how-do-i-prepare-a-dnd-session.ts";
    expect(
      filterAnswerPageFiles([
        page,
        "apps/web/src/lib/content/answers/registry.test.ts",
        "apps/web/src/lib/content/answers/pages/deleted-answer.ts",
        "apps/web/src/lib/content/blog/front-page.md",
      ]),
    ).toEqual([page]);
  });

  test("selects changed components and modules for the UI pattern check", () => {
    const component = "apps/web/src/lib/components/seo/QuickNamesPanel.svelte";
    const module = "packages/generator-engine/src/public-names.ts";
    expect(
      filterUiPatternFiles([
        component,
        module,
        "apps/web/src/lib/components/seo/QuickNamesPanel.test.ts",
        "packages/generator-engine/src/public-names.spec.ts",
        "apps/web/src/lib/components/seo/Deleted.svelte",
        "scripts/check-ui-patterns.mjs",
        "docs/local-pr-checks.md",
      ]),
    ).toEqual([component, module]);
  });

  test("selects changed production files for the concurrency pattern check and excludes tests/mocks/scripts", () => {
    const relay = "apps/workers/mcp-relay/paused.js";
    const svelte = "apps/web/src/lib/components/seo/QuickNamesPanel.svelte";
    const runtime = "packages/runtime/src/index.ts";
    expect(
      filterConcurrencyPatternFiles([
        relay,
        svelte,
        runtime,
        "apps/workers/mcp-relay/pause-on-vault-switch.contract.test.js",
        "apps/web/src/lib/components/seo/QuickNamesPanel.test.ts",
        "packages/generator-engine/src/public-names.spec.ts",
        "apps/web/src/tests/mocks/web-locks.ts",
        "apps/web/src/lib/services/deleted-service.ts",
        "scripts/check-concurrency-patterns.mjs",
        "docs/local-pr-checks.md",
      ]),
    ).toEqual([relay, svelte, runtime]);
  });

  test("detects changes to discovery content that need mesh and intent checks", () => {
    expect(
      touchesDiscoveryContent([
        "apps/web/src/lib/content/help/tales-of-the-valiant.md",
      ]),
    ).toBe(true);
    expect(
      touchesDiscoveryContent(["apps/web/src/lib/content/for/packs/index.ts"]),
    ).toBe(true);
  });

  test("ignores changes outside discovery content", () => {
    expect(
      touchesDiscoveryContent([
        "apps/web/src/lib/content/blog/front-page.md",
        "apps/web/src/routes/+page.svelte",
      ]),
    ).toBe(false);
    expect(touchesDiscoveryContent([])).toBe(false);
  });

  test("identifies ignored directory paths", () => {
    expect(isIgnoredPath("node_modules/pkg/index.js")).toBe(true);
    expect(isIgnoredPath(".svelte-kit/types/src/routes.d.ts")).toBe(true);
    expect(isIgnoredPath("build/index.html")).toBe(true);
    expect(isIgnoredPath("apps/web/src/routes/+page.svelte")).toBe(false);
  });

  test("filters lintable files based on extension and existence", () => {
    const files = [
      "package.json",
      "apps/web/src/lib/components/generators/GeneratorConfigForm.svelte",
      "nonexistent-file.ts",
      "node_modules/dummy/index.ts",
    ];
    const filtered = filterLintableFiles(files);
    expect(filtered).toContain(
      "apps/web/src/lib/components/generators/GeneratorConfigForm.svelte",
    );
    expect(filtered).not.toContain("package.json");
    expect(filtered).not.toContain("nonexistent-file.ts");
    expect(filtered).not.toContain("node_modules/dummy/index.ts");
  });

  test("filters formattable files including markdown and json", () => {
    const files = [
      "package.json",
      "README.md",
      "apps/web/src/lib/components/generators/GeneratorConfigForm.svelte",
      "node_modules/dummy/README.md",
    ];
    const filtered = filterFormattableFiles(files);
    expect(filtered).toContain("package.json");
    expect(filtered).toContain("README.md");
    expect(filtered).toContain(
      "apps/web/src/lib/components/generators/GeneratorConfigForm.svelte",
    );
    expect(filtered).not.toContain("node_modules/dummy/README.md");
  });

  test("builds cached eslint args with optional --fix", () => {
    expect(buildEslintArgs(["a.ts"])).toEqual([
      "eslint",
      "--cache",
      "--cache-strategy",
      "content",
      "--cache-location",
      "node_modules/.cache/eslint/",
      "a.ts",
    ]);
    expect(buildEslintArgs(["a.ts"], { fix: true })).toContain("--fix");
  });

  test("routes TS and JS to Oxlint, Svelte to ESLint and everything to oxfmt", () => {
    const parts = partitionByTool({
      lintFiles: ["a.ts", "b.svelte.ts", "c.svelte", "f.mjs"],
      formatFiles: [
        "a.ts",
        "b.svelte.ts",
        "c.svelte",
        "d.json",
        "f.mjs",
        "g.md",
      ],
    });
    expect(parts.oxlintFiles).toEqual(["a.ts", "b.svelte.ts", "f.mjs"]);
    expect(parts.eslintFiles).toEqual(["b.svelte.ts", "c.svelte"]);
    expect(parts.oxfmtFiles).toEqual([
      "a.ts",
      "b.svelte.ts",
      "c.svelte",
      "d.json",
      "f.mjs",
      "g.md",
    ]);
  });

  test("skips ESLint when no Svelte files changed", () => {
    const parts = partitionByTool({
      lintFiles: ["a.ts"],
      formatFiles: ["a.ts", "g.md"],
    });
    expect(parts.eslintFiles).toEqual([]);
    expect(parts.oxlintFiles).toEqual(["a.ts"]);
  });

  test("builds Oxlint and oxfmt args, read-only unless --fix", () => {
    expect(buildOxlintArgs(["a.ts"])).toEqual(["oxlint", "a.ts"]);
    expect(buildOxlintArgs(["a.ts"], { fix: true })).toEqual([
      "oxlint",
      "--fix",
      "a.ts",
    ]);
    expect(buildOxfmtArgs(["a.ts"])).toEqual([
      "oxfmt",
      "--check",
      "--no-error-on-unmatched-pattern",
      "a.ts",
    ]);
    expect(buildOxfmtArgs(["a.ts"], { fix: true })[1]).toBe("--write");
  });

  test("respects committedOnly when base is specified", () => {
    const committed = getChangedFiles({
      base: "HEAD",
      committedOnly: true,
    });
    expect(committed).toEqual([]);
  });
});
