// fallow-ignore-file complexity -- receipt helpers extracted from codex-review-stamp.mjs; covered by codex-review-stamp*.test.ts.
import { randomUUID } from "node:crypto";
import {
  existsSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";

export const REQUIRED_SWEEPS = ["0", "1", "2", "3", "4", "5", "6", "7", "8"];
export const SHA_RE = /^[0-9a-f]{40}$/;

const ISO_8601_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const REVIEWER_RE = /^(subagent|human|dev-agents):([a-zA-Z0-9._-]+)$/;
const DISALLOWED_REVIEWER_IDS = new Set(["self", "implementer", "author"]);
const REPORT_BEGIN = "DEV_AGENTS_REVIEW_REPORT_BEGIN";
const REPORT_END = "DEV_AGENTS_REVIEW_REPORT_END";

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeStringList(rawList, fieldName, allowNumbers = false) {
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
    .map((item) =>
      typeof item === "string" || (allowNumbers && typeof item === "number")
        ? String(item).trim()
        : "",
    )
    .filter(Boolean);
}

export function normalizeSweeps(rawSweeps) {
  return [...new Set(normalizeStringList(rawSweeps, "sweeps", true))];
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
  const tmpPath = `${stampPath}.tmp.${randomUUID()}`;
  try {
    writeFileSync(tmpPath, `${JSON.stringify(receipt, null, 2)}\n`, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    renameSync(tmpPath, stampPath);
  } catch (err) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup errors if tmpPath was not created or already moved.
    }
    throw err;
  }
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
