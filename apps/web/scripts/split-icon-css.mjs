import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const APP_ONLY_ICON_PLACEHOLDER_MARKER = "/*! codex-app-icons */";

const ICON_TOKEN_RE = /icon-\[([a-z0-9-]+--[a-z0-9-]+)\]/g;
const PURE_ICON_SELECTOR_RE = /^\.icon-\\\[([a-z0-9-]+--[a-z0-9-]+)\\\]$/;
const SOURCE_FILE_RE = /\.(svelte|ts|js)$/;
const TEST_FILE_RE = /\.(test|spec)\.(ts|js)$/;
const IGNORED_DIRS = new Set([
  "node_modules",
  "tests",
  "test-utils",
  "__tests__",
]);

function scanQuotedSegment(source, startIndex) {
  const quote = source[startIndex];
  let i = startIndex + 1;
  while (i < source.length) {
    if (source[i] === "\\" && i + 1 < source.length) {
      i += 2;
      continue;
    }
    if (source[i] === quote) {
      return i + 1;
    }
    i += 1;
  }
  return source.length;
}

function scanCommentSegment(source, startIndex) {
  const isLine = source[startIndex + 1] === "/";
  let i = startIndex + 2;
  if (isLine) {
    while (i < source.length && source[i] !== "\n") i += 1;
    return { end: i, text: "" };
  }
  let newlines = "";
  while (i < source.length) {
    if (source[i] === "*" && source[i + 1] === "/") {
      return { end: i + 2, text: newlines };
    }
    if (source[i] === "\n") newlines += "\n";
    i += 1;
  }
  return { end: source.length, text: newlines };
}

/**
 * Strips JS/TS `//` and `/* * /` comments while keeping string and template
 * literals intact so URLs or examples inside quotes are never altered.
 */
function stripJsComments(source) {
  let out = "";
  let i = 0;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === "/" && (next === "/" || next === "*")) {
      const comment = scanCommentSegment(source, i);
      out += comment.text;
      i = comment.end;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const end = scanQuotedSegment(source, i);
      out += source.slice(i, end);
      i = end;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function extractSvelteScripts(source) {
  const blocks = [];
  for (const match of source.matchAll(
    /<script\b[^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    blocks.push(match[1]);
  }
  return blocks.join("\n");
}

/**
 * Extracts runtime static imports, `export ... from` re-exports, dynamic
 * `import("...")` specifiers, and `import.meta.glob(...)` patterns.
 */
export function extractRuntimeImportSpecifiers(
  source,
  { isSvelte = false } = {},
) {
  const code = stripJsComments(
    isSvelte ? extractSvelteScripts(source) : source,
  );
  const specifiers = [];
  const seen = new Set();

  const add = (spec) => {
    if (spec && !seen.has(spec)) {
      seen.add(spec);
      specifiers.push(spec);
    }
  };

  for (const match of code.matchAll(
    /(?:^|[;\n}])\s*(?:import|export)\s+(?!type\b)(?:[\w$*\s,]+\s*,\s*)?\{[^}]*\}\s*from\s+["']([^"']+)["']/g,
  )) {
    add(match[1]);
  }

  for (const match of code.matchAll(
    /(?:^|[;\n}])\s*(?:import|export)\s+(?!type\b)(?:\*\s*(?:as\s+[\w$]+)?|[\w$]+)\s+from\s+["']([^"']+)["']/g,
  )) {
    add(match[1]);
  }

  for (const match of code.matchAll(
    /(?:^|[;\n}])\s*import\s+["']([^"']+)["']/g,
  )) {
    add(match[1]);
  }

  for (const match of code.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) {
    add(match[1]);
  }

  for (const globCall of code.matchAll(
    /import\.meta\.glob(?:<[^>]*>)?\(\s*(\[[\s\S]*?\]|["'][^"']+["'])/g,
  )) {
    for (const patternMatch of globCall[1].matchAll(/["']([^"']+)["']/g)) {
      const pattern = patternMatch[1];
      if (!pattern.startsWith("!")) {
        add(`glob:${pattern}`);
      }
    }
  }

  return specifiers;
}

function resolveCandidateFile(base) {
  const candidates = [base];
  if (base.endsWith(".js")) {
    const stem = base.slice(0, -3);
    candidates.push(`${stem}.ts`, `${stem}.svelte.ts`, `${stem}.svelte.js`);
  } else {
    for (const ext of [
      ".ts",
      ".js",
      ".svelte",
      ".svelte.ts",
      ".svelte.js",
      ".json",
    ]) {
      candidates.push(`${base}${ext}`);
    }
    for (const indexName of ["index.ts", "index.js", "index.svelte"]) {
      candidates.push(join(base, indexName));
    }
  }
  return (
    candidates.find(
      (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
    ) ?? null
  );
}

function expandSimpleGlob(pattern, fromFile) {
  const match = /^\.\.?\/(?:(.+)\/)?\*(\.[a-z0-9]+)$/i.exec(pattern);
  if (!match) return [];
  const prefix = pattern.startsWith("../") ? ".." : ".";
  const dir = dirname(fromFile);
  const targetDir = match[1]
    ? resolve(dir, prefix, match[1])
    : resolve(dir, prefix);
  const ext = match[2];
  if (!existsSync(targetDir)) return [];
  return readdirSync(targetDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith(ext) &&
        !TEST_FILE_RE.test(entry.name),
    )
    .map((entry) => join(targetDir, entry.name));
}

function resolveAliasBase(specifier, fromFile, srcDir) {
  if (specifier.startsWith("#lib/") || specifier.startsWith("$lib/")) {
    return resolve(srcDir, "lib", specifier.slice(5));
  }
  if (specifier === "#lib" || specifier === "$lib") {
    return resolve(srcDir, "lib/index.js");
  }
  if (specifier === "#answers-pages") {
    return resolve(srcDir, "lib/content/answers/discover-pages.vite.ts");
  }
  if (specifier === "#answers-metadata") {
    return resolve(srcDir, "lib/content/answers/discover-metadata.vite.ts");
  }
  if (specifier.startsWith(".")) {
    return resolve(dirname(fromFile), specifier);
  }
  return null;
}

function resolveAppImportTargets(specifier, fromFile, srcDir) {
  if (specifier.startsWith("glob:")) {
    return expandSimpleGlob(specifier.slice(5), fromFile);
  }
  const base = resolveAliasBase(specifier, fromFile, srcDir);
  if (!base) return [];
  const resolved = resolveCandidateFile(base);
  return resolved ? [resolved] : [];
}

function isProductionSourceName(name) {
  return SOURCE_FILE_RE.test(name) && !TEST_FILE_RE.test(name);
}

function walkSourceFiles(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) {
        files.push(...walkSourceFiles(full));
      }
    } else if (isProductionSourceName(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

function buildMarketingSeedFiles(appDir, extraSeedFiles) {
  const srcDir = resolve(appDir, "src");
  return [
    resolve(srcDir, "routes/+layout.svelte"),
    resolve(srcDir, "routes/+error.svelte"),
    ...walkSourceFiles(resolve(srcDir, "routes/(marketing)")),
    ...walkSourceFiles(resolve(srcDir, "routes/admin")),
    ...walkSourceFiles(resolve(srcDir, "routes/cif")),
    ...walkSourceFiles(resolve(srcDir, "routes/test")),
    resolve(srcDir, "lib/components/layout/NotificationToast.svelte"),
    resolve(srcDir, "lib/components/feedback/FeedbackHost.svelte"),
    resolve(srcDir, "lib/components/feedback/FeedbackDialog.svelte"),
    ...extraSeedFiles.map((file) => resolve(appDir, file)),
  ];
}

function enqueueUnseenTargets(filePath, content, srcDir, files, queue) {
  const specs = extractRuntimeImportSpecifiers(content, {
    isSvelte: filePath.endsWith(".svelte"),
  });
  for (const spec of specs) {
    for (const target of resolveAppImportTargets(spec, filePath, srcDir)) {
      if (!files.has(target)) {
        queue.push(target);
      }
    }
  }
}

/**
 * Collects all `icon-[set--name]` identifiers reachable from root shell,
 * `(marketing)` routes, non-app route groups (`admin`, `cif`, `test`), and
 * shared feedback/toast hosts.
 */
export function collectMarketingClosureIcons({
  appDir,
  extraSeedFiles = [],
  extraIcons = [],
}) {
  const srcDir = resolve(appDir, "src");
  const files = new Set();
  const icons = new Set(extraIcons);
  const queue = buildMarketingSeedFiles(appDir, extraSeedFiles);

  while (queue.length > 0) {
    const filePath = queue.pop();
    if (!filePath || files.has(filePath) || !existsSync(filePath)) continue;
    files.add(filePath);

    const content = readFileSync(filePath, "utf8");
    for (const match of content.matchAll(ICON_TOKEN_RE)) {
      icons.add(match[1]);
    }
    if (!filePath.endsWith(".json") && !filePath.endsWith(".md")) {
      enqueueUnseenTargets(filePath, content, srcDir, files, queue);
    }
  }

  return { icons, files };
}

function skipCssComment(css, startIndex) {
  const closeIndex = css.indexOf("*/", startIndex + 2);
  if (closeIndex === -1) {
    throw new Error("Malformed CSS: unclosed comment");
  }
  return closeIndex + 2;
}

function skipCssString(css, startIndex) {
  const quote = css[startIndex];
  let i = startIndex + 1;
  while (i < css.length) {
    if (css[i] === "\\") {
      if (i + 1 >= css.length) {
        throw new Error("Malformed CSS: trailing backslash escape");
      }
      i += 2;
      continue;
    }
    if (css[i] === quote) {
      return i + 1;
    }
    i += 1;
  }
  throw new Error("Malformed CSS: unclosed string literal");
}

function skipCssTrivia(css, index) {
  const ch = css[index];
  if (ch === "/" && css[index + 1] === "*") {
    return skipCssComment(css, index);
  }
  if (ch === "\\") {
    if (index + 1 >= css.length) {
      throw new Error("Malformed CSS: trailing backslash escape");
    }
    return index + 2;
  }
  if (ch === '"' || ch === "'") {
    return skipCssString(css, index);
  }
  return -1;
}

/**
 * Walks CSS tokens cleanly while skipping comments, quoted strings, and
 * backslash escapes, invoking `onToken(ch, index, depth)` for `{`, `}`, `;`.
 */
function walkCssStructure(css, onToken) {
  let i = 0;
  let depth = 0;

  while (i < css.length) {
    const nextIndex = skipCssTrivia(css, i);
    if (nextIndex !== -1) {
      i = nextIndex;
      continue;
    }

    const ch = css[i];
    if (ch === "{") {
      onToken("{", i, depth);
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth < 0) {
        throw new Error(
          `Malformed CSS: unexpected closing brace at index ${i}`,
        );
      }
      onToken("}", i, depth);
    } else if (ch === ";") {
      onToken(";", i, depth);
    }
    i += 1;
  }

  if (depth !== 0) {
    throw new Error(
      `Malformed CSS: unbalanced braces (${depth} unclosed opening brace(s))`,
    );
  }
}

function findUtilitiesLayerBlocks(css) {
  const blocks = [];
  let topStart = 0;
  let activeLayerStart = -1;
  let activeLayerContentStart = -1;

  walkCssStructure(css, (ch, index, depth) => {
    if (ch === "{" && depth === 0) {
      const header = css.slice(topStart, index).trim();
      if (/^@layer\s+utilities$/.test(header)) {
        activeLayerStart = topStart;
        activeLayerContentStart = index + 1;
      }
      return;
    }
    if (ch === "}" && depth === 0) {
      if (activeLayerStart !== -1) {
        blocks.push({
          start: activeLayerStart,
          contentStart: activeLayerContentStart,
          contentEnd: index,
          end: index + 1,
        });
        activeLayerStart = -1;
        activeLayerContentStart = -1;
      }
      topStart = index + 1;
      return;
    }
    if (ch === ";" && depth === 0) {
      topStart = index + 1;
    }
  });

  return blocks;
}

function splitDirectLayerStatements(body) {
  const statements = [];
  let stmtStart = 0;
  let firstOpenBrace = -1;

  walkCssStructure(body, (ch, index, depth) => {
    if (ch === "{" && depth === 0) {
      firstOpenBrace = index;
    } else if (ch === "}" && depth === 0) {
      statements.push({
        raw: body.slice(stmtStart, index + 1),
        header: body.slice(stmtStart, firstOpenBrace),
      });
      stmtStart = index + 1;
      firstOpenBrace = -1;
    } else if (ch === ";" && depth === 0) {
      statements.push({
        raw: body.slice(stmtStart, index + 1),
        header: null,
      });
      stmtStart = index + 1;
    }
  });

  if (stmtStart < body.length) {
    statements.push({
      raw: body.slice(stmtStart),
      header: null,
    });
  }

  return statements;
}

function classifyRuleSelector(header, marketingIcons) {
  const trimmed = header.trim();
  if (!trimmed.includes("icon-[") && !trimmed.includes("icon-\\[")) {
    return { kind: "non-icon" };
  }
  if (trimmed.startsWith("@")) {
    return {
      kind: "unclassified",
      reason: `Keeping at-rule containing icon selector in shared CSS: ${trimmed.slice(0, 80)}`,
    };
  }

  const parts = trimmed.split(",").map((part) => part.trim());
  const iconNames = [];
  for (const part of parts) {
    const match = PURE_ICON_SELECTOR_RE.exec(part);
    if (!match) {
      return {
        kind: "unclassified",
        reason: `Keeping non-standard icon selector in shared CSS: ${trimmed.slice(0, 80)}`,
      };
    }
    iconNames.push(match[1]);
  }

  return iconNames.some((name) => marketingIcons.has(name))
    ? { kind: "shared" }
    : { kind: "app-only" };
}

function partitionLayerBody(body, marketingIcons, movedRules, warnings) {
  let kept = "";
  let keptCount = 0;
  let movedCount = 0;

  for (const stmt of splitDirectLayerStatements(body)) {
    if (stmt.header === null) {
      kept += stmt.raw;
      continue;
    }
    const classification = classifyRuleSelector(stmt.header, marketingIcons);
    if (classification.kind === "app-only") {
      movedRules.push(stmt.raw);
      movedCount += 1;
      continue;
    }
    if (classification.kind === "shared") keptCount += 1;
    else if (classification.kind === "unclassified") {
      warnings.push(classification.reason);
    }
    kept += stmt.raw;
  }

  return { kept, keptCount, movedCount };
}

/**
 * Partitions pure `.icon-[...]` rules inside `@layer utilities` into shared
 * marketing CSS and app-only icon CSS without duplicating utilities or breaking
 * comma-merged alias selectors.
 */
export function splitIconCss({ css, marketingIcons }) {
  if (typeof css !== "string" || css.trim().length === 0) {
    throw new Error("Malformed CSS: cannot split empty CSS input");
  }
  if (!(marketingIcons instanceof Set)) {
    throw new TypeError("marketingIcons must be a Set<string>");
  }

  const layerBlocks = findUtilitiesLayerBlocks(css);
  const warnings = [];
  const movedRules = [];
  let keptCount = 0;
  let movedCount = 0;
  let cursor = 0;
  let sharedCss = "";

  for (const block of layerBlocks) {
    sharedCss += css.slice(cursor, block.contentStart);
    const body = css.slice(block.contentStart, block.contentEnd);
    const result = partitionLayerBody(
      body,
      marketingIcons,
      movedRules,
      warnings,
    );
    sharedCss += result.kept;
    sharedCss += "}";
    keptCount += result.keptCount;
    movedCount += result.movedCount;
    cursor = block.end;
  }

  sharedCss += css.slice(cursor);

  return {
    sharedCss,
    appIconsCss:
      movedRules.length > 0 ? `@layer utilities{${movedRules.join("")}}` : "",
    movedCount,
    keptCount,
    warnings,
  };
}
