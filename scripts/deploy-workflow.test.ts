import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

const workflow = await readFile(
  new URL("../.github/workflows/deploy.yml", import.meta.url),
  "utf8",
);
const blogWorkflow = await readFile(
  new URL("../.github/workflows/deploy-blog-content.yml", import.meta.url),
  "utf8",
);
const coverageWorkflow = await readFile(
  new URL("../.github/workflows/coverage-deploy.yml", import.meta.url),
  "utf8",
);

describe("deploy workflow critical path", () => {
  test("starts the web build after scope selection", () => {
    expect(workflow).toMatch(
      /\n {2}build:\n {4}name: Build\n {4}needs: select-validation\n/,
    );
  });

  test("does not serialize the build behind validation jobs", () => {
    expect(workflow).not.toContain(
      "needs: [select-validation, type-check, lint, test]",
    );
  });

  test("runs coverage in its dedicated workflow instead of blocking deploy", () => {
    expect(workflow).not.toContain(
      'bun run --filter "$workspace" test:coverage',
    );
    expect(coverageWorkflow).toContain(
      'bun run --filter "$workspace" test:coverage',
    );
    expect(coverageWorkflow).toContain(
      "coverage-deploy:\n    name: Coverage Deploy\n    needs: resolve",
    );
    expect(coverageWorkflow).toContain('if [ -d "apps/web/coverage" ]; then');
  });

  test("does not set default index, follow VITE_ROBOTS_DIRECTIVE in production deploy workflows", () => {
    expect(workflow).not.toMatch(
      /VITE_ROBOTS_DIRECTIVE:\s*["']index,\s*follow["']/i,
    );
    expect(blogWorkflow).not.toMatch(
      /VITE_ROBOTS_DIRECTIVE:\s*["']index,\s*follow["']/i,
    );
  });
});

describe("deploy workflow performance gates", () => {
  test("runs fast perf-contract tests on PRs without duplicating full web runs", () => {
    expect(workflow).toContain("- name: Run perf contract tests");
    expect(workflow).toContain(
      "if: needs.select-validation.outputs.affected != ''",
    );
    expect(workflow).toContain("bun test scripts/package-side-effects.test.ts");
    expect(workflow).toContain(
      'if [ "$WEB_AFFECTED" = "true" ] && [ "$FULL" != "true" ]; then',
    );
    expect(workflow).toContain("src/lib/utils/entity-mention-detector.test.ts");
    expect(workflow).toContain(
      "src/lib/components/MarkdownEditor.sync.test.ts",
    );
    expect(workflow).toContain(
      "src/lib/components/oracle/OracleChat.streaming-perf.test.ts",
    );
    expect(workflow).toContain(
      "src/lib/stores/vault/vault-load-cache.contract.test.ts",
    );
    expect(workflow).toContain("src/lib/seo/pages-routing.test.ts");
    expect(workflow).toContain("scripts/split-icon-css.test.js");
  });

  test("checks out repo, sets up Bun 1.4.3, and verifies staging CDN perf headers in smoke-test", () => {
    const smokeStart = workflow.indexOf("  smoke-test:");
    expect(smokeStart).toBeGreaterThan(-1);
    const smokeSection = workflow.slice(smokeStart);

    expect(smokeSection).toContain("uses: actions/checkout@v7");
    expect(smokeSection).toContain("uses: oven-sh/setup-bun@v2");
    expect(smokeSection).toContain("bun-version: 1.4.3");
    expect(smokeSection).toContain(
      "bun scripts/verify-cdn-perf-headers.mjs --base-url https://staging.codexcryptica.com",
    );
  });
});
