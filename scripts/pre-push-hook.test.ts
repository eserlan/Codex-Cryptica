import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { describe, expect, test } from "bun:test";

const hookPath = resolve(".husky/pre-push");

function runHook(
  bunExitCodes: number[],
  options: { skipReview?: boolean } = {},
) {
  const tempDir = mkdtempSync(join(tmpdir(), "codex-pre-push-test-"));
  try {
    const repoDir = join(tempDir, "repo");
    const binDir = join(tempDir, "bin");
    mkdirSync(repoDir);
    mkdirSync(binDir);
    execFileSync("git", ["init", "-q", repoDir]);
    execFileSync("git", [
      "-C",
      repoDir,
      "config",
      "user.email",
      "test@example.com",
    ]);
    execFileSync("git", ["-C", repoDir, "config", "user.name", "Test"]);
    writeFileSync(join(repoDir, "README.md"), "base\n");
    execFileSync("git", ["-C", repoDir, "add", "README.md"]);
    execFileSync("git", ["-C", repoDir, "commit", "-qm", "base"]);
    const base = execFileSync("git", ["-C", repoDir, "rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim();
    writeFileSync(join(repoDir, "changed.ts"), "export {};\n");
    execFileSync("git", ["-C", repoDir, "add", "changed.ts"]);
    execFileSync("git", ["-C", repoDir, "commit", "-qm", "change"]);
    const head = execFileSync("git", ["-C", repoDir, "rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim();

    const nodeMarker = join(tempDir, "node-called");
    writeFileSync(
      join(binDir, "bun"),
      `#!/bin/sh\nprintf '%s\\n' "$*" >> "${join(tempDir, "bun-called")}"\ncount=$(wc -l < "${join(tempDir, "bun-called")}")\ncase "$count" in\n${bunExitCodes.map((code, index) => `  ${index + 1}) exit ${code} ;;`).join("\n")}\n  *) exit 0 ;;\nesac\n`,
      { mode: 0o755 },
    );
    writeFileSync(
      join(binDir, "node"),
      `#!/bin/sh\ntouch "${nodeMarker}"\nexit 0\n`,
      { mode: 0o755 },
    );

    const result = spawnSync("sh", [hookPath], {
      cwd: repoDir,
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: tempDir,
        PATH: `${binDir}${delimiter}${process.env.PATH}`,
        SKIP_CODEX_REVIEW: options.skipReview ? "1" : "0",
      },
      input: `refs/heads/feature ${head} refs/heads/main ${base}\n`,
    });

    return {
      status: result.status,
      stderr: result.stderr,
      bunCalled: readFileSync(join(tempDir, "bun-called"), "utf8"),
      nodeWasCalled: (() => {
        try {
          readFileSync(nodeMarker);
          return true;
        } catch {
          return false;
        }
      })(),
    };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

describe("pre-push hook runner", () => {
  test("runs the changed-file lint with Bun and succeeds", () => {
    const result = runHook([0, 0]);

    expect(result.status).toBe(0);
    expect(result.bunCalled).toContain("scripts/lint-changed.mjs --base");
    expect(result.nodeWasCalled).toBe(false);
  });

  test("preserves a lint failure instead of accepting the Node fallback", () => {
    const result = runHook([23]);

    expect(result.status).toBe(23);
    expect(result.bunCalled).toContain("scripts/lint-changed.mjs --base");
    expect(result.nodeWasCalled).toBe(false);
  });

  test("stops after a lint failure before checking the review stamp", () => {
    const result = runHook([23, 0]);

    expect(result.status).toBe(23);
    expect(result.bunCalled).toContain("scripts/lint-changed.mjs --base");
    expect(result.bunCalled).not.toContain(
      "scripts/codex-review-stamp.mjs --check",
    );
  });

  test("preserves a review stamp failure after lint succeeds", () => {
    const result = runHook([0, 19]);

    expect(result.status).toBe(19);
    expect(result.bunCalled).toContain("scripts/lint-changed.mjs --base");
    expect(result.bunCalled).toContain(
      "scripts/codex-review-stamp.mjs --check",
    );
  });

  test("preserves a lint failure when the review stamp is skipped", () => {
    const result = runHook([23], { skipReview: true });

    expect(result.status).toBe(23);
    expect(result.bunCalled).toContain("scripts/lint-changed.mjs --base");
  });

  test("propagates non-zero exit when real codex-review-stamp --check rejects a legacy or invalid receipt", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "codex-pre-push-v1-"));
    try {
      const repoDir = join(tempDir, "repo");
      const binDir = join(tempDir, "bin");
      mkdirSync(repoDir);
      mkdirSync(binDir);
      execFileSync("git", ["init", "-q", repoDir]);
      execFileSync("git", [
        "-C",
        repoDir,
        "config",
        "user.email",
        "test@example.com",
      ]);
      execFileSync("git", ["-C", repoDir, "config", "user.name", "Test"]);
      writeFileSync(join(repoDir, "README.md"), "base\n");
      execFileSync("git", ["-C", repoDir, "add", "README.md"]);
      execFileSync("git", ["-C", repoDir, "commit", "-qm", "base"]);
      const base = execFileSync("git", ["-C", repoDir, "rev-parse", "HEAD"], {
        encoding: "utf8",
      }).trim();
      writeFileSync(join(repoDir, "changed.ts"), "export {};\n");
      execFileSync("git", ["-C", repoDir, "add", "changed.ts"]);
      execFileSync("git", ["-C", repoDir, "commit", "-qm", "change"]);
      const head = execFileSync("git", ["-C", repoDir, "rev-parse", "HEAD"], {
        encoding: "utf8",
      }).trim();

      const stampScript = resolve("scripts/codex-review-stamp.mjs");
      const { REQUIRED_SWEEPS, buildReviewReceipt, writeReviewStamp } =
        await import("./codex-review-stamp.mjs");
      writeFileSync(
        join(binDir, "bun"),
        `#!/bin/sh\nif [ "$1" = "scripts/lint-changed.mjs" ]; then\n  exit 0\nfi\nif [ "$1" = "scripts/codex-review-stamp.mjs" ]; then\n  shift\n  exec "${process.execPath}" "${stampScript}" "$@"\nfi\nexit 0\n`,
        { mode: 0o755 },
      );
      const hookEnv = {
        ...process.env,
        HOME: tempDir,
        PATH: `${binDir}${delimiter}${process.env.PATH}`,
        SKIP_CODEX_REVIEW: "0",
      };
      const pushInput = `refs/heads/feature ${head} refs/heads/main ${base}\n`;
      const stampPath = join(repoDir, ".git", "codex-review-stamp");

      // Legacy bare SHA stamp is rejected by v1 --check and hook exits 1
      writeFileSync(stampPath, `${head}\n`);
      const legacyResult = spawnSync("sh", [hookPath], {
        cwd: repoDir,
        encoding: "utf8",
        env: hookEnv,
        input: pushInput,
      });
      expect(legacyResult.status).toBe(1);
      expect(legacyResult.stderr).toContain(
        "Missing or invalid local codex-review stamp",
      );

      // Invalid v1 receipt (missing sweep) is also rejected
      writeFileSync(
        stampPath,
        JSON.stringify({
          version: 1,
          headSha: head,
          baseRef: "origin/staging",
          baseSha: base,
          reviewedAt: "2027-01-02T09:30:00.000Z",
          reviewer: "subagent:codex-reviewer",
          verdict: "clean",
          sweeps: ["0", "1", "2", "3", "4", "5", "7", "8"],
          findingsCount: 0,
          categoriesChecked: ["concurrency"],
          validation: [],
        }),
      );
      const invalidResult = spawnSync("sh", [hookPath], {
        cwd: repoDir,
        encoding: "utf8",
        env: hookEnv,
        input: pushInput,
      });
      expect(invalidResult.status).toBe(1);
      expect(invalidResult.stderr).toContain(
        "Missing or invalid local codex-review stamp",
      );

      // Valid v1 receipt written via buildReviewReceipt + writeReviewStamp succeeds
      const validReceipt = buildReviewReceipt({
        headSha: head,
        baseRef: "origin/staging",
        baseSha: base,
        reviewer: "subagent:codex-reviewer",
        verdict: "clean",
        sweeps: [...REQUIRED_SWEEPS],
        findingsCount: 0,
        categoriesChecked: ["concurrency"],
        validation: ["bun run lint:changed"],
      });
      writeReviewStamp(validReceipt, stampPath);
      const validResult = spawnSync("sh", [hookPath], {
        cwd: repoDir,
        encoding: "utf8",
        env: hookEnv,
        input: pushInput,
      });
      expect(validResult.status).toBe(0);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
