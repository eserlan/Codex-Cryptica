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
