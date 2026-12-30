import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

const workflow = await readFile(
  new URL("../.github/workflows/lighthouse-perf.yml", import.meta.url),
  "utf8",
);
const budgetManifest = JSON.parse(
  await readFile(
    new URL(
      "../apps/web/tests/performance/budgets/lighthouse.v1.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as {
  schemaVersion: number;
  mode: string;
  preset: string;
  routes: string[];
  thresholds: Record<string, number>;
};

describe("lighthouse-perf workflow contract", () => {
  test("triggers on workflow_dispatch, staggered weekday cron, and staging Deploy workflow_run", () => {
    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).toContain('cron: "30 4 * * 1-5"');
    expect(workflow).toContain("workflow_run:");
    expect(workflow).toContain('workflows: ["Deploy to Cloudflare Pages"]');
    expect(workflow).toContain("branches: [staging]");
    expect(workflow).toContain(
      "github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push'",
    );
  });

  test("uses read-only permissions, pinned Bun, and Playwright Chromium", () => {
    expect(workflow).toContain("permissions:\n  contents: read");
    expect(workflow).toContain('bun-version: "1.4.3"');
    expect(workflow).toContain("bunx playwright install --with-deps chromium");
    expect(workflow).toContain("chromium.executablePath()");
    expect(workflow).toMatch(/bunx lighthouse@\d+\.\d+\.\d+/);
    expect(workflow).toContain("--form-factor=mobile");
  });

  test("audits all four representative routes aligned with lighthouse.v1.json", () => {
    const expectedRoutes = [
      "/",
      "/generators/npc",
      "/answers/how-do-you-run-a-heist-in-a-tabletop-rpg",
      "/for/fantasy-worldbuilding",
    ];
    expect(budgetManifest.schemaVersion).toBe(1);
    expect(budgetManifest.mode).toBe("report-only");
    expect(budgetManifest.preset).toBe("mobile");
    expect(budgetManifest.routes).toEqual(expectedRoutes);

    for (const route of expectedRoutes) {
      expect(workflow).toContain(route);
    }
  });

  test("defaults to report-only staging audit, writes step summary, and uploads 30-day artifacts", () => {
    expect(workflow).toContain('default: "https://staging.codexcryptica.com"');
    expect(workflow).toMatch(/enforce:[\s\S]*?default:\s*false/);
    expect(workflow).toContain("bun scripts/lighthouse-summary.mjs");
    expect(workflow).toContain("GITHUB_STEP_SUMMARY");
    expect(workflow).toContain("if: always()");
    expect(workflow).toContain("uses: actions/upload-artifact@v7");
    expect(workflow).toContain("retention-days: 30");
    expect(workflow).toContain(
      "apps/web/tests/performance/budgets/lighthouse.v1.json",
    );
  });
});
