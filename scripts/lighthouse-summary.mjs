/**
 * Lighthouse Core Web Vitals summary and budget evaluator (#6509).
 *
 * Parses Lighthouse JSON reports (LHR), evaluates Core Web Vitals against
 * `apps/web/tests/performance/budgets/lighthouse.v1.json`, appends a Markdown
 * comparison table to `$GITHUB_STEP_SUMMARY` (or `stdout`), and exits 0 in
 * report-only mode unless `--enforce` is passed or a report is missing/malformed.
 */

import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const DEFAULT_BUDGET_PATH =
  "apps/web/tests/performance/budgets/lighthouse.v1.json";

const MAX_MANIFEST_ROUTES = 50;

const THRESHOLD_RULES = {
  performanceScoreMin: { min: 0, max: 1, exclusiveMin: true },
  lcpMsMax: { min: 0, max: Infinity, exclusiveMin: true },
  clsMax: { min: 0, max: Infinity, exclusiveMin: false },
  tbtMsMax: { min: 0, max: Infinity, exclusiveMin: false },
  fcpMsMax: { min: 0, max: Infinity, exclusiveMin: true },
};

const VALUE_FLAG_KEYS = {
  "--results-dir": "resultsDir",
  "--budget": "budgetPath",
  "--base-url": "baseUrl",
};

const CORE_AUDIT_FIELDS = [
  ["lcpMs", "largest-contentful-paint"],
  ["cls", "cumulative-layout-shift"],
  ["tbtMs", "total-blocking-time"],
  ["fcpMs", "first-contentful-paint"],
];

const METRIC_SPECS = [
  {
    metric: "Perf",
    unit: "",
    test: (r, t) => r.performanceScore >= t.performanceScoreMin,
    observed: (r) => Math.round(r.performanceScore * 100),
    limit: (t) => Math.round(t.performanceScoreMin * 100),
  },
  {
    metric: "LCP",
    unit: "ms",
    test: (r, t) => r.lcpMs <= t.lcpMsMax,
    observed: (r) => Math.round(r.lcpMs),
    limit: (t) => t.lcpMsMax,
  },
  {
    metric: "CLS",
    unit: "",
    test: (r, t) => r.cls <= t.clsMax,
    observed: (r) => Number(r.cls.toFixed(3)),
    limit: (t) => t.clsMax,
  },
  {
    metric: "TBT",
    unit: "ms",
    test: (r, t) => r.tbtMs <= t.tbtMsMax,
    observed: (r) => Math.round(r.tbtMs),
    limit: (t) => t.tbtMsMax,
  },
  {
    metric: "FCP",
    unit: "ms",
    test: (r, t) => r.fcpMs <= t.fcpMsMax,
    observed: (r) => Math.round(r.fcpMs),
    limit: (t) => t.fcpMsMax,
  },
];

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertFiniteRange(value, label, { min, max, exclusiveMin }) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Invalid ${label}: expected finite number.`);
  }
  if (exclusiveMin ? value <= min : value < min) {
    const op = exclusiveMin ? `> ${min}` : `>= ${min}`;
    throw new Error(`Invalid ${label}: expected ${op}, got ${value}.`);
  }
  if (value > max) {
    throw new Error(`Invalid ${label}: expected <= ${max}, got ${value}.`);
  }
}

function validateThresholdsObject(thresholds, prefix, requireAll) {
  if (!isPlainObject(thresholds)) {
    throw new Error(`Invalid ${prefix}: expected a plain object.`);
  }
  for (const key of Object.keys(thresholds)) {
    if (!(key in THRESHOLD_RULES)) {
      throw new Error(`Unsupported threshold key "${key}" in ${prefix}.`);
    }
  }
  for (const [key, bounds] of Object.entries(THRESHOLD_RULES)) {
    if (key in thresholds) {
      assertFiniteRange(thresholds[key], `${prefix}.${key}`, bounds);
    } else if (requireAll) {
      throw new Error(`Missing threshold "${key}" in ${prefix}.`);
    }
  }
}

export function normalizeRoutePath(rawRoute) {
  if (typeof rawRoute !== "string" || rawRoute.trim().length === 0) {
    throw new Error("Route path must be a non-empty string.");
  }
  const trimmed = rawRoute.trim();
  if (!trimmed.startsWith("/")) {
    throw new Error(`Route "${trimmed}" must start with "/".`);
  }
  return trimmed === "/" ? "/" : trimmed.replace(/\/+$/, "");
}

function validateManifestHeader(manifest) {
  if (!isPlainObject(manifest)) {
    throw new Error("Invalid budget manifest: expected a plain object.");
  }
  if (manifest.schemaVersion !== 1) {
    throw new Error(
      `Unsupported schemaVersion: ${String(manifest.schemaVersion)}.`,
    );
  }
  const mode = manifest.mode ?? "report-only";
  if (mode !== "report-only" && mode !== "blocking") {
    throw new Error(`Invalid mode "${String(mode)}".`);
  }
  if (manifest.preset !== "mobile" && manifest.preset !== "desktop") {
    throw new Error(`Invalid preset "${String(manifest.preset)}".`);
  }
  return mode;
}

function validateManifestRoutes(rawRoutes) {
  if (!Array.isArray(rawRoutes) || rawRoutes.length === 0) {
    throw new Error("Invalid manifest routes: expected non-empty array.");
  }
  if (rawRoutes.length > MAX_MANIFEST_ROUTES) {
    throw new Error(`Manifest routes exceeds limit of ${MAX_MANIFEST_ROUTES}.`);
  }
  const seen = new Set();
  return rawRoutes.map((route) => {
    const normalized = normalizeRoutePath(route);
    if (seen.has(normalized)) {
      throw new Error(`Duplicate route "${normalized}" in manifest.`);
    }
    seen.add(normalized);
    return normalized;
  });
}

function validateRouteOverrides(rawOverrides, allowedRoutes) {
  if (rawOverrides === undefined) return {};
  if (!isPlainObject(rawOverrides)) {
    throw new Error("Invalid routeOverrides: expected plain object.");
  }
  const allowed = new Set(allowedRoutes);
  const overrides = {};
  for (const [rawRoute, override] of Object.entries(rawOverrides)) {
    const route = normalizeRoutePath(rawRoute);
    if (!allowed.has(route)) {
      throw new Error(`routeOverrides has unknown route "${route}".`);
    }
    validateThresholdsObject(override, `routeOverrides["${route}"]`, false);
    overrides[route] = { ...override };
  }
  return overrides;
}

export function validateBudgetManifest(manifest) {
  const mode = validateManifestHeader(manifest);
  const routes = validateManifestRoutes(manifest.routes);
  validateThresholdsObject(manifest.thresholds, "thresholds", true);
  return {
    schemaVersion: 1,
    mode,
    preset: manifest.preset,
    routes,
    thresholds: { ...manifest.thresholds },
    routeOverrides: validateRouteOverrides(manifest.routeOverrides, routes),
  };
}

function parseValueFlag(arg, argv, index) {
  const eq = arg.indexOf("=");
  const flag = eq === -1 ? arg : arg.slice(0, eq);
  const key = VALUE_FLAG_KEYS[flag];
  if (!key) return null;
  const raw = eq === -1 ? argv[index + 1] : arg.slice(eq + 1);
  const value = raw?.trim();
  if (!value) throw new Error(`Missing value for ${flag}.`);
  return { key, value, nextIndex: eq === -1 ? index + 1 : index };
}

export function parseCliArgs(argv) {
  const parsed = {
    resultsDir: undefined,
    reportPaths: [],
    budgetPath: DEFAULT_BUDGET_PATH,
    enforce: false,
    baseUrl: undefined,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--enforce") {
      parsed.enforce = true;
      continue;
    }
    const match = parseValueFlag(arg, argv, i);
    if (match) {
      parsed[match.key] = match.value;
      i = match.nextIndex;
      continue;
    }
    if (arg.startsWith("-")) throw new Error(`Unknown flag: ${arg}`);
    parsed.reportPaths.push(arg);
  }
  return parsed;
}

export function extractRouteFromLhr(lhr) {
  if (!isPlainObject(lhr)) {
    throw new Error("Invalid report: expected a plain object.");
  }
  const rawUrl = lhr.requestedUrl ?? lhr.finalDisplayedUrl ?? lhr.finalUrl;
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) {
    throw new Error("Invalid report: missing requestedUrl.");
  }
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("/")) return normalizeRoutePath(trimmed.split("?")[0]);
  try {
    return normalizeRoutePath(new URL(trimmed).pathname);
  } catch (error) {
    throw new Error(`Invalid report URL "${trimmed}".`, { cause: error });
  }
}

function readOptionalCategoryScore(categories, key) {
  const raw = categories?.[key]?.score;
  if (raw === undefined || raw === null) return null;
  assertFiniteRange(raw, `categories["${key}"].score`, {
    min: 0,
    max: 1,
    exclusiveMin: false,
  });
  return raw;
}

function readNumericField(value, label, sourceName) {
  try {
    assertFiniteRange(value, label, {
      min: 0,
      max: Infinity,
      exclusiveMin: false,
    });
  } catch (error) {
    throw new Error(`Invalid ${label} in ${sourceName}: ${error.message}`, {
      cause: error,
    });
  }
  return value;
}

export function parseLighthouseReport(raw, sourceName = "report.json") {
  if (!isPlainObject(raw)) {
    throw new Error(`Invalid report (${sourceName}): expected plain object.`);
  }
  if (raw.runtimeError) {
    const code = raw.runtimeError.code ?? "UNKNOWN";
    const msg = raw.runtimeError.message ?? "Unknown Lighthouse runtime error";
    throw new Error(
      `Lighthouse runtime error in ${sourceName}: ${code} (${msg}).`,
    );
  }
  const route = extractRouteFromLhr(raw);
  if (!isPlainObject(raw.categories) || !isPlainObject(raw.audits)) {
    throw new Error(
      `Invalid report (${sourceName}): missing categories/audits.`,
    );
  }
  const perf = readOptionalCategoryScore(raw.categories, "performance");
  if (perf === null) {
    throw new Error(`Invalid categories.performance.score in ${sourceName}.`);
  }
  const metrics = {};
  for (const [field, auditKey] of CORE_AUDIT_FIELDS) {
    metrics[field] = readNumericField(
      raw.audits[auditKey]?.numericValue,
      auditKey,
      sourceName,
    );
  }
  return {
    sourceName,
    route,
    performanceScore: perf,
    accessibilityScore: readOptionalCategoryScore(
      raw.categories,
      "accessibility",
    ),
    bestPracticesScore: readOptionalCategoryScore(
      raw.categories,
      "best-practices",
    ),
    seoScore: readOptionalCategoryScore(raw.categories, "seo"),
    ...metrics,
  };
}

function indexReportsByRoute(reports, allowedRoutes) {
  const expectedSet = new Set(allowedRoutes);
  const byRoute = new Map();
  for (const report of reports) {
    if (!expectedSet.has(report.route)) {
      throw new Error(`Unexpected Lighthouse report route "${report.route}".`);
    }
    if (byRoute.has(report.route)) {
      throw new Error(
        `Duplicate Lighthouse report for route "${report.route}".`,
      );
    }
    byRoute.set(report.route, report);
  }
  return byRoute;
}

function evaluateSingleRoute(route, report, thresholds, enforce) {
  if (!report) {
    return {
      row: {
        route,
        report: null,
        thresholds,
        failedMetrics: [],
        status: "missing",
      },
      routeBreaches: [],
    };
  }
  const routeBreaches = [];
  const failedMetrics = [];
  for (const spec of METRIC_SPECS) {
    if (!spec.test(report, thresholds)) {
      failedMetrics.push(spec.metric);
      routeBreaches.push({
        route,
        metric: spec.metric,
        observed: spec.observed(report),
        limit: spec.limit(thresholds),
        unit: spec.unit,
      });
    }
  }
  const prefix = enforce ? "fail" : "warn";
  const status =
    failedMetrics.length === 0
      ? "pass"
      : `${prefix} (${failedMetrics.join(", ")})`;
  return {
    row: { route, report, thresholds, failedMetrics, status },
    routeBreaches,
  };
}

export function evaluateLighthouseBudgets(reports, manifest, options = {}) {
  const validManifest = validateBudgetManifest(manifest);
  if (!Array.isArray(reports)) throw new Error("reports must be an array.");
  const enforce = options.enforce ?? validManifest.mode === "blocking";
  const byRoute = indexReportsByRoute(reports, validManifest.routes);

  const missingRoutes = [];
  const breaches = [];
  const rows = validManifest.routes.map((route) => {
    const thresholds = {
      ...validManifest.thresholds,
      ...(validManifest.routeOverrides[route] ?? {}),
    };
    const { row, routeBreaches } = evaluateSingleRoute(
      route,
      byRoute.get(route),
      thresholds,
      enforce,
    );
    if (!row.report) missingRoutes.push(route);
    breaches.push(...routeBreaches);
    return row;
  });

  const hasBreaches = breaches.length > 0;
  return {
    ok: missingRoutes.length === 0 && (!enforce || !hasBreaches),
    enforce,
    hasBreaches,
    preset: validManifest.preset,
    missingRoutes,
    breaches,
    rows,
  };
}

function formatScore(score) {
  return score === null || score === undefined
    ? "n/a"
    : String(Math.round(score * 100));
}

function formatReportRow(row) {
  const r = row.report;
  if (!r) {
    return `| ${row.route} | missing | missing | missing | missing | missing | n/a | n/a | n/a | missing |`;
  }
  return `| ${row.route} | ${formatScore(r.performanceScore)} | ${Math.round(r.lcpMs)} ms | ${r.cls.toFixed(3)} | ${Math.round(r.tbtMs)} ms | ${Math.round(r.fcpMs)} ms | ${formatScore(r.accessibilityScore)} | ${formatScore(r.bestPracticesScore)} | ${formatScore(r.seoScore)} | ${row.status} |`;
}

export function formatLighthouseSummary(evaluation, metadata = {}) {
  const modeLabel = evaluation.enforce ? "enforced" : "report-only";
  const metaParts = [`Preset: \`${evaluation.preset}\``];
  if (metadata.baseUrl) metaParts.push(`Target: \`${metadata.baseUrl}\``);

  const lines = [
    `## Lighthouse Core Web Vitals (${modeLabel})`,
    "",
    metaParts.join(" · "),
    "",
    "| Route | Perf | LCP | CLS | TBT | FCP | A11y (info) | BP (info) | SEO (info) | Status |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
    ...evaluation.rows.map(formatReportRow),
  ];

  if (evaluation.breaches.length > 0) {
    lines.push("", "Budget observations:");
    for (const b of evaluation.breaches) {
      const unitSuffix = b.unit ? ` ${b.unit}` : "";
      lines.push(
        `- \`${b.route}\` ${b.metric}: observed \`${b.observed}${unitSuffix}\` vs limit \`${b.limit}${unitSuffix}\``,
      );
    }
  }

  lines.push(
    "",
    "SEO, Accessibility, and Best Practices scores are informational only (staging emits `X-Robots-Tag: noindex, nofollow`).",
  );
  return `${lines.join("\n")}\n`;
}

function parseJsonFile(filePath, label, readFileFn) {
  let rawText;
  try {
    rawText = readFileFn(filePath, "utf8");
  } catch (error) {
    throw new Error(`Unable to read ${label} (${filePath}): ${error.message}`, {
      cause: error,
    });
  }
  try {
    return JSON.parse(rawText);
  } catch (error) {
    throw new Error(
      `Malformed JSON in ${label} (${filePath}): ${error.message}`,
      { cause: error },
    );
  }
}

function resolveReportPaths(resultsDir, reportPaths, readdirFn) {
  const discovered = resultsDir
    ? readdirFn(resultsDir)
        .filter((name) => typeof name === "string" && name.endsWith(".json"))
        .sort()
        .map((name) => path.join(resultsDir, name))
    : [];
  const allPaths = [...discovered, ...reportPaths];
  if (allPaths.length === 0) {
    throw new Error(
      resultsDir
        ? `No JSON reports found in ${resultsDir}.`
        : "No report paths provided.",
    );
  }
  return allPaths;
}

function resolveEvaluationExitCode(evaluation, stderrFn) {
  if (evaluation.missingRoutes.length > 0) {
    stderrFn(
      `Missing Lighthouse report(s): ${evaluation.missingRoutes.join(", ")}\n`,
    );
    return 1;
  }
  if (!evaluation.hasBreaches) return 0;
  if (evaluation.enforce) {
    stderrFn(
      `Lighthouse budget failed (${evaluation.breaches.length} breach(es)).\n`,
    );
    return 1;
  }
  stderrFn(
    `Warning: ${evaluation.breaches.length} breach(es) in report-only mode (exiting 0).\n`,
  );
  return 0;
}

export function runLighthouseSummary({
  resultsDir,
  reportPaths = [],
  budgetPath = DEFAULT_BUDGET_PATH,
  enforce = false,
  summaryPath = process.env.GITHUB_STEP_SUMMARY,
  baseUrl,
  readFileFn = readFileSync,
  readdirFn = readdirSync,
  appendFileFn = appendFileSync,
  stdoutFn = (chunk) => process.stdout.write(chunk),
  stderrFn = (chunk) => process.stderr.write(chunk),
} = {}) {
  try {
    const manifest = validateBudgetManifest(
      parseJsonFile(budgetPath, "budget manifest", readFileFn),
    );
    const allPaths = resolveReportPaths(resultsDir, reportPaths, readdirFn);
    const reports = allPaths.map((filePath) =>
      parseLighthouseReport(
        parseJsonFile(filePath, "Lighthouse report", readFileFn),
        filePath,
      ),
    );
    const evaluation = evaluateLighthouseBudgets(reports, manifest, {
      enforce,
    });
    const summary = formatLighthouseSummary(evaluation, { baseUrl });
    if (summaryPath) appendFileFn(summaryPath, summary, "utf8");
    else stdoutFn(summary);
    return {
      exitCode: resolveEvaluationExitCode(evaluation, stderrFn),
      summary,
      evaluation,
    };
  } catch (error) {
    stderrFn(`Lighthouse summary error: ${error.message}\n`);
    return { exitCode: 1, summary: null, evaluation: null };
  }
}

if (import.meta.main) {
  let args;
  try {
    args = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`Lighthouse CLI argument error: ${error.message}\n`);
    process.exit(1);
  }
  process.exitCode = runLighthouseSummary(args).exitCode;
}
