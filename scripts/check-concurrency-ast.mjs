// fallow-ignore-file complexity -- AST helper predicates imported by check-concurrency-patterns.mjs and covered by check-concurrency-patterns*.test.ts.
import ts from "typescript";

const IGNORE_DIRECTIVE_RE =
  /\b(?:cross-context-fallback-ok|ui-check-ignore)\s*:\s*(\S+)/;
const UNLOCKED_CALL_NAMES = new Set([
  "operation",
  "fn",
  "callback",
  "op",
  "task",
  "work",
  "handler",
]);
const CHANNEL_FACTORY_NAMES = new Set(["openChannel", "channelFactory"]);
const FAIL_OPEN_LITERALS = new Set(["free", "not-held"]);
const NAMED_FALLBACK_RE =
  /(?:fallback|inMemory)[A-Za-z0-9_$]*Lock|Lock[A-Za-z0-9_$]*(?:Fallback|Map)/i;
const LOCK_NAME_RE = /(?:lock|mutex|queue)/i;
const DURABLE_LOCK_RE = /indexeddb.*lock|durable.*lock/i;
const NAVIGATOR_ROOTS = new Set(["globalThis", "window", "self"]);

export function extractScriptBlocks(source, file) {
  if (!file.endsWith(".svelte")) {
    const isTs = /\.(ts|mts|cts)$/.test(file);
    return [
      {
        code: source,
        lineOffset: 0,
        scriptKind: isTs ? ts.ScriptKind.TS : ts.ScriptKind.JS,
      },
    ];
  }
  const masked = source.replace(/<!--[\s\S]*?-->/g, (m) =>
    m.replace(/[^\n]/g, " "),
  );
  const blocks = [];
  for (const match of masked.matchAll(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
  )) {
    const attrs = match[1] ?? "";
    const contentStart = match.index + match[0].indexOf(">") + 1;
    const lineOffset = masked.slice(0, contentStart).split("\n").length - 1;
    const isTs = /\blang\s*=\s*["']?(?:ts|typescript)["']?/i.test(attrs);
    blocks.push({
      code: match[2],
      lineOffset,
      scriptKind: isTs ? ts.ScriptKind.TS : ts.ScriptKind.JS,
    });
  }
  return blocks;
}

export function unwrapExpr(node) {
  let cur = node;
  while (
    cur &&
    (ts.isParenthesizedExpression(cur) ||
      ts.isAsExpression(cur) ||
      ts.isSatisfiesExpression(cur) ||
      ts.isNonNullExpression(cur) ||
      ts.isTypeAssertionExpression(cur))
  ) {
    cur = cur.expression;
  }
  return cur;
}

function isNavigatorExpr(expr) {
  const u = unwrapExpr(expr);
  if (ts.isIdentifier(u)) return u.text === "navigator";
  if (ts.isPropertyAccessExpression(u) && u.name.text === "navigator") {
    const base = unwrapExpr(u.expression);
    return ts.isIdentifier(base) && NAVIGATOR_ROOTS.has(base.text);
  }
  return false;
}

function isLocksObject(expr) {
  const u = unwrapExpr(expr);
  if (ts.isIdentifier(u)) return u.text === "locks";
  return (
    ts.isPropertyAccessExpression(u) &&
    u.name.text === "locks" &&
    isNavigatorExpr(u.expression)
  );
}

export function isLocksTarget(expr) {
  const u = unwrapExpr(expr);
  if (isLocksObject(u) || isNavigatorExpr(u)) return true;
  return (
    ts.isPropertyAccessExpression(u) &&
    u.name.text === "request" &&
    isLocksObject(u.expression)
  );
}

function isDurableLockCall(node) {
  if (!ts.isCallExpression(node)) return false;
  const callee = unwrapExpr(node.expression);
  return ts.isIdentifier(callee) && DURABLE_LOCK_RE.test(callee.text);
}

export function isLocksRequestCall(node) {
  if (!ts.isCallExpression(node)) return false;
  const callee = unwrapExpr(node.expression);
  if (ts.isIdentifier(callee)) return callee.text === "withWebLock";
  return (
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === "request" &&
    isLocksObject(callee.expression)
  );
}

function isFailOpenValue(expr) {
  const u = unwrapExpr(expr);
  if (!u) return false;
  if (u.kind === ts.SyntaxKind.FalseKeyword) return true;
  if (ts.isStringLiteralLike(u)) return FAIL_OPEN_LITERALS.has(u.text);
  if (ts.isObjectLiteralExpression(u)) {
    return u.properties.some(
      (prop) =>
        ts.isPropertyAssignment(prop) &&
        ((ts.isIdentifier(prop.name) && prop.name.text === "held") ||
          (ts.isStringLiteral(prop.name) && prop.name.text === "held")) &&
        unwrapExpr(prop.initializer).kind === ts.SyntaxKind.FalseKeyword,
    );
  }
  return false;
}

function isChannelFactoryExpr(expr) {
  const u = unwrapExpr(expr);
  if (ts.isNewExpression(u)) {
    const callee = unwrapExpr(u.expression);
    return ts.isIdentifier(callee) && callee.text === "BroadcastChannel";
  }
  if (ts.isCallExpression(u)) {
    const callee = unwrapExpr(u.expression);
    return ts.isIdentifier(callee) && CHANNEL_FACTORY_NAMES.has(callee.text);
  }
  return false;
}

export function collectContext(sourceFile) {
  let hasLocks = false;
  let hasBroadcast = false;
  const channelVars = new Set(["BroadcastChannel", "channel"]);
  const visit = (node) => {
    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === "locks" &&
      isNavigatorExpr(node.expression)
    ) {
      hasLocks = true;
    } else if (isLocksRequestCall(node)) {
      hasLocks = true;
    }
    if (
      ts.isIdentifier(node) &&
      (node.text === "BroadcastChannel" || CHANNEL_FACTORY_NAMES.has(node.text))
    ) {
      hasBroadcast = true;
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      isChannelFactoryExpr(node.initializer)
    ) {
      channelVars.add(node.name.text);
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left) &&
      isChannelFactoryExpr(node.right)
    ) {
      channelVars.add(node.left.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { hasLocks, hasBroadcast, channelVars };
}

export function isBroadcastTarget(expr, channelVars) {
  const u = unwrapExpr(expr);
  return ts.isIdentifier(u) && channelVars.has(u.text);
}

function isUndefinedOrNull(expr) {
  const u = unwrapExpr(expr);
  return (
    u.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isIdentifier(u) && u.text === "undefined")
  );
}

function isTypeofString(expr, expected) {
  const u = unwrapExpr(expr);
  return ts.isStringLiteralLike(u) && u.text === expected;
}

export function evalCond(expr, isTarget) {
  const u = unwrapExpr(expr);
  if (
    ts.isPrefixUnaryExpression(u) &&
    u.operator === ts.SyntaxKind.ExclamationToken
  ) {
    const inner = evalCond(u.operand, isTarget);
    return { unavailable: inner.available, available: inner.unavailable };
  }
  if (ts.isBinaryExpression(u)) {
    const op = u.operatorToken.kind;
    if (
      op === ts.SyntaxKind.BarBarToken ||
      op === ts.SyntaxKind.AmpersandAmpersandToken
    ) {
      const l = evalCond(u.left, isTarget);
      const r = evalCond(u.right, isTarget);
      return {
        unavailable: l.unavailable || r.unavailable,
        available:
          !l.unavailable && !r.unavailable && (l.available || r.available),
      };
    }
    const isEq =
      op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      op === ts.SyntaxKind.EqualsEqualsToken;
    const isNeq =
      op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsToken;
    if (isEq || isNeq) {
      const l = unwrapExpr(u.left);
      const r = unwrapExpr(u.right);
      const typeofVal =
        (ts.isTypeOfExpression(l) && isTarget(l.expression) && r) ||
        (ts.isTypeOfExpression(r) && isTarget(r.expression) && l);
      if (typeofVal && isTypeofString(typeofVal, "undefined")) {
        return { unavailable: isEq, available: isNeq };
      }
      if (typeofVal && isTypeofString(typeofVal, "function")) {
        return { unavailable: isNeq, available: isEq };
      }
      if (
        (isTarget(l) && isUndefinedOrNull(r)) ||
        (isTarget(r) && isUndefinedOrNull(l))
      ) {
        return { unavailable: isEq, available: isNeq };
      }
    }
  }
  if (isTarget(u)) return { unavailable: false, available: true };
  return { unavailable: false, available: false };
}

function isFunctionLike(node) {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node)
  );
}

export function findFailOpenNode(root, { allowUnlockedCall }) {
  let found = null;
  const visit = (node, inNestedFn) => {
    if (found || !node || isDurableLockCall(node)) return;
    if (allowUnlockedCall && ts.isCallExpression(node)) {
      const callee = unwrapExpr(node.expression);
      if (ts.isIdentifier(callee) && UNLOCKED_CALL_NAMES.has(callee.text)) {
        found = node;
        return;
      }
    }
    if (
      !inNestedFn &&
      ts.isReturnStatement(node) &&
      node.expression &&
      isFailOpenValue(node.expression)
    ) {
      found = node;
      return;
    }
    if (ts.isCallExpression(node)) {
      const callee = unwrapExpr(node.expression);
      if (
        ts.isIdentifier(callee) &&
        (callee.text === "resolve" || callee.text === "finish") &&
        node.arguments.length > 0 &&
        isFailOpenValue(node.arguments[0])
      ) {
        found = node;
        return;
      }
    }
    const nextInNested = inNestedFn || isFunctionLike(node);
    ts.forEachChild(node, (child) => visit(child, nextInNested));
  };
  visit(root, false);
  return found;
}

export function findExprFailOpen(expr, allowUnlockedCall) {
  const u = unwrapExpr(expr);
  if (isFailOpenValue(u)) return u;
  return findFailOpenNode(u, { allowUnlockedCall });
}

export function alwaysTerminatesWithReturn(stmt) {
  if (!stmt) return false;
  if (ts.isReturnStatement(stmt)) return true;
  if (ts.isBlock(stmt)) {
    return stmt.statements.some((s) => alwaysTerminatesWithReturn(s));
  }
  return false;
}

export function containsLocksRef(root) {
  let found = false;
  const visit = (node) => {
    if (found || isFunctionLike(node)) return;
    if (isLocksTarget(node) || isLocksRequestCall(node)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(root, visit);
  return found;
}

export function containsBroadcastRef(root, channelVars) {
  let found = false;
  const visit = (node) => {
    if (found || isFunctionLike(node)) return;
    if (isChannelFactoryExpr(node)) {
      found = true;
      return;
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === "postMessage" &&
      isBroadcastTarget(node.expression, channelVars)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(root, visit);
  return found;
}

export function nodeReferencesAnyName(root, nameSet) {
  if (nameSet.size === 0) return false;
  let found = false;
  const visit = (node) => {
    if (found) return;
    if (
      (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) &&
      nameSet.has(node.text)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

function hasPromiseType(typeNode, typeArgs) {
  const check = (node) => {
    let found = false;
    const walk = (n) => {
      if (found || !n) return;
      if (ts.isIdentifier(n) && n.text === "Promise") {
        found = true;
        return;
      }
      ts.forEachChild(n, walk);
    };
    walk(node);
    return found;
  };
  return Boolean(
    (typeNode && check(typeNode)) || (typeArgs && typeArgs.some(check)),
  );
}

export function collectMapFallbackFindings(sourceFile, lineOf, hasLocks) {
  if (!hasLocks) return { problems: [], names: new Set() };
  const problems = [];
  const names = new Set();

  const visit = (node) => {
    const isVar = ts.isVariableDeclaration(node);
    const isProp = ts.isPropertyDeclaration(node);
    if ((isVar || isProp) && node.initializer) {
      const init = unwrapExpr(node.initializer);
      const isNewMap =
        ts.isNewExpression(init) &&
        ts.isIdentifier(unwrapExpr(init.expression)) &&
        unwrapExpr(init.expression).text === "Map";
      const hasName =
        ts.isIdentifier(node.name) || ts.isPrivateIdentifier(node.name);
      if (isNewMap && hasName) {
        const name = node.name.text;
        const cleanName = name.replace(/^#/, "");
        const isNamed = NAMED_FALLBACK_RE.test(cleanName);
        const isPromiseLock =
          hasPromiseType(node.type, init.typeArguments) &&
          LOCK_NAME_RE.test(cleanName);
        if (isNamed || isPromiseLock) {
          names.add(name);
          const declLine = lineOf(node);
          const lines = new Set([declLine]);
          const collectRefs = (n) => {
            if (isProp) {
              if (
                ts.isPropertyAccessExpression(n) &&
                n.expression.kind === ts.SyntaxKind.ThisKeyword &&
                (ts.isIdentifier(n.name) || ts.isPrivateIdentifier(n.name)) &&
                n.name.text === name
              ) {
                lines.add(lineOf(n));
              }
            } else if (
              ts.isIdentifier(n) &&
              n.text === name &&
              n !== node.name &&
              !(
                (ts.isPropertyAccessExpression(n.parent) &&
                  n.parent.name === n) ||
                (ts.isPropertyAssignment(n.parent) && n.parent.name === n)
              )
            ) {
              lines.add(lineOf(n));
            }
            ts.forEachChild(n, collectRefs);
          };
          collectRefs(isProp ? node.parent : sourceFile);
          problems.push({
            rule: "lock-map-fallback",
            line: declLine,
            lines: [...lines].sort((a, b) => a - b),
            message: `Module-local Map "${name}" paired with navigator.locks only serializes one tab/context. Fail closed or use a durable cross-tab lock (e.g. withIndexedDbLock).`,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { problems, names };
}

export function collectValidIgnoreLines(sourceFile, lineOffset) {
  const text = sourceFile.text;
  const seen = new Set();
  const ignoredLines = new Set();
  const checkRanges = (ranges) => {
    if (!ranges) return;
    for (const r of ranges) {
      if (seen.has(r.pos)) continue;
      seen.add(r.pos);
      const raw = text.slice(r.pos, r.end);
      const body = raw.startsWith("/*")
        ? raw.slice(2, raw.endsWith("*/") ? -2 : undefined)
        : raw.replace(/^\/\/+/, "");
      if (!IGNORE_DIRECTIVE_RE.test(body)) continue;
      const start =
        lineOffset + sourceFile.getLineAndCharacterOfPosition(r.pos).line + 1;
      const end =
        lineOffset + sourceFile.getLineAndCharacterOfPosition(r.end).line + 1;
      for (let ln = start; ln <= end + 1; ln += 1) ignoredLines.add(ln);
    }
  };
  const visit = (node) => {
    checkRanges(ts.getLeadingCommentRanges(text, node.pos));
    checkRanges(ts.getTrailingCommentRanges(text, node.end));
    for (const child of node.getChildren(sourceFile)) visit(child);
  };
  visit(sourceFile);
  return ignoredLines;
}
