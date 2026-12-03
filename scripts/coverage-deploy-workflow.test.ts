import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

const workflow = await readFile(
  new URL("../.github/workflows/coverage-deploy.yml", import.meta.url),
  "utf8",
);

describe("coverage deploy workflow", () => {
  test("runs only on the dev-agents self-hosted runner", () => {
    const runsOn = workflow.match(/runs-on: .+/g) ?? [];
    expect(runsOn.length).toBe(2);
    for (const line of runsOn) {
      expect(line).toBe("runs-on: [self-hosted, linux, dev-agents-coverage]");
    }
  });

  test("is scheduled and manual, never triggered by pushes or pull requests", () => {
    expect(workflow).toContain("  schedule:\n");
    expect(workflow).toContain("  workflow_dispatch:\n");
    expect(workflow).not.toMatch(/^ {2}(push|pull_request\w*):/m);
  });

  test("runs only workflow files from staging", () => {
    expect(workflow).toContain("if: github.ref_name == 'staging'");
  });

  test("shares staging deployment concurrency to prevent stale republishing", () => {
    expect(workflow).toContain('group: "cloudflare-pages-${{ github.ref }}"');
    expect(workflow).toContain("cancel-in-progress: false");
  });

  test("skips only when a completed non-cancelled coverage run exists", () => {
    expect(workflow).toContain(
      "actions/artifacts?name=coverage-$RUN_ID&per_page=100",
    );
    expect(workflow).toContain("actions/runs/$COVERAGE_RUN_ID");
    expect(workflow).toContain(
      "[[ \"$COVERAGE_STATUS\" == completed$'\\t'* ]]",
    );
    expect(workflow).toContain(
      "name: coverage-${{ needs.resolve.outputs.run_id }}",
    );
    // A cancelled run must not mark the build as covered.
    expect(workflow).toContain("if: success() || failure()");
  });

  test("covers the newest staging deploy, not the newest successful one", () => {
    expect(workflow).toContain(
      "deploy.yml/runs?branch=staging&event=push&status=completed&per_page=100",
    );
    expect(workflow).not.toContain("status=success");
  });

  test("uses the 30-day staging-dist artifact", () => {
    expect(workflow).toContain("name: staging-dist");
    expect(workflow).not.toMatch(/name: dist\n/);
  });

  test("does not republish when staging was deployed during the run", () => {
    expect(workflow).toContain(
      "if: success() && steps.current.outputs.current == 'true'",
    );
  });
});
