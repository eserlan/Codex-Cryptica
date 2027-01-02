import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "bun:test";
import {
  REQUIRED_SWEEPS,
  buildReviewReceipt,
  hasValidReviewStamp,
  parseReviewReport,
  validateReviewReceipt,
  writeReviewStamp,
} from "./codex-review-stamp.mjs";

const stampScript = fileURLToPath(
  new URL("./codex-review-stamp.mjs", import.meta.url),
);

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function createTempRepo() {
  const dir = mkdtempSync(path.join(tmpdir(), "codex-stamp-"));
  tempDirs.push(dir);
  execFileSync("git", ["init", "-q", dir]);
  execFileSync("git", ["-C", dir, "config", "user.email", "test@example.com"]);
  execFileSync("git", ["-C", dir, "config", "user.name", "Test"]);
  writeFileSync(path.join(dir, "README.md"), "base\n");
  execFileSync("git", ["-C", dir, "add", "README.md"]);
  execFileSync("git", ["-C", dir, "commit", "-qm", "base"]);
  const baseSha = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  writeFileSync(path.join(dir, "feature.ts"), "export const x = 1;\n");
  execFileSync("git", ["-C", dir, "add", "feature.ts"]);
  execFileSync("git", ["-C", dir, "commit", "-qm", "feature"]);
  const headSha = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  return {
    dir,
    baseSha,
    headSha,
    stampPath: path.join(dir, ".git", "codex-review-stamp"),
  };
}

function runStampCli(cwd: string, args: string[], input?: string) {
  return spawnSync(process.execPath, [stampScript, ...args], {
    cwd,
    encoding: "utf8",
    input,
  });
}

function makeReportBlock(jsonPayload: string) {
  return [
    "Review complete.",
    "DEV_AGENTS_REVIEW_REPORT_BEGIN",
    "FINDINGS: none",
    "FIXES: none",
    `REPORT_JSON: ${jsonPayload}`,
    "DEV_AGENTS_REVIEW_REPORT_END",
  ].join("\n");
}

describe("codex-review-stamp v1", () => {
  it("records and verifies a v1 receipt via --report-stdin and rejects stale or invalid stamps", () => {
    const { dir, baseSha, headSha, stampPath } = createTempRepo();

    expect(hasValidReviewStamp(headSha, stampPath)).toBe(false);

    const stdin = makeReportBlock(
      JSON.stringify({
        verdict: "clean",
        findings: [],
        categories_checked: ["concurrency", "bounds", "privacy"],
        validation: ["bun run lint:changed"],
        fixes: [],
      }),
    );
    const writeRes = runStampCli(
      dir,
      [
        "--reviewer",
        "subagent:codex-reviewer",
        "--report-stdin",
        "--sweeps",
        "0,1,2,3,4,5,6,7,8",
      ],
      stdin,
    );
    expect(writeRes.status).toBe(0);
    expect(existsSync(stampPath)).toBe(true);

    const receipt = JSON.parse(readFileSync(stampPath, "utf8"));
    expect(receipt).toMatchObject({
      version: 1,
      headSha,
      baseRef: "origin/staging",
      baseSha,
      reviewer: "subagent:codex-reviewer",
      verdict: "clean",
      sweeps: [...REQUIRED_SWEEPS],
      findingsCount: 0,
      categoriesChecked: ["concurrency", "bounds", "privacy"],
      validation: ["bun run lint:changed"],
    });

    expect(runStampCli(dir, ["--check"]).status).toBe(0);
    expect(hasValidReviewStamp(headSha, stampPath)).toBe(true);
    expect(hasValidReviewStamp("b".repeat(40), stampPath)).toBe(false);

    // Untracked scratch files do not break --check
    writeFileSync(path.join(dir, "scratch.tmp"), "notes\n");
    expect(runStampCli(dir, ["--check"]).status).toBe(0);

    // New commit makes previous stamp stale
    writeFileSync(path.join(dir, "feature.ts"), "export const x = 2;\n");
    execFileSync("git", ["-C", dir, "add", "feature.ts"]);
    execFileSync("git", ["-C", dir, "commit", "-qm", "second"]);
    expect(runStampCli(dir, ["--check"]).status).toBe(1);
  });

  it("supports multi-line REPORT_JSON, report.sweeps, --report-json, and explicit --verdict", () => {
    const { dir, stampPath } = createTempRepo();
    const multiLine = [
      "DEV_AGENTS_REVIEW_REPORT_BEGIN",
      "FINDINGS: none",
      "FIXES: none",
      "REPORT_JSON:",
      JSON.stringify(
        {
          verdict: "clean",
          findings: [],
          sweeps: ["0", "1", "2", "3", "4", "5", "6", "7", "8"],
          categories_checked: ["correctness"],
          validation: ["bun test"],
          fixes: [],
        },
        null,
        2,
      ),
      "DEV_AGENTS_REVIEW_REPORT_END",
    ].join("\n");

    expect(
      runStampCli(
        dir,
        ["--reviewer", "subagent:arch-reviewer", "--report-stdin"],
        multiLine,
      ).status,
    ).toBe(0);
    expect(runStampCli(dir, ["--check"]).status).toBe(0);

    // --report-json with raw JSON file
    const rawJsonPath = path.join(dir, "report.json");
    writeFileSync(
      rawJsonPath,
      JSON.stringify({
        verdict: "clean",
        findings: [],
        categories_checked: ["security"],
        validation: [],
        fixes: [],
      }),
    );
    expect(
      runStampCli(dir, [
        "--reviewer",
        "dev-agents:gpt-6-luna",
        "--report-json",
        rawJsonPath,
        "--sweeps",
        "0,1,2,3,4,5,6,7,8",
      ]).status,
    ).toBe(0);
    expect(JSON.parse(readFileSync(stampPath, "utf8")).reviewer).toBe(
      "dev-agents:gpt-6-luna",
    );

    // Explicit --verdict mode for human reviews
    expect(
      runStampCli(dir, [
        "--reviewer",
        "human:espen",
        "--verdict",
        "clean",
        "--sweeps",
        "0,1,2,3,4,5,6,7,8",
        "--categories",
        "ui,privacy",
        "--validation",
        "bun run lint:changed,bun run test:changed",
      ]).status,
    ).toBe(0);
    expect(runStampCli(dir, ["--check"]).status).toBe(0);
  });

  it("rejects bare invocation with actionable usage and writes nothing", () => {
    const { dir, stampPath } = createTempRepo();
    const res = runStampCli(dir, []);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("--reviewer");
    expect(res.stderr).toContain("--report-stdin");
    expect(res.stderr).toContain("--report-json");
    expect(res.stderr).toContain("--verdict");
    expect(res.stderr).toContain("SKIP_CODEX_REVIEW=1 git push");
    expect(existsSync(stampPath)).toBe(false);
  });

  it("rejects legacy bare-SHA stamps and invalid v1 receipt fields on --check", () => {
    const { dir, baseSha, headSha, stampPath } = createTempRepo();

    writeFileSync(stampPath, `${headSha}\n`, "utf8");
    expect(runStampCli(dir, ["--check"]).status).toBe(1);

    writeFileSync(stampPath, "{not-json", "utf8");
    expect(runStampCli(dir, ["--check"]).status).toBe(1);

    const valid = buildReviewReceipt({
      headSha,
      baseRef: "origin/staging",
      baseSha,
      reviewer: "subagent:codex-reviewer",
      verdict: "clean",
      sweeps: [...REQUIRED_SWEEPS],
      findingsCount: 0,
      categoriesChecked: ["concurrency"],
      validation: ["bun test"],
    });
    expect(validateReviewReceipt(valid, headSha).valid).toBe(true);

    const invalidCases = [
      { ...valid, version: 2 },
      { ...valid, headSha: "short" },
      { ...valid, baseRef: "   " },
      { ...valid, baseSha: "xyz" },
      { ...valid, reviewedAt: "not-a-date" },
      { ...valid, reviewer: "self" },
      { ...valid, reviewer: "subagent:self" },
      { ...valid, verdict: "findings" },
      { ...valid, findingsCount: 1 },
      { ...valid, sweeps: ["0", "1", "2", "3", "4", "5", "7", "8"] },
      { ...valid, categoriesChecked: [] },
    ];
    for (const bad of invalidCases) {
      expect(validateReviewReceipt(bad, headSha).valid).toBe(false);
      writeFileSync(stampPath, JSON.stringify(bad), "utf8");
      expect(hasValidReviewStamp(headSha, stampPath)).toBe(false);
    }
  });

  it("rejects dirty tracked trees, disallowed reviewers, findings, and incomplete sweeps without overwriting existing stamp", () => {
    const { dir, baseSha, headSha, stampPath } = createTempRepo();
    const initialReceipt = buildReviewReceipt({
      headSha,
      baseRef: "origin/staging",
      baseSha,
      reviewer: "subagent:initial",
      verdict: "clean",
      sweeps: [...REQUIRED_SWEEPS],
      findingsCount: 0,
      categoriesChecked: ["initial"],
      validation: [],
    });
    writeReviewStamp(initialReceipt, stampPath);
    const originalRaw = readFileSync(stampPath, "utf8");

    const cleanReport = makeReportBlock(
      JSON.stringify({
        verdict: "clean",
        findings: [],
        categories_checked: ["concurrency"],
        validation: [],
        fixes: [],
      }),
    );

    // Self-stamping reviewer rejected
    for (const badReviewer of [
      "self",
      "implementer",
      "author",
      "subagent:self",
      "human:author",
      "subagent:",
      "unknown:bot",
    ]) {
      expect(
        runStampCli(
          dir,
          [
            "--reviewer",
            badReviewer,
            "--report-stdin",
            "--sweeps",
            "0,1,2,3,4,5,6,7,8",
          ],
          cleanReport,
        ).status,
      ).toBe(1);
    }

    // Missing sweep rejected
    expect(
      runStampCli(
        dir,
        [
          "--reviewer",
          "subagent:codex-reviewer",
          "--report-stdin",
          "--sweeps",
          "0,1,2,3,4,5,7,8",
        ],
        cleanReport,
      ).status,
    ).toBe(1);

    // Partial report.sweeps cannot be masked by --sweeps
    expect(
      runStampCli(
        dir,
        [
          "--reviewer",
          "subagent:codex-reviewer",
          "--report-stdin",
          "--sweeps",
          "0,1,2,3,4,5,6,7,8",
        ],
        makeReportBlock(
          JSON.stringify({
            verdict: "clean",
            findings: [],
            sweeps: ["0", "1", "2"],
            categories_checked: ["concurrency"],
            validation: [],
            fixes: [],
          }),
        ),
      ).status,
    ).toBe(1);

    // Findings verdict or non-empty findings array rejected
    expect(
      runStampCli(
        dir,
        [
          "--reviewer",
          "subagent:codex-reviewer",
          "--report-stdin",
          "--sweeps",
          "0,1,2,3,4,5,6,7,8",
        ],
        makeReportBlock(
          JSON.stringify({
            verdict: "findings",
            findings: [],
            categories_checked: ["concurrency"],
            validation: [],
            fixes: [],
          }),
        ),
      ).status,
    ).toBe(1);

    expect(
      runStampCli(
        dir,
        [
          "--reviewer",
          "subagent:codex-reviewer",
          "--report-stdin",
          "--sweeps",
          "0,1,2,3,4,5,6,7,8",
        ],
        makeReportBlock(
          JSON.stringify({
            verdict: "clean",
            findings: [
              {
                severity: "P1",
                category: "concurrency",
                location: "a.ts:1",
                impact: "race",
                proposal: "lock",
              },
            ],
            categories_checked: ["concurrency"],
            validation: [],
            fixes: [],
          }),
        ),
      ).status,
    ).toBe(1);

    // Missing delimiters, malformed JSON, or ambiguous multiple REPORT_JSON blocks rejected
    expect(
      runStampCli(
        dir,
        [
          "--reviewer",
          "subagent:codex-reviewer",
          "--report-stdin",
          "--sweeps",
          "0,1,2,3,4,5,6,7,8",
        ],
        JSON.stringify({
          verdict: "clean",
          findings: [],
          categories_checked: ["concurrency"],
          validation: [],
          fixes: [],
        }),
      ).status,
    ).toBe(1);

    expect(() =>
      parseReviewReport(
        [
          "DEV_AGENTS_REVIEW_REPORT_BEGIN",
          "REPORT_JSON: {bad",
          "DEV_AGENTS_REVIEW_REPORT_END",
        ].join("\n"),
        { requireDelimiters: true },
      ),
    ).toThrow();

    expect(() =>
      parseReviewReport(
        [
          "DEV_AGENTS_REVIEW_REPORT_BEGIN",
          'REPORT_JSON: {"verdict":"clean","findings":[],"categories_checked":["x"],"validation":[],"fixes":[]}',
          'REPORT_JSON: {"verdict":"clean","findings":[],"categories_checked":["x"],"validation":[],"fixes":[]}',
          "DEV_AGENTS_REVIEW_REPORT_END",
        ].join("\n"),
        { requireDelimiters: true },
      ),
    ).toThrow();

    // Dirty tracked working tree rejected
    writeFileSync(path.join(dir, "feature.ts"), "export const x = 999;\n");
    expect(
      runStampCli(
        dir,
        [
          "--reviewer",
          "subagent:codex-reviewer",
          "--report-stdin",
          "--sweeps",
          "0,1,2,3,4,5,6,7,8",
        ],
        cleanReport,
      ).status,
    ).toBe(1);

    // Existing valid stamp was never overwritten
    expect(readFileSync(stampPath, "utf8")).toBe(originalRaw);
  });
});
