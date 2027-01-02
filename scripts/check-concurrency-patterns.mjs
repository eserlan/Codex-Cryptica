#!/usr/bin/env bun
// fallow-ignore-file complexity -- scripts/ are fallow entry points; every exported check is covered by check-concurrency-patterns.test.ts.
/**
 * Diff-scoped concurrency checks for cross-context coordination
 * (navigator.locks and BroadcastChannel). Text-based regex/brace scanning
 * cannot follow aliases or cross-file imports; keep guards direct or annotate
 * reviewed single-tab cases with:
 *   // cross-context-fallback-ok: <non-empty reason>
 *   // ui-check-ignore: <non-empty reason>
 *
 * Usage: bun scripts/check-concurrency-patterns.mjs [--base <ref>] [--files a b ...]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  changedLines,
  normalizeRepoPath,
  problemTouchesChangedLines,
} from "./check-ui-patterns.mjs";

const IGNORE_COMMENT_RE =
  /\/\/[^\n]*\b(?:cross-context-fallback-ok|ui-check-ignore)\s*:\s*\S|\/\*[\s\S]*?\b(?:cross-context-fallback-ok|ui-check-ignore)\s*:\s*\S[\s\S]*?\*\//;
const UNLOCKED_CALL_RE =
  /\b(?:operation|fn|callback|op|task|work|handler)\s*\(/;
const FAIL_OPEN_RETURN_RE =
  /\b(?:return|resolve|finish)\s*(?:\(\s*)?(?:false\b|["']free["']|["']not-held["']|\{\s*held\s*:\s*false\b)/;
const UNAVAILABLE_COND_RE =
  /(?<![!])!(?![!=])|\btypeof\s+[\w$.]+\s*===?\s*["']undefined["']|\btypeof\s+[\w$.]+\s*!==?\s*["']function["']|\b[\w$.]+\s*===?\s*(?:undefined|null)\b/;
const LOCK_FAIL_OPEN_BODY_RE = new RegExp(
  `${UNLOCKED_CALL_RE.source}|${FAIL_OPEN_RETURN_RE.source}`,
);
const LOCK_TERNARY_RE =
  /\b(?:navigator(?:\?)?\.locks|locks(?:\?\.request)?)\b[^?;\n]*\?\s*[^:;\n]*\brequest\b[^:;\n]*:\s*(?:(?:operation|fn|callback|op|task|work|handler)\s*\(|false\b|["']free["']|["']not-held["']|\{\s*held\s*:\s*false\b)/g;
const BROADCAST_TERNARY_RE =
  /(?:typeof\s+BroadcastChannel\s*===?\s*["']undefined["']|!\s*(?:BroadcastChannel|channel)\b|\bchannel\s*===?\s*null\b)[^?;\n]*\?\s*(?:false\b|["']free["']|["']not-held["']|\{\s*held\s*:\s*false\b)|(?:typeof\s+BroadcastChannel\s*!==?\s*["']undefined["']|\bchannel\b)[^?;\n]*\?[^:;\n]*:\s*(?:false\b|["']free["']|["']not-held["']|\{\s*held\s*:\s*false\b)/g;

export function isConcurrencyTargetPath(filePath) {
  const normalized = filePath.replace(/\\/g, "/");
  return (
    /^(apps|packages)\//.test(normalized) &&
    /\.(ts|js|mjs|cjs|svelte)$/.test(normalized) &&
    !/\.(test|spec|mock)\.(ts|js|mjs|cjs)$/.test(normalized) &&
    !/\/(tests|test|__tests__|mocks)\//.test(normalized)
  );
}

/** Replace comments with spaces while preserving line numbers and strings. */
export function stripCommentsPreservingLines(source) {
  const out = [];
  let quote = null;
  let escaped = false;
  let mode = null;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (mode === "line") {
      if (ch === "\n") mode = null;
      out.push(ch === "\n" ? "\n" : " ");
      continue;
    }
    if (mode === "block") {
      if (ch === "*" && next === "/") {
        mode = null;
        out.push("  ");
        i += 1;
      } else {
        out.push(ch === "\n" ? "\n" : " ");
      }
      continue;
    }
    if (quote) {
      out.push(ch);
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "/" && (next === "/" || next === "*")) {
      mode = next === "/" ? "line" : "block";
      out.push("  ");
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") quote = ch;
    out.push(ch);
  }
  return out.join("");
}

function lineAt(source, index) {
  return source.slice(0, index).split("\n").length;
}

function findBalanced(source, openIndex, openChar, closeChar) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
    } else if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function extractIfStatement(source, ifIndex) {
  const openParen = source.indexOf("(", ifIndex);
  if (openParen === -1) return null;
  const closeParen = findBalanced(source, openParen, "(", ")");
  if (closeParen === -1) return null;
  const cond = source.slice(openParen + 1, closeParen);
  let bodyStart = closeParen + 1;
  while (bodyStart < source.length && /\s/.test(source[bodyStart])) {
    bodyStart += 1;
  }
  if (source[bodyStart] === "{") {
    const closeBrace = findBalanced(source, bodyStart, "{", "}");
    if (closeBrace === -1) return null;
    return {
      cond,
      body: source.slice(bodyStart + 1, closeBrace),
      bodyStart: bodyStart + 1,
      endIndex: closeBrace + 1,
    };
  }
  const semi = source.indexOf(";", bodyStart);
  const newline = source.indexOf("\n", bodyStart);
  const endIndex =
    semi !== -1 && (newline === -1 || semi <= newline)
      ? semi + 1
      : newline === -1
        ? source.length
        : newline;
  return { cond, body: source.slice(bodyStart, endIndex), bodyStart, endIndex };
}

function maskNestedBracedBlocks(body) {
  const out = [...body];
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = 0; i < out.length; i += 1) {
    const ch = out[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      if (depth > 0 && ch !== "\n") out[i] = " ";
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      if (depth > 0) out[i] = " ";
    } else if (ch === "{") {
      depth += 1;
      out[i] = " ";
    } else if (ch === "}") {
      out[i] = " ";
      if (depth > 0) depth -= 1;
    } else if (depth > 0 && ch !== "\n") {
      out[i] = " ";
    }
  }
  return out.join("");
}

function collectTryCatchMatches(clean, directTryRe, catchRe) {
  const hits = [];
  for (const match of clean.matchAll(/\btry\s*\{/g)) {
    const openBrace = clean.indexOf("{", match.index);
    const closeBrace = findBalanced(clean, openBrace, "{", "}");
    if (closeBrace === -1) continue;
    const directTryBody = maskNestedBracedBlocks(
      clean.slice(openBrace + 1, closeBrace),
    );
    if (!directTryRe.test(directTryBody)) continue;
    const catchMatch = clean
      .slice(closeBrace + 1)
      .match(/^\s*catch\s*(?:\([^)]*\))?\s*\{/);
    if (!catchMatch) continue;
    const catchOpen = closeBrace + 1 + catchMatch[0].length - 1;
    const catchClose = findBalanced(clean, catchOpen, "{", "}");
    if (catchClose === -1) continue;
    const hit = clean.slice(catchOpen + 1, catchClose).match(catchRe);
    if (hit) hits.push(catchOpen + 1 + hit.index);
  }
  return hits;
}

function checkLocksFailOpen(clean, flaggedMapNames = []) {
  if (!/\bnavigator(?:\?)?\.locks\b|\blocks\s*\.\s*request\b/.test(clean)) {
    return [];
  }
  const problems = [];
  const push = (index, message) =>
    problems.push({
      rule: "locks-fail-open",
      line: lineAt(clean, index),
      message,
    });

  for (const match of clean.matchAll(/\bif\s*\(/g)) {
    const stmt = extractIfStatement(clean, match.index);
    if (!stmt || !/\bnavigator(?:\?)?\.locks\b|\blocks\b/.test(stmt.cond))
      continue;
    if (UNAVAILABLE_COND_RE.test(stmt.cond)) {
      const hit = stmt.body.match(LOCK_FAIL_OPEN_BODY_RE);
      if (hit) {
        push(
          stmt.bodyStart + hit.index,
          "navigator.locks unavailability guard fails open (runs unlocked or reports free). Throw, reject, or use a durable cross-tab lock.",
        );
      }
    } else if (
      /\breturn\b/.test(stmt.body) &&
      /\brequest\b|\bwithWebLock/.test(stmt.body)
    ) {
      const after = clean.slice(stmt.endIndex);
      const nextClose = after.search(/\n\s*\}/);
      const fallthrough = nextClose === -1 ? after : after.slice(0, nextClose);
      const usesMap = flaggedMapNames.some((n) =>
        new RegExp(`\\b${n}\\b`).test(fallthrough),
      );
      const hit = usesMap ? null : fallthrough.match(LOCK_FAIL_OPEN_BODY_RE);
      if (hit) {
        push(
          stmt.endIndex + hit.index,
          "Fallthrough after navigator.locks check fails open. Throw, reject, or use a durable cross-tab lock.",
        );
      }
    }
  }

  for (const match of clean.matchAll(LOCK_TERNARY_RE)) {
    push(
      match.index,
      "Ternary fallback on navigator.locks fails open. Fail closed or use a durable cross-tab lock.",
    );
  }
  for (const idx of collectTryCatchMatches(
    clean,
    /\bnavigator(?:\?)?\.locks\b|\blocks\s*\.\s*request\b/,
    LOCK_FAIL_OPEN_BODY_RE,
  )) {
    push(
      idx,
      "catch block on navigator.locks.request fails open. Propagate the error or use a durable cross-tab lock.",
    );
  }
  for (const match of clean.matchAll(/\.request\s*\(/g)) {
    const closeParen = findBalanced(
      clean,
      match.index + match[0].length - 1,
      "(",
      ")",
    );
    const catchMatch =
      closeParen !== -1 &&
      clean.slice(closeParen + 1).match(/^\s*\.\s*catch\s*\(/);
    if (!catchMatch) continue;
    const catchOpen = closeParen + 1 + catchMatch[0].length - 1;
    const catchClose = findBalanced(clean, catchOpen, "(", ")");
    const hit =
      catchClose !== -1 &&
      clean.slice(catchOpen + 1, catchClose).match(LOCK_FAIL_OPEN_BODY_RE);
    if (hit) {
      push(
        catchOpen + 1 + hit.index,
        ".request().catch() fails open. Propagate the failure instead of running unlocked.",
      );
    }
  }
  return problems;
}

function checkBroadcastFailOpen(clean) {
  if (!/\bBroadcastChannel\b|\bopenChannel\b|\bchannelFactory\b/.test(clean)) {
    return [];
  }
  const problems = [];
  const push = (index, message) =>
    problems.push({
      rule: "broadcast-channel-fail-open",
      line: lineAt(clean, index),
      message,
    });

  for (const match of clean.matchAll(/\bif\s*\(/g)) {
    const stmt = extractIfStatement(clean, match.index);
    if (
      !stmt ||
      !/\bBroadcastChannel\b|\bchannel\b/.test(stmt.cond) ||
      !UNAVAILABLE_COND_RE.test(stmt.cond)
    ) {
      continue;
    }
    const hit = stmt.body.match(FAIL_OPEN_RETURN_RE);
    if (hit) {
      push(
        stmt.bodyStart + hit.index,
        'BroadcastChannel unavailability guard asserts lock freedom (false/"free"/"not-held"). Return "unknown" or throw so callers fail closed.',
      );
    }
  }

  for (const idx of collectTryCatchMatches(
    clean,
    /\bBroadcastChannel\b|\bopenChannel\b|\bchannelFactory\b|\bpostMessage\b/,
    FAIL_OPEN_RETURN_RE,
  )) {
    push(
      idx,
      'BroadcastChannel catch block asserts lock freedom (false/"free"/"not-held"). Return "unknown" or throw.',
    );
  }
  for (const match of clean.matchAll(BROADCAST_TERNARY_RE)) {
    push(
      match.index,
      'BroadcastChannel ternary fallback asserts lock freedom. Return "unknown" or throw.',
    );
  }
  return problems;
}

function checkLockMapFallback(clean) {
  if (!/\bnavigator(?:\?)?\.locks\b|\blocks\s*\.\s*request\b/.test(clean)) {
    return { problems: [], names: [] };
  }
  const problems = [];
  const names = [];
  for (const match of clean.matchAll(
    /\b(?:const|let|var)\s+([\w$]+)\s*=\s*new\s+Map\b([^;\n]*)/g,
  )) {
    const [, name, rest] = match;
    const isNamedFallback =
      /(?:fallback|inMemory)[A-Za-z0-9_$]*Lock|Lock[A-Za-z0-9_$]*(?:Fallback|Map)/i.test(
        name,
      );
    const isPromiseLock =
      /\bPromise\b/.test(rest) && /(?:lock|mutex|queue)/i.test(name);
    if (!isNamedFallback && !isPromiseLock) continue;

    names.push(name);
    const declLine = lineAt(clean, match.index);
    const usageLines = [declLine];
    for (const ref of clean.matchAll(new RegExp(`\\b${name}\\b`, "g"))) {
      const refLine = lineAt(clean, ref.index);
      if (!usageLines.includes(refLine)) usageLines.push(refLine);
    }
    problems.push({
      rule: "lock-map-fallback",
      line: declLine,
      lines: usageLines,
      message: `Module-local Map "${name}" paired with navigator.locks only serializes one tab/context. Fail closed or use a durable cross-tab lock (e.g. withIndexedDbLock).`,
    });
  }
  return { problems, names };
}

function withoutConcurrencyIgnores(problems, rawSource) {
  const lines = rawSource.split("\n");
  return problems.filter((problem) =>
    (problem.lines ?? [problem.line]).every((lineNo) => {
      const here = lines[lineNo - 1] ?? "";
      const above = lines[lineNo - 2] ?? "";
      return !IGNORE_COMMENT_RE.test(here) && !IGNORE_COMMENT_RE.test(above);
    }),
  );
}

export function checkConcurrencySource(source, file) {
  if (!isConcurrencyTargetPath(file)) return [];
  const clean = stripCommentsPreservingLines(source);
  const mapFallback = checkLockMapFallback(clean);
  const problems = [
    ...mapFallback.problems,
    ...checkLocksFailOpen(clean, mapFallback.names),
    ...checkBroadcastFailOpen(clean),
  ];
  return withoutConcurrencyIgnores(problems, source);
}

function runCli(argv) {
  const baseIdx = argv.indexOf("--base");
  const base =
    baseIdx !== -1
      ? argv[baseIdx + 1]
      : execFileSync("git", ["merge-base", "HEAD", "origin/staging"], {
          encoding: "utf8",
        }).trim();
  const diff = execFileSync(
    "git",
    [
      "diff",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      "-U0",
      base,
      "--",
      "apps/**",
      "packages/**",
    ],
    { encoding: "utf8", maxBuffer: 50 * 1024 * 1024 },
  );
  const changed = changedLines(diff);
  const untracked = new Set(
    execFileSync("git", ["ls-files", "--others", "--exclude-standard"], {
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean),
  );
  const filesIdx = argv.indexOf("--files");
  const files =
    filesIdx !== -1 ? argv.slice(filesIdx + 1) : [...changed.keys()];

  let count = 0;
  for (const rawFile of files) {
    const file = normalizeRepoPath(rawFile);
    if (!existsSync(file) || !isConcurrencyTargetPath(file)) continue;
    const isUntracked = untracked.has(file);
    const lines = changed.get(file);
    if (!isUntracked && (!lines || lines.size === 0)) continue;
    const problems = checkConcurrencySource(
      readFileSync(file, "utf8"),
      file,
    ).filter(
      (problem) => isUntracked || problemTouchesChangedLines(problem, lines),
    );
    for (const problem of problems) {
      count += 1;
      console.log(
        `${file}:${problem.line}  [${problem.rule}] ${problem.message}`,
      );
    }
  }
  if (count > 0) {
    console.log(
      `\n✖ ${count} concurrency pattern problem(s). Fail closed, use a durable cross-tab lock, or annotate with "cross-context-fallback-ok: <reason>".`,
    );
    process.exit(1);
  }
  console.log("✅ Concurrency patterns: no problems in changed lines.");
}

if (import.meta.main) {
  runCli(process.argv.slice(2));
}
