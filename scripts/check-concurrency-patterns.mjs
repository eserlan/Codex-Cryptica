#!/usr/bin/env bun
// fallow-ignore-file complexity -- scripts/ are fallow entry points; every rule and bypass is covered by check-concurrency-patterns*.test.ts.
/**
 * Diff-scoped AST concurrency checks for cross-context coordination
 * (navigator.locks and BroadcastChannel) using the TypeScript parser.
 * Annotate reviewed single-tab cases with:
 *   // cross-context-fallback-ok: <non-empty reason>
 *   // ui-check-ignore: <non-empty reason>
 *
 * Usage: bun scripts/check-concurrency-patterns.mjs [--base <ref>] [--head <ref>] [--files a b ...]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import ts from "typescript";
import {
  alwaysTerminatesWithReturn,
  collectContext,
  collectMapFallbackFindings,
  collectValidIgnoreLines,
  containsBroadcastRef,
  containsLocksRef,
  evalCond,
  extractScriptBlocks,
  findExprFailOpen,
  findFailOpenNode,
  isBroadcastTarget,
  isLocksRequestCall,
  isLocksTarget,
  isNavigatorExpr,
  nodeReferencesAnyName,
  unwrapExpr,
} from "./check-concurrency-ast.mjs";
import {
  changedLines,
  normalizeRepoPath,
  problemTouchesChangedLines,
} from "./check-ui-patterns.mjs";

export function isConcurrencyTargetPath(filePath) {
  const normalized = filePath.replace(/\\/g, "/");
  return (
    /^(apps|packages)\//.test(normalized) &&
    /\.(ts|js|mjs|cjs|svelte)$/.test(normalized) &&
    !/\.(test|spec|mock)\.(ts|js|mjs|cjs)$/.test(normalized) &&
    !/\/(tests|test|__tests__|mocks)\//.test(normalized)
  );
}

function analyzeSourceFile(sourceFile, lineOffset) {
  const lineOf = (node) =>
    lineOffset +
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line +
    1;
  const { hasLocks, hasBroadcast, channelVars } = collectContext(sourceFile);
  const mapFallback = collectMapFallbackFindings(sourceFile, lineOf, hasLocks);
  const problems = [...mapFallback.problems];
  const push = (node, rule, message) =>
    problems.push({ rule, line: lineOf(node), message });
  const isBc = (expr) => isBroadcastTarget(expr, channelVars);

  const isLocksOrNav = (expr) => isLocksTarget(expr) || isNavigatorExpr(expr);

  const checkIfStatement = (stmt, rest) => {
    if (hasLocks) {
      const hasSiblingLocks =
        containsLocksRef(stmt.expression) ||
        containsLocksRef(stmt.thenStatement) ||
        (stmt.elseStatement && containsLocksRef(stmt.elseStatement)) ||
        rest.some(containsLocksRef);
      const cond = evalCond(
        stmt.expression,
        hasSiblingLocks ? isLocksOrNav : isLocksTarget,
      );
      if (cond.unavailable) {
        const hit = findFailOpenNode(stmt.thenStatement, {
          allowUnlockedCall: true,
        });
        if (hit) {
          push(
            hit,
            "locks-fail-open",
            "navigator.locks unavailability guard fails open (runs unlocked or reports free). Throw, reject, or use a durable cross-tab lock.",
          );
        }
      } else if (cond.available && containsLocksRef(stmt.thenStatement)) {
        const targets = stmt.elseStatement
          ? [stmt.elseStatement]
          : alwaysTerminatesWithReturn(stmt.thenStatement)
            ? rest
            : [];
        if (
          targets.length > 0 &&
          !targets.some((s) => nodeReferencesAnyName(s, mapFallback.names))
        ) {
          for (const t of targets) {
            const hit = findFailOpenNode(t, { allowUnlockedCall: true });
            if (hit) {
              push(
                hit,
                "locks-fail-open",
                "Fallthrough after navigator.locks check fails open. Throw, reject, or use a durable cross-tab lock.",
              );
              break;
            }
          }
        }
      }
    }
    if (hasBroadcast) {
      const cond = evalCond(stmt.expression, isBc);
      if (cond.unavailable) {
        const hit = findFailOpenNode(stmt.thenStatement, {
          allowUnlockedCall: false,
        });
        if (hit) {
          push(
            hit,
            "broadcast-channel-fail-open",
            'BroadcastChannel unavailability guard asserts lock freedom (false/"free"/"not-held"). Return "unknown" or throw so callers fail closed.',
          );
        }
      } else if (cond.available) {
        const targets = stmt.elseStatement
          ? [stmt.elseStatement]
          : alwaysTerminatesWithReturn(stmt.thenStatement)
            ? rest
            : [];
        for (const t of targets) {
          const hit = findFailOpenNode(t, { allowUnlockedCall: false });
          if (hit) {
            push(
              hit,
              "broadcast-channel-fail-open",
              'Fallthrough after BroadcastChannel check asserts lock freedom (false/"free"/"not-held"). Return "unknown" or throw.',
            );
            break;
          }
        }
      }
    }
    if (stmt.elseStatement && ts.isIfStatement(stmt.elseStatement)) {
      checkIfStatement(stmt.elseStatement, rest);
    }
  };

  const checkStatementList = (stmts) => {
    for (let i = 0; i < stmts.length; i += 1) {
      if (ts.isIfStatement(stmts[i])) {
        checkIfStatement(stmts[i], stmts.slice(i + 1));
      }
    }
  };

  const visit = (node) => {
    if (
      ts.isBlock(node) ||
      ts.isSourceFile(node) ||
      ts.isCaseClause(node) ||
      ts.isDefaultClause(node)
    ) {
      checkStatementList(node.statements);
    }
    if (ts.isConditionalExpression(node)) {
      if (hasLocks) {
        const hasBranchLocks =
          containsLocksRef(node.whenTrue) || containsLocksRef(node.whenFalse);
        const cond = evalCond(
          node.condition,
          hasBranchLocks ? isLocksOrNav : isLocksTarget,
        );
        const failNode =
          cond.available && containsLocksRef(node.whenTrue)
            ? findExprFailOpen(node.whenFalse, true)
            : cond.unavailable && containsLocksRef(node.whenFalse)
              ? findExprFailOpen(node.whenTrue, true)
              : null;
        if (failNode) {
          push(
            failNode,
            "locks-fail-open",
            "Ternary fallback on navigator.locks fails open. Fail closed or use a durable cross-tab lock.",
          );
        }
      }
      if (hasBroadcast) {
        const cond = evalCond(node.condition, isBc);
        const failNode = cond.unavailable
          ? findExprFailOpen(node.whenTrue, false)
          : cond.available
            ? findExprFailOpen(node.whenFalse, false)
            : null;
        if (failNode) {
          push(
            failNode,
            "broadcast-channel-fail-open",
            'BroadcastChannel ternary fallback asserts lock freedom. Return "unknown" or throw.',
          );
        }
      }
    }
    if (ts.isTryStatement(node) && node.catchClause) {
      if (hasLocks && containsLocksRef(node.tryBlock)) {
        const hit = findFailOpenNode(node.catchClause.block, {
          allowUnlockedCall: true,
        });
        if (hit) {
          push(
            hit,
            "locks-fail-open",
            "catch block on navigator.locks.request fails open. Propagate the error or use a durable cross-tab lock.",
          );
        }
      }
      if (hasBroadcast && containsBroadcastRef(node.tryBlock, channelVars)) {
        const hit = findFailOpenNode(node.catchClause.block, {
          allowUnlockedCall: false,
        });
        if (hit) {
          push(
            hit,
            "broadcast-channel-fail-open",
            'BroadcastChannel catch block asserts lock freedom (false/"free"/"not-held"). Return "unknown" or throw.',
          );
        }
      }
    }
    if (
      hasLocks &&
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "catch" &&
      isLocksRequestCall(unwrapExpr(node.expression.expression))
    ) {
      for (const arg of node.arguments) {
        const hit = findExprFailOpen(
          ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)
            ? arg.body
            : arg,
          true,
        );
        if (hit) {
          push(
            hit,
            "locks-fail-open",
            ".request().catch() fails open. Propagate the failure instead of running unlocked.",
          );
          break;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  const ignoredLines = collectValidIgnoreLines(sourceFile, lineOffset);
  return problems.filter(
    (p) => !(p.lines ?? [p.line]).some((ln) => ignoredLines.has(ln)),
  );
}

export function checkConcurrencySource(source, file) {
  if (!isConcurrencyTargetPath(file)) return [];
  const problems = [];
  for (const block of extractScriptBlocks(source, file)) {
    const sf = ts.createSourceFile(
      file,
      block.code,
      ts.ScriptTarget.Latest,
      true,
      block.scriptKind,
    );
    problems.push(...analyzeSourceFile(sf, block.lineOffset));
  }
  return problems;
}

function resolveDefaultBase(cwd = process.cwd()) {
  const attempts = [
    ["merge-base", "HEAD", "origin/staging"],
    ["merge-base", "HEAD", "staging"],
    ["rev-parse", "HEAD~1"],
    ["rev-parse", "HEAD"],
  ];
  for (const args of attempts) {
    try {
      const out = execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (out) return out;
    } catch {
      // Try next fallback
    }
  }
  throw new Error("Unable to resolve default git base ref.");
}

function parseCliArgs(argv) {
  let base;
  let head = "HEAD";
  let files;
  const seen = new Set();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--base" || arg === "--head") {
      if (seen.has(arg)) throw new Error(`Duplicate flag: ${arg}`);
      const value = argv[i + 1];
      if (!value || value.trim() === "" || value.startsWith("-")) {
        throw new Error(`Flag ${arg} requires a non-flag value.`);
      }
      seen.add(arg);
      if (arg === "--base") base = value;
      else head = value;
      i += 1;
    } else if (arg === "--files") {
      if (seen.has(arg)) throw new Error("Duplicate flag: --files");
      seen.add(arg);
      files = [];
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
        files.push(argv[i + 1]);
        i += 1;
      }
      if (files.length === 0) {
        throw new Error("Flag --files requires at least one file path.");
      }
    } else {
      throw new Error(`Unknown or unexpected argument: ${arg}`);
    }
  }
  return { base, head, files };
}

function readDiffMap(diffRange) {
  const diff = execFileSync(
    "git",
    [
      "diff",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      "-U0",
      ...diffRange,
      "--",
      "apps/**",
      "packages/**",
    ],
    { encoding: "utf8", maxBuffer: 50 * 1024 * 1024 },
  );
  return changedLines(diff);
}

function listUntrackedFiles() {
  return new Set(
    execFileSync("git", ["ls-files", "--others", "--exclude-standard"], {
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean),
  );
}

function runCli(argv) {
  const { base: explicitBase, head, files: cliFiles } = parseCliArgs(argv);
  const base = explicitBase ?? resolveDefaultBase();
  const changed = readDiffMap(head !== "HEAD" ? [`${base}...${head}`] : [base]);
  const untracked = listUntrackedFiles();
  const files = cliFiles ?? [...changed.keys()];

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
  try {
    runCli(process.argv.slice(2));
  } catch (err) {
    console.error(`❌ ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
