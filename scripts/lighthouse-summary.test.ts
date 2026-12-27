import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  DEFAULT_BUDGET_PATH,
  evaluateLighthouseBudgets,
  extractRouteFromLhr,
  formatLighthouseSummary,
  parseCliArgs,
  parseLighthouseReport,
  runLighthouseSummary,
  validateBudgetManifest,
} from "./lighthouse-summary.mjs";

const ROUTES = [
  "/",
  "/generators/npc",
  "/answers/how-do-you-run-a-heist-in-a-tabletop-rpg",
  "/for/fantasy-worldbuilding",
];

function makeManifest(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    mode: "report-only",
    preset: "mobile",
    routes: [...ROUTES],
    thresholds: {
      performanceScoreMin: 0.75,
      lcpMsMax: 3500,
      clsMax: 0.1,
      tbtMsMax: 300,
      fcpMsMax: 2200,
    },
    ...overrides,
  };
}

function makeLhr(
  route: string,
  {
    origin = "https://staging.codexcryptica.com",
    performance = 0.92,
    accessibility = 0.98,
    bestPractices = 0.96,
    seo = 0.91,
    lcp = 1800,
    cls = 0.02,
    tbt = 80,
    fcp = 1100,
    runtimeError,
  }: {
    origin?: string;
    performance?: number | null;
    accessibility?: number | null;
    bestPractices?: number | null;
    seo?: number | null;
    lcp?: number;
    cls?: number;
    tbt?: number;
    fcp?: number;
    runtimeError?: { code: string; message: string };
  } = {},
) {
  return {
    requestedUrl: `${origin}${route}`,
    finalDisplayedUrl: `${origin}${route}`,
    ...(runtimeError ? { runtimeError } : {}),
    categories: {
      performance: { score: performance },
      accessibility: { score: accessibility },
      "best-practices": { score: bestPractices },
      seo: { score: seo },
    },
    audits: {
      "largest-contentful-paint": { numericValue: lcp },
      "cumulative-layout-shift": { numericValue: cls },
      "total-blocking-time": { numericValue: tbt },
      "first-contentful-paint": { numericValue: fcp },
    },
  };
}

describe("parseCliArgs", () => {
  test("parses default and explicit flags", () => {
    expect(parseCliArgs(["--results-dir", "lighthouse-results"])).toEqual({
      resultsDir: "lighthouse-results",
      reportPaths: [],
      budgetPath: DEFAULT_BUDGET_PATH,
      enforce: false,
      baseUrl: undefined,
    });

    expect(
      parseCliArgs([
        "--results-dir=out",
        "--budget=custom.json",
        "--base-url=https://staging.codexcryptica.com",
        "--enforce",
        "extra.json",
      ]),
    ).toEqual({
      resultsDir: "out",
      reportPaths: ["extra.json"],
      budgetPath: "custom.json",
      enforce: true,
      baseUrl: "https://staging.codexcryptica.com",
    });
  });

  test("rejects unknown or incomplete flags", () => {
    expect(() => parseCliArgs(["--unknown"])).toThrow(/Unknown flag/);
    expect(() => parseCliArgs(["--results-dir"])).toThrow(/Missing value/);
    expect(() => parseCliArgs(["--budget", ""])).toThrow(/Missing value/);
  });
});

describe("validateBudgetManifest", () => {
  test("accepts valid manifest with optional routeOverrides", () => {
    const valid = makeManifest({
      routeOverrides: {
        "/generators/npc": { lcpMsMax: 4000, tbtMsMax: 350 },
      },
    });
    expect(validateBudgetManifest(valid).routes).toEqual(ROUTES);
  });

  test("rejects malformed manifests", () => {
    const badInputs: Array<[string, unknown, RegExp]> = [
      ["null", null, /plain object/],
      ["array", [], /plain object/],
      ["wrong version", makeManifest({ schemaVersion: 2 }), /schemaVersion/],
      ["bad preset", makeManifest({ preset: "tablet" }), /preset/],
      ["empty routes", makeManifest({ routes: [] }), /non-empty array/],
      [
        "duplicate routes",
        makeManifest({ routes: ["/", "/"] }),
        /Duplicate route/,
      ],
      [
        "non-slash route",
        makeManifest({ routes: ["generators/npc"] }),
        /must start with "\/"/,
      ],
      ["missing thresholds", makeManifest({ thresholds: null }), /thresholds/],
      [
        "score > 1",
        makeManifest({
          thresholds: {
            ...makeManifest().thresholds,
            performanceScoreMin: 80,
          },
        }),
        /performanceScoreMin/,
      ],
      [
        "NaN lcp",
        makeManifest({
          thresholds: {
            ...makeManifest().thresholds,
            lcpMsMax: Number.NaN,
          },
        }),
        /lcpMsMax/,
      ],
      [
        "negative cls",
        makeManifest({
          thresholds: {
            ...makeManifest().thresholds,
            clsMax: -0.1,
          },
        }),
        /clsMax/,
      ],
      [
        "unknown route override",
        makeManifest({
          routeOverrides: { "/does-not-exist": { lcpMsMax: 3000 } },
        }),
        /unknown route/,
      ],
      [
        "unknown override threshold key",
        makeManifest({
          routeOverrides: { "/": { unknownMetric: 100 } },
        }),
        /Unsupported threshold key/,
      ],
    ];

    for (const [_label, input, pattern] of badInputs) {
      expect(() => validateBudgetManifest(input)).toThrow(pattern);
    }
  });
});

describe("extractRouteFromLhr & parseLighthouseReport", () => {
  test("normalizes trailing slashes while preserving root", () => {
    expect(
      extractRouteFromLhr({
        requestedUrl: "https://staging.codexcryptica.com/",
      }),
    ).toBe("/");
    expect(
      extractRouteFromLhr({
        finalDisplayedUrl: "https://staging.codexcryptica.com/generators/npc/",
      }),
    ).toBe("/generators/npc");
  });

  test("rejects malformed LHR objects and runtimeError reports", () => {
    const badReports: Array<[string, unknown, RegExp]> = [
      ["null", null, /plain object/],
      ["array", [], /plain object/],
      [
        "runtimeError",
        makeLhr("/", {
          runtimeError: { code: "NO_FCP", message: "No FCP" },
        }),
        /runtime error/i,
      ],
      ["missing url", { categories: {}, audits: {} }, /missing requestedUrl/i],
      [
        "null performance score",
        makeLhr("/", { performance: null }),
        /performance\.score/,
      ],
      [
        "NaN LCP",
        makeLhr("/", { lcp: Number.NaN }),
        /largest-contentful-paint/,
      ],
      ["negative TBT", makeLhr("/", { tbt: -5 }), /total-blocking-time/],
      [
        "missing FCP audit",
        (() => {
          const broken = makeLhr("/");
          delete (broken.audits as Record<string, unknown>)[
            "first-contentful-paint"
          ];
          return broken;
        })(),
        /first-contentful-paint/,
      ],
    ];

    for (const [_label, input, pattern] of badReports) {
      expect(() => parseLighthouseReport(input, "bad.json")).toThrow(pattern);
    }
  });
});

describe("evaluateLighthouseBudgets & formatLighthouseSummary", () => {
  test("passes when all routes satisfy thresholds and formats summary table", () => {
    const manifest = validateBudgetManifest(makeManifest());
    const reports = ROUTES.map((route) =>
      parseLighthouseReport(makeLhr(route), `${route}.json`),
    );

    const evaluation = evaluateLighthouseBudgets(reports, manifest, {
      enforce: false,
    });
    expect(evaluation.ok).toBe(true);
    expect(evaluation.hasBreaches).toBe(false);
    expect(evaluation.missingRoutes).toEqual([]);
    expect(evaluation.breaches).toEqual([]);
    expect(evaluation.rows.every((row) => row.status === "pass")).toBe(true);

    const markdown = formatLighthouseSummary(evaluation, {
      baseUrl: "https://staging.codexcryptica.com",
    });
    expect(markdown).toContain("## Lighthouse Core Web Vitals (report-only)");
    expect(markdown).toContain("| /for/fantasy-worldbuilding | 92 |");
    expect(markdown).toContain("X-Robots-Tag: noindex, nofollow");
  });

  test("distinguishes report-only warnings (ok: true) from --enforce failures (ok: false)", () => {
    const manifest = validateBudgetManifest(makeManifest());
    const reports = ROUTES.map((route) =>
      parseLighthouseReport(
        makeLhr(
          route,
          route === "/generators/npc"
            ? { lcp: 4200, performance: 0.68 }
            : undefined,
        ),
        `${route}.json`,
      ),
    );

    const reportOnly = evaluateLighthouseBudgets(reports, manifest, {
      enforce: false,
    });
    expect(reportOnly.hasBreaches).toBe(true);
    expect(reportOnly.ok).toBe(true);
    expect(reportOnly.breaches).toHaveLength(2);
    expect(
      reportOnly.rows.find((row) => row.route === "/generators/npc")?.status,
    ).toBe("warn (Perf, LCP)");

    const enforced = evaluateLighthouseBudgets(reports, manifest, {
      enforce: true,
    });
    expect(enforced.hasBreaches).toBe(true);
    expect(enforced.ok).toBe(false);
    expect(
      enforced.rows.find((row) => row.route === "/generators/npc")?.status,
    ).toBe("fail (Perf, LCP)");
  });

  test("applies per-route threshold overrides", () => {
    const manifest = validateBudgetManifest(
      makeManifest({
        routeOverrides: {
          "/generators/npc": { lcpMsMax: 4500 },
        },
      }),
    );
    const reports = ROUTES.map((route) =>
      parseLighthouseReport(
        makeLhr(route, route === "/generators/npc" ? { lcp: 4100 } : undefined),
        `${route}.json`,
      ),
    );

    const evaluation = evaluateLighthouseBudgets(reports, manifest, {
      enforce: true,
    });
    expect(evaluation.ok).toBe(true);
    expect(evaluation.hasBreaches).toBe(false);
  });

  test("flags missing routes as missing and fails ok even in report-only mode", () => {
    const manifest = validateBudgetManifest(makeManifest());
    const reports = ROUTES.slice(0, 3).map((route) =>
      parseLighthouseReport(makeLhr(route), `${route}.json`),
    );

    const evaluation = evaluateLighthouseBudgets(reports, manifest, {
      enforce: false,
    });
    expect(evaluation.ok).toBe(false);
    expect(evaluation.missingRoutes).toEqual(["/for/fantasy-worldbuilding"]);
    expect(
      evaluation.rows.find((row) => row.route === "/for/fantasy-worldbuilding")
        ?.status,
    ).toBe("missing");
  });

  test("rejects duplicate and unexpected routes", () => {
    const manifest = validateBudgetManifest(makeManifest());
    const duplicate = [
      parseLighthouseReport(makeLhr("/"), "1.json"),
      parseLighthouseReport(makeLhr("/"), "2.json"),
    ];
    expect(() => evaluateLighthouseBudgets(duplicate, manifest)).toThrow(
      /Duplicate Lighthouse report/,
    );

    const unexpected = [
      ...ROUTES.map((route) => parseLighthouseReport(makeLhr(route), route)),
      parseLighthouseReport(makeLhr("/unknown-route"), "extra.json"),
    ];
    expect(() => evaluateLighthouseBudgets(unexpected, manifest)).toThrow(
      /Unexpected Lighthouse report route/,
    );
  });
});

describe("runLighthouseSummary", () => {
  function setupTempFixtures({
    breach = false,
    malformedReport = false,
    omitLastRoute = false,
    missingBudget = false,
  }: {
    breach?: boolean;
    malformedReport?: boolean;
    omitLastRoute?: boolean;
    missingBudget?: boolean;
  } = {}) {
    const dir = mkdtempSync(path.join(tmpdir(), "lh-summary-test-"));
    const resultsDir = path.join(dir, "results");
    const budgetPath = path.join(dir, "budget.json");
    const summaryPath = path.join(dir, "step-summary.md");
    const fsOps = {
      dir,
      resultsDir,
      budgetPath,
      summaryPath,
      cleanup: () => rmSync(dir, { recursive: true, force: true }),
    };

    if (!missingBudget) {
      writeFileSync(budgetPath, JSON.stringify(makeManifest()), "utf8");
    }

    const routesToWrite = omitLastRoute ? ROUTES.slice(0, 3) : ROUTES;
    const files: Record<string, string> = {};
    for (let index = 0; index < routesToWrite.length; index += 1) {
      const route = routesToWrite[index];
      const filePath = path.join(resultsDir, `route-${index}.json`);
      const content =
        malformedReport && index === 0
          ? "{ not valid json"
          : JSON.stringify(
              makeLhr(
                route,
                breach && route === "/" ? { lcp: 5000 } : undefined,
              ),
            );
      files[filePath] = content;
    }

    return { ...fsOps, files };
  }

  test("writes to GITHUB_STEP_SUMMARY when set and falls back to stdout when unset", () => {
    const manifest = makeManifest();
    const budgetPath = "/virtual/budget.json";
    const resultsDir = "/virtual/results";
    const files: Record<string, string> = {
      [budgetPath]: JSON.stringify(manifest),
      ...Object.fromEntries(
        ROUTES.map((route, index) => [
          `${resultsDir}/r${index}.json`,
          JSON.stringify(makeLhr(route)),
        ]),
      ),
    };

    const appended: Array<{ path: string; content: string }> = [];
    const stdoutChunks: string[] = [];

    const withSummary = runLighthouseSummary({
      resultsDir,
      budgetPath,
      summaryPath: "/virtual/github-summary.md",
      readFileFn: (filePath) => {
        if (!(filePath in files)) throw new Error(`ENOENT: ${filePath}`);
        return files[filePath];
      },
      readdirFn: () => ROUTES.map((_, index) => `r${index}.json`),
      appendFileFn: (filePath, content) => {
        appended.push({ path: filePath, content });
      },
      stdoutFn: (chunk) => stdoutChunks.push(chunk),
      stderrFn: () => {},
    });

    expect(withSummary.exitCode).toBe(0);
    expect(appended).toHaveLength(1);
    expect(appended[0]?.path).toBe("/virtual/github-summary.md");
    expect(appended[0]?.content).toContain("## Lighthouse Core Web Vitals");
    expect(stdoutChunks).toEqual([]);

    const withoutSummary = runLighthouseSummary({
      resultsDir,
      budgetPath,
      summaryPath: undefined,
      readFileFn: (filePath) => files[filePath],
      readdirFn: () => ROUTES.map((_, index) => `r${index}.json`),
      appendFileFn: () => {
        throw new Error("should not append when summaryPath is unset");
      },
      stdoutFn: (chunk) => stdoutChunks.push(chunk),
      stderrFn: () => {},
    });

    expect(withoutSummary.exitCode).toBe(0);
    expect(stdoutChunks.join("")).toContain("## Lighthouse Core Web Vitals");
  });

  test("returns exit 0 with warning on budget breach unless --enforce is set", () => {
    const manifest = makeManifest();
    const budgetPath = "/virtual/budget.json";
    const resultsDir = "/virtual/results";
    const files: Record<string, string> = {
      [budgetPath]: JSON.stringify(manifest),
      ...Object.fromEntries(
        ROUTES.map((route, index) => [
          `${resultsDir}/r${index}.json`,
          JSON.stringify(
            makeLhr(route, route === "/" ? { lcp: 4800 } : undefined),
          ),
        ]),
      ),
    };

    const stderrReportOnly: string[] = [];
    const reportOnlyResult = runLighthouseSummary({
      resultsDir,
      budgetPath,
      enforce: false,
      readFileFn: (filePath) => files[filePath],
      readdirFn: () => ROUTES.map((_, index) => `r${index}.json`),
      stdoutFn: () => {},
      stderrFn: (chunk) => stderrReportOnly.push(chunk),
    });

    expect(reportOnlyResult.exitCode).toBe(0);
    expect(stderrReportOnly.join("")).toContain("report-only");

    const stderrEnforced: string[] = [];
    const enforcedResult = runLighthouseSummary({
      resultsDir,
      budgetPath,
      enforce: true,
      readFileFn: (filePath) => files[filePath],
      readdirFn: () => ROUTES.map((_, index) => `r${index}.json`),
      stdoutFn: () => {},
      stderrFn: (chunk) => stderrEnforced.push(chunk),
    });

    expect(enforcedResult.exitCode).toBe(1);
    expect(stderrEnforced.join("")).toContain("budget failed");
  });

  test("returns exit 1 on missing report, malformed JSON, or empty directory", () => {
    const manifest = makeManifest();
    const budgetPath = "/virtual/budget.json";
    const resultsDir = "/virtual/results";

    const emptyResult = runLighthouseSummary({
      resultsDir,
      budgetPath,
      readFileFn: (filePath) =>
        filePath === budgetPath ? JSON.stringify(manifest) : "",
      readdirFn: () => [],
      stdoutFn: () => {},
      stderrFn: () => {},
    });
    expect(emptyResult.exitCode).toBe(1);

    const malformedResult = runLighthouseSummary({
      resultsDir,
      budgetPath,
      readFileFn: (filePath) =>
        filePath === budgetPath ? JSON.stringify(manifest) : "{ bad json",
      readdirFn: () => ["r0.json"],
      stdoutFn: () => {},
      stderrFn: () => {},
    });
    expect(malformedResult.exitCode).toBe(1);

    const missingRouteOutputs: string[] = [];
    const missingRouteFiles: Record<string, string> = {
      [budgetPath]: JSON.stringify(manifest),
      ...Object.fromEntries(
        ROUTES.slice(0, 3).map((route, index) => [
          `${resultsDir}/r${index}.json`,
          JSON.stringify(makeLhr(route)),
        ]),
      ),
    };
    const missingRouteResult = runLighthouseSummary({
      resultsDir,
      budgetPath,
      readFileFn: (filePath) => missingRouteFiles[filePath],
      readdirFn: () => ROUTES.slice(0, 3).map((_, index) => `r${index}.json`),
      stdoutFn: (chunk) => missingRouteOutputs.push(chunk),
      stderrFn: () => {},
    });
    expect(missingRouteResult.exitCode).toBe(1);
    expect(missingRouteOutputs.join("")).toContain(
      "| /for/fantasy-worldbuilding |",
    );
    expect(missingRouteOutputs.join("")).toContain("| missing |");
  });

  test("CLI subprocess handles real files and malformed JSON exit code", () => {
    const fixture = setupTempFixtures({ malformedReport: false });
    try {
      const resultsDir = fixture.resultsDir;
      spawnSync("mkdir", ["-p", resultsDir]);
      for (const [filePath, content] of Object.entries(fixture.files)) {
        writeFileSync(filePath, content, "utf8");
      }

      const okRun = spawnSync(
        "bun",
        [
          "scripts/lighthouse-summary.mjs",
          "--results-dir",
          resultsDir,
          "--budget",
          fixture.budgetPath,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, GITHUB_STEP_SUMMARY: "" },
        },
      );
      expect(okRun.status).toBe(0);
      expect(okRun.stdout).toContain(
        "## Lighthouse Core Web Vitals (report-only)",
      );

      writeFileSync(path.join(resultsDir, "route-0.json"), "{broken", "utf8");
      const badRun = spawnSync(
        "bun",
        [
          "scripts/lighthouse-summary.mjs",
          "--results-dir",
          resultsDir,
          "--budget",
          fixture.budgetPath,
        ],
        { encoding: "utf8" },
      );
      expect(badRun.status).toBe(1);
      expect(badRun.stderr).toContain("Malformed JSON");
    } finally {
      fixture.cleanup();
    }
  });
});
