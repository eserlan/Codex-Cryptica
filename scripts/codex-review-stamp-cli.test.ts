import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "bun:test";
import {
  REQUIRED_SWEEPS,
  buildReviewReceipt,
  readBoundedStdin,
  resolveStampPath,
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
  const dir = mkdtempSync(path.join(tmpdir(), "codex-stamp-cli-"));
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
  return { dir, baseSha, headSha };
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

describe("codex-review-stamp CLI edge cases & worktree isolation", () => {
  it("rejects empty EOF stdin, oversized stdin (>256 KiB), and TTY stdin", async () => {
    const { dir } = createTempRepo();
    const emptyRes = runStampCli(
      dir,
      [
        "--reviewer",
        "subagent:codex-reviewer",
        "--report-stdin",
        "--sweeps",
        "0,1,2,3,4,5,6,7,8",
      ],
      "",
    );
    expect(emptyRes.status).toBe(1);
    expect(emptyRes.stderr).toContain("Missing DEV_AGENTS_REVIEW_REPORT_BEGIN");

    const hugeRes = runStampCli(
      dir,
      [
        "--reviewer",
        "subagent:codex-reviewer",
        "--report-stdin",
        "--sweeps",
        "0,1,2,3,4,5,6,7,8",
      ],
      "x".repeat(256 * 1024 + 64),
    );
    expect(hugeRes.status).toBe(1);
    expect(hugeRes.stderr).toContain("exceeds maximum allowed size");

    const fakeTty = Object.assign(Readable.from(["ignored"]), { isTTY: true });
    await expect(readBoundedStdin(fakeTty, 1024)).rejects.toThrow("TTY");
  });

  it("reads a delimited DEV_AGENTS_REVIEW_REPORT block via --report-json", () => {
    const { dir } = createTempRepo();
    const reportPath = path.join(dir, "report.txt");
    writeFileSync(
      reportPath,
      makeReportBlock(
        JSON.stringify({
          verdict: "clean",
          findings: [],
          categories_checked: ["concurrency"],
          validation: ["bun test"],
          fixes: [],
        }),
      ),
    );
    const res = runStampCli(dir, [
      "--reviewer",
      "dev-agents:gpt-6-luna",
      "--report-json",
      reportPath,
      "--sweeps",
      "0,1,2,3,4,5,6,7,8",
    ]);
    expect(res.status).toBe(0);
    expect(runStampCli(dir, ["--check"]).status).toBe(0);
  });

  it("rejects missing/flag-consuming --base, duplicates, unknown flags, --check combos, and bogus explicit --base", () => {
    const { dir } = createTempRepo();
    const cleanReport = makeReportBlock(
      JSON.stringify({
        verdict: "clean",
        findings: [],
        categories_checked: ["concurrency"],
        validation: [],
        fixes: [],
      }),
    );

    for (const badArgs of [
      ["--base"],
      ["--reviewer", "subagent:x", "--base", "--report-stdin"],
      [
        "--reviewer",
        "subagent:x",
        "--reviewer",
        "subagent:y",
        "--report-stdin",
      ],
      ["--check", "--reviewer", "subagent:x"],
      ["--check", "--base", "HEAD"],
      ["--bogus-flag"],
      ["unexpected-positional"],
    ]) {
      const res = runStampCli(dir, badArgs, cleanReport);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain("❌");
    }

    const bogusBaseRes = runStampCli(
      dir,
      [
        "--reviewer",
        "subagent:codex-reviewer",
        "--base",
        "refs/heads/does-not-exist",
        "--report-stdin",
        "--sweeps",
        "0,1,2,3,4,5,6,7,8",
      ],
      cleanReport,
    );
    expect(bogusBaseRes.status).toBe(1);
    expect(bogusBaseRes.stderr).toContain("Unable to resolve explicit base");
  });

  it("exits cleanly with no raw stack trace outside a git repository", () => {
    const nonGitDir = mkdtempSync(path.join(tmpdir(), "codex-no-git-"));
    tempDirs.push(nonGitDir);
    const res = runStampCli(nonGitDir, ["--check"]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("❌");
    expect(res.stderr).not.toMatch(/\n\s+at\s+/);
  });

  it("cleans up temp files when writeReviewStamp hits EISDIR", () => {
    const { baseSha, headSha } = createTempRepo();
    const parentDir = mkdtempSync(path.join(tmpdir(), "codex-eisdir-"));
    tempDirs.push(parentDir);
    const dirStampPath = path.join(parentDir, "codex-review-stamp");
    mkdirSync(dirStampPath);
    const receipt = buildReviewReceipt({
      headSha,
      baseRef: "origin/staging",
      baseSha,
      reviewer: "subagent:codex-reviewer",
      verdict: "clean",
      sweeps: [...REQUIRED_SWEEPS],
      findingsCount: 0,
      categoriesChecked: ["concurrency"],
      validation: [],
    });

    expect(() => writeReviewStamp(receipt, dirStampPath)).toThrow();
    const leftovers = readdirSync(parentDir).filter((name) =>
      name.includes(".tmp."),
    );
    expect(leftovers).toEqual([]);
  });

  it("isolates review stamps per git worktree using --git-dir", () => {
    const { dir, baseSha } = createTempRepo();
    const worktreeDir = path.join(
      mkdtempSync(path.join(tmpdir(), "codex-wt-")),
      "linked",
    );
    tempDirs.push(path.dirname(worktreeDir));
    execFileSync("git", [
      "-C",
      dir,
      "worktree",
      "add",
      "-qb",
      "wt-branch",
      worktreeDir,
      "HEAD",
    ]);

    expect(resolveStampPath(worktreeDir)).not.toBe(resolveStampPath(dir));

    const cleanReport = makeReportBlock(
      JSON.stringify({
        verdict: "clean",
        findings: [],
        categories_checked: ["concurrency"],
        validation: [],
        fixes: [],
      }),
    );
    const stampMain = runStampCli(
      dir,
      [
        "--reviewer",
        "subagent:codex-reviewer",
        "--base",
        baseSha,
        "--report-stdin",
        "--sweeps",
        "0,1,2,3,4,5,6,7,8",
      ],
      cleanReport,
    );
    expect(stampMain.status).toBe(0);
    expect(runStampCli(dir, ["--check"]).status).toBe(0);
    expect(runStampCli(worktreeDir, ["--check"]).status).toBe(1);
  });
});
