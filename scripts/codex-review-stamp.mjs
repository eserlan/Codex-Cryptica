#!/usr/bin/env bun
// fallow-ignore-file complexity -- scripts/ are fallow entry points; receipt validation and report parsing are covered by codex-review-stamp.test.ts.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export const REQUIRED_SWEEPS = ["0", "1", "2", "3", "4", "5", "6", "7", "8"];

const SHA_RE = /^[0-9a-f]{40}$/;
const ISO_8601_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const REVIEWER_RE = /^(subagent|human|dev-agents):([a-zA-Z0-9._-]+)$/;
const DISALLOWED_REVIEWER_IDS = new Set(["self", "implementer", "author"]);
const REPORT_BEGIN = "DEV_AGENTS_REVIEW_REPORT_BEGIN";
const REPORT_END = "DEV_AGENTS_REVIEW_REPORT_END";

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function resolveHeadSha(cwd = process.cwd()) {
  return execFileSync("git", ["rev-parse", "HEAD"], {
    cwd,
    encoding: "utf8",
  }).trim();
}

export function resolveBaseSha(
  baseRef = "origin/staging",
  cwd = process.cwd(),
) {
  const candidates = [
    ["merge-base", "HEAD", baseRef],
    ["rev-parse", "--verify", `${baseRef}^{commit}`],
    ["merge-base", "HEAD", "staging"],
    ["rev-parse", "HEAD^"],
    ["rev-parse", "HEAD"],
  ];
  for (const args of candidates) {
    try {
      const sha = execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (SHA_RE.test(sha)) return sha;
    } catch {
      // Try next fallback
    }
  }
  throw new Error(`Unable to resolve base SHA for ${baseRef}.`);
}

export function resolveStampPath(cwd = process.cwd()) {
  const gitDir = execFileSync("git", ["rev-parse", "--git-common-dir"], {
    cwd,
    encoding: "utf8",
  }).trim();
  return path.resolve(cwd, gitDir, "codex-review-stamp");
}

export function isTrackedTreeClean(cwd = process.cwd()) {
  const output = execFileSync(
    "git",
    ["status", "--porcelain", "--untracked-files=no"],
    { cwd, encoding: "utf8" },
  );
  return output.trim() === "";
}

export function normalizeSweeps(rawSweeps) {
  if (typeof rawSweeps === "string") {
    return [
      ...new Set(
        rawSweeps
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
  }
  if (!Array.isArray(rawSweeps)) {
    throw new Error("sweeps must be an array or comma-separated string.");
  }
  return [
    ...new Set(
      rawSweeps
        .map((s) =>
          typeof s === "string" || typeof s === "number"
            ? String(s).trim()
            : "",
        )
        .filter(Boolean),
    ),
  ];
}

function normalizeStringList(rawList, fieldName) {
  const items =
    typeof rawList === "string"
      ? rawList.split(",")
      : Array.isArray(rawList)
        ? rawList
        : null;
  if (!items) {
    throw new Error(`${fieldName} must be an array or comma-separated string.`);
  }
  return items
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean);
}

function extractBalancedJsonObject(text, openBraceIndex) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = openBraceIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(openBraceIndex, i + 1);
    }
  }
  throw new Error("Malformed REPORT_JSON: unbalanced braces.");
}

export function parseReviewReport(rawText, { requireDelimiters = false } = {}) {
  const text = String(rawText ?? "");
  const beginMatches = [...text.matchAll(new RegExp(REPORT_BEGIN, "g"))];
  const endMatches = [...text.matchAll(new RegExp(REPORT_END, "g"))];

  if (beginMatches.length > 1 || endMatches.length > 1) {
    throw new Error("Ambiguous review output: multiple report blocks found.");
  }
  if (beginMatches.length !== endMatches.length) {
    throw new Error(
      `Malformed review report: missing ${beginMatches.length === 0 ? REPORT_BEGIN : REPORT_END}.`,
    );
  }

  if (beginMatches.length === 0) {
    if (requireDelimiters) {
      throw new Error(
        `Missing ${REPORT_BEGIN} / ${REPORT_END} delimiters in stdin report.`,
      );
    }
    const parsed = JSON.parse(text.trim());
    if (!isPlainObject(parsed)) {
      throw new Error("Report JSON must be a plain object.");
    }
    return parsed;
  }

  const beginEnd = beginMatches[0].index + REPORT_BEGIN.length;
  const endStart = endMatches[0].index;
  if (endStart <= beginEnd) {
    throw new Error("Malformed review report: END precedes BEGIN.");
  }

  const outside = `${text.slice(0, beginMatches[0].index)}\n${text.slice(endStart + REPORT_END.length)}`;
  if (/^\s*REPORT_JSON\s*:/m.test(outside)) {
    throw new Error(
      "Ambiguous review output: REPORT_JSON found outside block.",
    );
  }

  const block = text.slice(beginEnd, endStart);
  const reportLines = [...block.matchAll(/^\s*REPORT_JSON\s*:/gm)];
  if (reportLines.length !== 1) {
    throw new Error(
      reportLines.length === 0
        ? "Missing REPORT_JSON: line inside review report block."
        : "Ambiguous review output: multiple REPORT_JSON: entries found.",
    );
  }

  const afterColon = block.slice(
    reportLines[0].index + reportLines[0][0].length,
  );
  const firstNonSpace = afterColon.search(/\S/);
  if (firstNonSpace === -1 || afterColon[firstNonSpace] !== "{") {
    throw new Error("Malformed REPORT_JSON: expected JSON object after colon.");
  }
  const jsonSlice = extractBalancedJsonObject(afterColon, firstNonSpace);
  const trailing = afterColon.slice(firstNonSpace + jsonSlice.length).trim();
  if (trailing.length > 0) {
    throw new Error("Malformed REPORT_JSON: unexpected trailing content.");
  }
  const parsed = JSON.parse(jsonSlice);
  if (!isPlainObject(parsed)) {
    throw new Error("REPORT_JSON must be a plain object.");
  }
  return parsed;
}

export function validateReviewReceipt(receipt, expectedHeadSha) {
  const errors = [];
  if (!isPlainObject(receipt)) {
    return { valid: false, errors: ["Receipt must be a JSON object."] };
  }
  if (receipt.version !== 1) errors.push("version must equal 1.");
  if (typeof receipt.headSha !== "string" || !SHA_RE.test(receipt.headSha)) {
    errors.push("headSha must be a 40-char lowercase hex SHA.");
  } else if (expectedHeadSha && receipt.headSha !== expectedHeadSha) {
    errors.push(
      `headSha (${receipt.headSha.slice(0, 9)}) does not match HEAD (${expectedHeadSha.slice(0, 9)}).`,
    );
  }
  if (typeof receipt.baseRef !== "string" || receipt.baseRef.trim() === "") {
    errors.push("baseRef must be a non-empty string.");
  }
  if (typeof receipt.baseSha !== "string" || !SHA_RE.test(receipt.baseSha)) {
    errors.push("baseSha must be a 40-char lowercase hex SHA.");
  }
  if (
    typeof receipt.reviewedAt !== "string" ||
    !ISO_8601_RE.test(receipt.reviewedAt) ||
    Number.isNaN(Date.parse(receipt.reviewedAt))
  ) {
    errors.push("reviewedAt must be a valid ISO-8601 timestamp.");
  }
  const reviewerMatch =
    typeof receipt.reviewer === "string"
      ? receipt.reviewer.match(REVIEWER_RE)
      : null;
  if (
    !reviewerMatch ||
    DISALLOWED_REVIEWER_IDS.has(reviewerMatch[2].toLowerCase())
  ) {
    errors.push(
      "reviewer must match ^(subagent|human|dev-agents):<id> and cannot be self, implementer, or author.",
    );
  }
  if (receipt.verdict !== "clean") errors.push('verdict must be "clean".');
  if (receipt.findingsCount !== 0) errors.push("findingsCount must equal 0.");
  if (!Array.isArray(receipt.sweeps)) {
    errors.push("sweeps must be an array.");
  } else {
    const sweepSet = new Set(
      receipt.sweeps.filter((s) => typeof s === "string" && s.trim() !== ""),
    );
    const missing = REQUIRED_SWEEPS.filter((req) => !sweepSet.has(req));
    if (missing.length > 0) {
      errors.push(`sweeps missing required sweep(s): ${missing.join(", ")}.`);
    }
  }
  if (
    !Array.isArray(receipt.categoriesChecked) ||
    receipt.categoriesChecked.length === 0 ||
    !receipt.categoriesChecked.every(
      (c) => typeof c === "string" && c.trim().length > 0,
    )
  ) {
    errors.push(
      "categoriesChecked must contain at least one non-empty string.",
    );
  }
  if (
    !Array.isArray(receipt.validation) ||
    !receipt.validation.every((v) => typeof v === "string")
  ) {
    errors.push("validation must be an array of strings.");
  }
  return { valid: errors.length === 0, errors };
}

export function buildReviewReceipt({
  headSha,
  baseRef = "origin/staging",
  baseSha,
  reviewedAt = new Date().toISOString(),
  reviewer,
  verdict,
  sweeps,
  findingsCount = 0,
  categoriesChecked,
  validation = [],
}) {
  const receipt = {
    version: 1,
    headSha,
    baseRef,
    baseSha,
    reviewedAt,
    reviewer,
    verdict,
    sweeps: normalizeSweeps(sweeps),
    findingsCount,
    categoriesChecked: normalizeStringList(
      categoriesChecked,
      "categoriesChecked",
    ),
    validation: normalizeStringList(validation, "validation"),
  };
  const check = validateReviewReceipt(receipt, headSha);
  if (!check.valid) {
    throw new Error(check.errors.join(" "));
  }
  return receipt;
}

export function writeReviewStamp(receipt, stampPath) {
  const check = validateReviewReceipt(receipt, receipt?.headSha);
  if (!check.valid) {
    throw new Error(`Invalid review receipt: ${check.errors.join(" ")}`);
  }
  const tmpPath = `${stampPath}.tmp.${process.pid}.${Date.now()}`;
  writeFileSync(tmpPath, `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
  renameSync(tmpPath, stampPath);
}

export function hasValidReviewStamp(headSha, stampPath) {
  if (!existsSync(stampPath)) return false;
  try {
    const parsed = JSON.parse(readFileSync(stampPath, "utf8"));
    return validateReviewReceipt(parsed, headSha).valid;
  } catch {
    return false;
  }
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

function parseCliArgs(argv) {
  const getValue = (flag) => {
    const idx = argv.indexOf(flag);
    return idx !== -1 ? argv[idx + 1] : undefined;
  };
  return {
    checkOnly: argv.includes("--check"),
    reportStdin: argv.includes("--report-stdin"),
    reportJsonPath: getValue("--report-json"),
    reviewer: getValue("--reviewer"),
    baseRef: getValue("--base") ?? "origin/staging",
    verdict: getValue("--verdict"),
    sweeps: getValue("--sweeps"),
    categories: getValue("--categories"),
    validation: getValue("--validation"),
  };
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

if (import.meta.main) {
  const opts = parseCliArgs(process.argv.slice(2));
  const headSha = resolveHeadSha();
  const stampPath = resolveStampPath();

  if (opts.checkOnly) {
    if (hasValidReviewStamp(headSha, stampPath)) {
      console.log(
        `✅ Local codex-review stamp verified for ${headSha.slice(0, 9)}.`,
      );
      process.exit(0);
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

  try {
    if (!isTrackedTreeClean()) {
      throw new Error(
        "Tracked working tree has uncommitted changes. Commit or stash changes before stamping HEAD.",
      );
    }
    const baseSha = resolveBaseSha(opts.baseRef);
    let receipt;
    if (opts.reportStdin) {
      const report = parseReviewReport(readFileSync(0, "utf8"), {
        requireDelimiters: true,
      });
      receipt = receiptFromReport(report, opts, headSha, baseSha);
    } else if (opts.reportJsonPath !== undefined) {
      const report = parseReviewReport(
        readFileSync(opts.reportJsonPath, "utf8"),
        {
          requireDelimiters: false,
        },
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
  } catch (err) {
    console.error(`❌ ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
