#!/usr/bin/env bun
// fallow-ignore-file complexity -- scripts/ are fallow entry points; receipt validation and CLI parsing are covered by codex-review-stamp*.test.ts.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  REQUIRED_SWEEPS,
  SHA_RE,
  buildReviewReceipt,
  hasValidReviewStamp,
  normalizeSweeps,
  parseReviewReport,
  validateReviewReceipt,
  writeReviewStamp,
} from "./codex-review-receipt.mjs";

export {
  REQUIRED_SWEEPS,
  buildReviewReceipt,
  hasValidReviewStamp,
  normalizeSweeps,
  parseReviewReport,
  validateReviewReceipt,
  writeReviewStamp,
};

const MAX_STDIN_BYTES = 256 * 1024;

export function resolveHeadSha(cwd = process.cwd()) {
  return execFileSync("git", ["rev-parse", "HEAD"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function resolveBaseSha(
  baseRef = "origin/staging",
  cwd = process.cwd(),
  { explicit = false } = {},
) {
  if (
    typeof baseRef !== "string" ||
    baseRef.trim() === "" ||
    baseRef.startsWith("-")
  ) {
    throw new Error(`Invalid base ref "${String(baseRef)}".`);
  }
  const candidates = [
    ["merge-base", "HEAD", baseRef],
    ["rev-parse", "--verify", `${baseRef}^{commit}`],
  ];
  if (!explicit) {
    candidates.push(
      ["merge-base", "HEAD", "staging"],
      ["rev-parse", "HEAD^"],
      ["rev-parse", "HEAD"],
    );
  }
  for (const args of candidates) {
    try {
      const sha = execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (SHA_RE.test(sha)) return sha;
    } catch {
      // Try next candidate
    }
  }
  throw new Error(
    explicit
      ? `Unable to resolve explicit base ref "${baseRef}".`
      : `Unable to resolve base SHA for ${baseRef}.`,
  );
}

export function resolveStampPath(cwd = process.cwd()) {
  const gitDir = execFileSync("git", ["rev-parse", "--git-dir"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  return path.resolve(cwd, gitDir, "codex-review-stamp");
}

export function isTrackedTreeClean(cwd = process.cwd()) {
  const output = execFileSync(
    "git",
    ["status", "--porcelain", "--untracked-files=no"],
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  return output.trim() === "";
}

export async function readBoundedStdin(
  stream = process.stdin,
  maxBytes = MAX_STDIN_BYTES,
) {
  if (stream.isTTY) {
    throw new Error(
      "--report-stdin requires piped stdin (refusing to read from a TTY).",
    );
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      stream.destroy?.();
      throw new Error(
        `--report-stdin input exceeds maximum allowed size of ${maxBytes} bytes.`,
      );
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

function printUsage(headSha) {
  console.error(
    `❌ Missing or invalid arguments for codex-review-stamp (HEAD ${headSha.slice(0, 9)}).\n` +
      `   Independent review evidence is required to stamp HEAD:\n` +
      `     bun scripts/codex-review-stamp.mjs --reviewer subagent:<id> --report-stdin --sweeps 0,1,2,3,4,5,6,7,8\n` +
      `     bun scripts/codex-review-stamp.mjs --reviewer dev-agents:<id> --report-json <path> --sweeps 0,1,2,3,4,5,6,7,8\n` +
      `     bun scripts/codex-review-stamp.mjs --reviewer human:<id> --verdict clean --sweeps 0,1,2,3,4,5,6,7,8 --categories <csv> [--validation <csv>]\n` +
      `     bun scripts/codex-review-stamp.mjs --check\n` +
      `   (For human WIP pushes, bypass with: SKIP_CODEX_REVIEW=1 git push)`,
  );
}

const VALUE_FLAGS = {
  "--report-json": "reportJsonPath",
  "--reviewer": "reviewer",
  "--base": "baseRef",
  "--verdict": "verdict",
  "--sweeps": "sweeps",
  "--categories": "categories",
  "--validation": "validation",
};

function parseCliArgs(argv) {
  const opts = { checkOnly: false, reportStdin: false, baseExplicit: false };
  const seen = new Set();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (seen.has(arg)) throw new Error(`Duplicate flag: ${arg}`);
    if (arg === "--check") {
      seen.add(arg);
      opts.checkOnly = true;
    } else if (arg === "--report-stdin") {
      seen.add(arg);
      opts.reportStdin = true;
    } else if (Object.hasOwn(VALUE_FLAGS, arg)) {
      const value = argv[i + 1];
      if (value === undefined || value.trim() === "" || value.startsWith("-")) {
        throw new Error(`Flag ${arg} requires a non-flag value.`);
      }
      seen.add(arg);
      opts[VALUE_FLAGS[arg]] = value;
      if (arg === "--base") opts.baseExplicit = true;
      i += 1;
    } else {
      throw new Error(`Unknown or unexpected argument: ${arg}`);
    }
  }
  if (opts.checkOnly && seen.size > 1) {
    throw new Error("--check cannot be combined with other flags.");
  }
  opts.baseRef ??= "origin/staging";
  return opts;
}

function receiptFromReport(report, opts, headSha, baseSha) {
  if (!Array.isArray(report.findings)) {
    throw new Error("Report JSON must include a findings array.");
  }
  if (report.findings.length > 0 || report.verdict !== "clean") {
    throw new Error(
      `Review report is not clean (verdict=${String(report.verdict)}, findings=${report.findings.length}). Fix findings before stamping.`,
    );
  }
  const rawSweeps = report.sweeps !== undefined ? report.sweeps : opts.sweeps;
  if (rawSweeps === undefined) {
    throw new Error(
      "Missing sweeps: provide report.sweeps or --sweeps 0,1,2,3,4,5,6,7,8.",
    );
  }
  const rawCategories =
    Array.isArray(report.categories_checked) &&
    report.categories_checked.length > 0
      ? report.categories_checked
      : (opts.categories ?? report.categories_checked);
  const rawValidation =
    report.validation !== undefined
      ? report.validation
      : (opts.validation ?? []);
  return buildReviewReceipt({
    headSha,
    baseRef: opts.baseRef,
    baseSha,
    reviewer: opts.reviewer,
    verdict: report.verdict,
    sweeps: rawSweeps,
    findingsCount: report.findings.length,
    categoriesChecked: rawCategories,
    validation: rawValidation,
  });
}

async function runCli(argv) {
  const opts = parseCliArgs(argv);
  const headSha = resolveHeadSha();
  const stampPath = resolveStampPath();

  if (opts.checkOnly) {
    if (hasValidReviewStamp(headSha, stampPath)) {
      console.log(
        `✅ Local codex-review stamp verified for ${headSha.slice(0, 9)}.`,
      );
      return;
    }
    console.error(
      `❌ Missing or invalid local codex-review stamp for ${headSha.slice(0, 9)}.\n` +
        `   Run an independent read-only reviewer subagent (Sweeps 0-8) and stamp HEAD:\n` +
        `     bun scripts/codex-review-stamp.mjs --reviewer subagent:codex-reviewer --report-stdin --sweeps 0,1,2,3,4,5,6,7,8\n` +
        `   (For human WIP pushes, bypass with: SKIP_CODEX_REVIEW=1 git push)`,
    );
    process.exit(1);
  }

  const modeCount =
    Number(opts.reportStdin) +
    Number(opts.reportJsonPath !== undefined) +
    Number(opts.verdict !== undefined);
  if (modeCount !== 1 || !opts.reviewer) {
    printUsage(headSha);
    process.exit(1);
  }
  if (!isTrackedTreeClean()) {
    throw new Error(
      "Tracked working tree has uncommitted changes. Commit or stash changes before stamping HEAD.",
    );
  }
  const baseSha = resolveBaseSha(opts.baseRef, process.cwd(), {
    explicit: opts.baseExplicit,
  });
  let receipt;
  if (opts.reportStdin) {
    const report = parseReviewReport(await readBoundedStdin(), {
      requireDelimiters: true,
    });
    receipt = receiptFromReport(report, opts, headSha, baseSha);
  } else if (opts.reportJsonPath !== undefined) {
    const report = parseReviewReport(
      readFileSync(opts.reportJsonPath, "utf8"),
      { requireDelimiters: false },
    );
    receipt = receiptFromReport(report, opts, headSha, baseSha);
  } else {
    if (!opts.sweeps || !opts.categories) {
      throw new Error("--verdict mode requires --sweeps and --categories.");
    }
    receipt = buildReviewReceipt({
      headSha,
      baseRef: opts.baseRef,
      baseSha,
      reviewer: opts.reviewer,
      verdict: opts.verdict,
      sweeps: opts.sweeps,
      findingsCount: 0,
      categoriesChecked: opts.categories,
      validation: opts.validation ?? [],
    });
  }
  writeReviewStamp(receipt, stampPath);
  console.log(
    `✅ Recorded local codex-review v1 stamp for ${headSha.slice(0, 9)} (${receipt.reviewer}).`,
  );
}

if (import.meta.main) {
  runCli(process.argv.slice(2)).catch((err) => {
    console.error(`❌ ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
