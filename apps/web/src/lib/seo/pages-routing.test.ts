import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GET as sitemap } from "../../routes/sitemap.xml/+server";

const repoWebRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const staticRoot = path.join(repoWebRoot, "static");
const routesConfigPath = path.join(staticRoot, "_routes.json");
const headersPath = path.join(staticRoot, "_headers");

const CLOUDFLARE_PAGES_MAX_RULES = 100;
const CLOUDFLARE_PAGES_MAX_RULE_LENGTH = 100;

export interface PagesRoutesConfig {
  version: number;
  include: string[];
  exclude: string[];
}

export interface PagesRoutesValidationResult {
  valid: boolean;
  errors: string[];
  ruleCount: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateRuleEntry(
  rule: unknown,
  listName: "include" | "exclude",
  index: number,
  seen: Set<string>,
  errors: string[],
): string | null {
  if (typeof rule !== "string") {
    errors.push(`${listName}[${index}] must be a string`);
    return null;
  }
  if (rule.length === 0 || rule.trim() !== rule) {
    errors.push(
      `${listName}[${index}] must be non-empty without outer whitespace`,
    );
    return null;
  }
  if (!rule.startsWith("/")) {
    errors.push(`${listName}[${index}] ("${rule}") must start with "/"`);
  }
  if (rule.length > CLOUDFLARE_PAGES_MAX_RULE_LENGTH) {
    errors.push(
      `${listName}[${index}] ("${rule}") exceeds ${CLOUDFLARE_PAGES_MAX_RULE_LENGTH} characters`,
    );
  }
  const starIndex = rule.indexOf("*");
  if (starIndex !== -1 && starIndex !== rule.length - 1) {
    errors.push(
      `${listName}[${index}] ("${rule}") may only use "*" as a trailing wildcard`,
    );
  }
  if (seen.has(rule)) {
    errors.push(`Duplicate rule "${rule}" in ${listName}`);
  } else {
    seen.add(rule);
  }
  return rule;
}

function validateRuleList(
  rules: unknown,
  listName: "include" | "exclude",
  seen: Set<string>,
  errors: string[],
): string[] {
  if (!Array.isArray(rules)) {
    errors.push(`${listName} must be an array`);
    return [];
  }

  const validRules: string[] = [];
  for (let i = 0; i < rules.length; i += 1) {
    const validRule = validateRuleEntry(rules[i], listName, i, seen, errors);
    if (validRule !== null) {
      validRules.push(validRule);
    }
  }
  return validRules;
}

export function validatePagesRoutesConfig(
  config: unknown,
): PagesRoutesValidationResult {
  const errors: string[] = [];
  if (!isPlainObject(config)) {
    return {
      valid: false,
      errors: ["_routes.json must be a JSON object"],
      ruleCount: 0,
    };
  }

  if (config.version !== 1) {
    errors.push("version must equal 1");
  }

  const seen = new Set<string>();
  const includeRules = validateRuleList(
    config.include,
    "include",
    seen,
    errors,
  );
  const excludeRules = validateRuleList(
    config.exclude,
    "exclude",
    seen,
    errors,
  );

  if (Array.isArray(config.include) && includeRules.length < 1) {
    errors.push("include must contain at least 1 rule");
  }

  const ruleCount = includeRules.length + excludeRules.length;
  if (ruleCount > CLOUDFLARE_PAGES_MAX_RULES) {
    errors.push(
      `Combined include + exclude rules (${ruleCount}) exceed Cloudflare Pages limit (${CLOUDFLARE_PAGES_MAX_RULES})`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    ruleCount,
  };
}

export function matchesPagesRouteRule(rule: string, pathname: string): boolean {
  const cleanPath = pathname.split(/[?#]/, 1)[0] ?? pathname;
  if (rule.endsWith("*")) {
    return cleanPath.startsWith(rule.slice(0, -1));
  }
  return cleanPath === rule;
}

function findExcludedPaths(
  config: PagesRoutesConfig,
  pathnames: readonly string[],
): string[] {
  const hits: string[] = [];
  for (const pathname of pathnames) {
    const matchedRule = config.exclude.find((rule) =>
      matchesPagesRouteRule(rule, pathname),
    );
    if (matchedRule) {
      hits.push(`${pathname} matched by ${matchedRule}`);
    }
  }
  return hits;
}

function collectFilesRecursive(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursive(fullPath));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

function matchesPagesHeaderRule(rule: string, pathname: string): boolean {
  const pattern = rule
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${pattern}$`).test(pathname);
}

function parseHeadersBlocks(raw: string): Map<string, string[]> {
  const blocks = new Map<string, string[]>();
  let currentPath: string | null = null;

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      if (!trimmed) currentPath = null;
      continue;
    }
    if (!/^\s/.test(line) && line.startsWith("/")) {
      currentPath = trimmed;
      if (!blocks.has(currentPath)) {
        blocks.set(currentPath, []);
      }
      continue;
    }
    if (currentPath) {
      blocks.get(currentPath)!.push(trimmed);
    }
  }

  return blocks;
}

describe("Cloudflare Pages _routes.json contract (#6496)", () => {
  const rawRoutes = fs.readFileSync(routesConfigPath, "utf8");
  const parsedRoutes = JSON.parse(rawRoutes) as PagesRoutesConfig;

  it("satisfies Cloudflare Pages _routes.json schema and rule limits", () => {
    const result = validatePagesRoutesConfig(parsedRoutes);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(parsedRoutes.version).toBe(1);
    expect(parsedRoutes.include).toEqual(["/*"]);
    expect(result.ruleCount).toBeLessThanOrEqual(CLOUDFLARE_PAGES_MAX_RULES);
  });

  it("excludes confirmed build and static asset directories and root plumbing files", () => {
    const expectedExcludes = [
      "/_app/*",
      "/_internal/*",
      "/blog/assets/*",
      "/images/*",
      "/schemas/*",
      "/screenshots/*",
      "/themes/*",
      "/vault-samples/*",
      "/favicon.png",
      "/logo.png",
      "/og-image.png",
      "/manifest.webmanifest",
      "/service-worker.js",
      "/service-worker.js.map",
      "/sitemap.xsl",
    ];
    for (const rule of expectedExcludes) {
      expect(parsedRoutes.exclude).toContain(rule);
    }
  });

  it("only excludes static directories and files in apps/web/static/ that contain zero HTML files", () => {
    const buildTimeOnlyRules = new Set([
      "/_app/*",
      "/_internal/*",
      "/service-worker.js",
      "/service-worker.js.map",
    ]);

    for (const rule of parsedRoutes.exclude) {
      if (buildTimeOnlyRules.has(rule)) continue;

      if (rule.endsWith("/*")) {
        const dirRel = rule.slice(1, -2);
        const dirPath = path.join(staticRoot, dirRel);
        expect(fs.existsSync(dirPath), `Missing static dir ${dirRel}`).toBe(
          true,
        );
        const files = collectFilesRecursive(dirPath);
        expect(
          files.length,
          `Expected non-empty static dir ${dirRel}`,
        ).toBeGreaterThan(0);
        const htmlFiles = files.filter((file) =>
          file.toLowerCase().endsWith(".html"),
        );
        expect(
          htmlFiles,
          `Static dir ${dirRel} must not contain HTML files`,
        ).toEqual([]);
      } else {
        const fileRel = rule.slice(1);
        const filePath = path.join(staticRoot, fileRel);
        expect(fs.existsSync(filePath), `Missing static file ${fileRel}`).toBe(
          true,
        );
        expect(fileRel.toLowerCase().endsWith(".html")).toBe(false);
      }
    }
  });

  it("never excludes any URL listed in sitemap.xml", async () => {
    const xml = await (await sitemap()).text();
    const sitemapPaths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      ([, loc]) => new URL(loc!).pathname,
    );
    expect(sitemapPaths.length).toBeGreaterThan(0);
    expect(findExcludedPaths(parsedRoutes, sitemapPaths)).toEqual([]);
  });

  it("keeps HTML, dynamic share, SPA workspace, coverage, and crawlable discovery routes on middleware", () => {
    const middlewareRoutes = [
      "/",
      "/blog",
      "/blog/introducing-the-canvas",
      "/answers/how-do-you-run-a-heist-in-a-tabletop-rpg",
      "/generators/heist",
      "/shares",
      "/share/test-id",
      "/vault",
      "/adventure",
      "/adventure-import",
      "/adventure-import/prompt.txt",
      "/cif-import",
      "/cif-import/prompt.txt",
      "/coverage/",
      "/coverage/index.html",
      "/robots.txt",
      "/sitemap.xml",
      "/llms.txt",
      "/llms-full.txt",
      "/feed.xml",
      "/blog/feed.xml",
      "/answers/feed.xml",
      "/.well-known/ai-plugin.json",
      "/.well-known/openapi.yaml",
      "/PRIVACY.md",
      "/SUPPORT.md",
      "/TERMS.md",
      "/851cae8bbfd20e8381ba0b4e0260326c.txt",
    ];
    expect(findExcludedPaths(parsedRoutes, middlewareRoutes)).toEqual([]);
  });

  it("matches excluded static asset paths accurately", () => {
    expect(
      matchesPagesRouteRule(
        "/_app/*",
        "/_app/immutable/entry/start.AbCd1234.js",
      ),
    ).toBe(true);
    expect(matchesPagesRouteRule("/_app/*", "/_app/version.json")).toBe(true);
    expect(
      matchesPagesRouteRule(
        "/blog/assets/*",
        "/blog/assets/canvas-announcement.png",
      ),
    ).toBe(true);
    expect(matchesPagesRouteRule("/blog/assets/*", "/blog")).toBe(false);
    expect(
      matchesPagesRouteRule("/blog/assets/*", "/blog/introducing-the-canvas"),
    ).toBe(false);
  });

  describe("negative and failure validation paths", () => {
    it.each([
      {
        name: "non-object config",
        config: null,
        expectedError: "_routes.json must be a JSON object",
      },
      {
        name: "array config",
        config: [],
        expectedError: "_routes.json must be a JSON object",
      },
      {
        name: "wrong version",
        config: { version: 2, include: ["/*"], exclude: [] },
        expectedError: "version must equal 1",
      },
      {
        name: "empty include",
        config: { version: 1, include: [], exclude: ["/_app/*"] },
        expectedError: "include must contain at least 1 rule",
      },
      {
        name: "combined rules exceeding 100",
        config: {
          version: 1,
          include: ["/*"],
          exclude: Array.from({ length: 100 }, (_, idx) => `/asset-${idx}.png`),
        },
        expectedError: "exceed Cloudflare Pages limit (100)",
      },
      {
        name: "rule exceeding 100 characters",
        config: {
          version: 1,
          include: ["/*"],
          exclude: [`/${"a".repeat(100)}`],
        },
        expectedError: "exceeds 100 characters",
      },
      {
        name: "rule missing leading slash",
        config: {
          version: 1,
          include: ["/*"],
          exclude: ["_app/*"],
        },
        expectedError: 'must start with "/"',
      },
      {
        name: "suffix wildcard rule",
        config: {
          version: 1,
          include: ["/*"],
          exclude: ["/*.png"],
        },
        expectedError: 'may only use "*" as a trailing wildcard',
      },
      {
        name: "duplicate exclude rule",
        config: {
          version: 1,
          include: ["/*"],
          exclude: ["/_app/*", "/_app/*"],
        },
        expectedError: 'Duplicate rule "/_app/*"',
      },
      {
        name: "leading or trailing whitespace in rule",
        config: {
          version: 1,
          include: ["/*"],
          exclude: [" /_app/*"],
        },
        expectedError: "without outer whitespace",
      },
      {
        name: "non-array exclude",
        config: {
          version: 1,
          include: ["/*"],
          exclude: "/_app/*",
        },
        expectedError: "exclude must be an array",
      },
    ])("rejects invalid config: $name", ({ config, expectedError }) => {
      const result = validatePagesRoutesConfig(config);
      expect(result.valid).toBe(false);
      expect(result.errors.some((err) => err.includes(expectedError))).toBe(
        true,
      );
    });

    it("rejects an unsafe broad HTML exclusion such as /blog/*", () => {
      const unsafeConfig: PagesRoutesConfig = {
        version: 1,
        include: ["/*"],
        exclude: ["/blog/*"],
      };
      const hits = findExcludedPaths(unsafeConfig, [
        "/blog/introducing-the-canvas",
        "/blog/feed.xml",
      ]);
      expect(hits).toEqual([
        "/blog/introducing-the-canvas matched by /blog/*",
        "/blog/feed.xml matched by /blog/*",
      ]);
    });
  });
});

describe("Cloudflare Pages _headers contract for immutable assets (#6496)", () => {
  const headersRaw = fs.readFileSync(headersPath, "utf8");
  const blocks = parseHeadersBlocks(headersRaw);

  it("sets immutable caching on /_app/immutable/* without leaking onto /_app/version.json or /service-worker.js", () => {
    expect(blocks.get("/_app/immutable/*")).toEqual([
      "Cache-Control: public, max-age=31536000, immutable",
    ]);

    const versionHeaders = blocks.get("/_app/version.json") ?? [];
    const swHeaders = blocks.get("/service-worker.js") ?? [];
    expect(versionHeaders).toEqual([
      "Cache-Control: no-cache, must-revalidate",
    ]);
    expect(swHeaders).toEqual(["Cache-Control: no-cache, must-revalidate"]);
    for (const headerLine of [...versionHeaders, ...swHeaders]) {
      expect(headerLine).not.toContain("immutable");
      expect(headerLine).not.toContain("max-age=");
    }

    expect(blocks.get("/_internal/*")).toEqual([
      "X-Robots-Tag: noindex, nofollow",
      "Cache-Control: public, max-age=300, must-revalidate",
    ]);

    expect(
      matchesPagesHeaderRule("/_app/immutable/*", "/_app/version.json"),
    ).toBe(false);
    expect(
      matchesPagesHeaderRule("/_app/immutable/*", "/service-worker.js"),
    ).toBe(false);
    expect(
      matchesPagesHeaderRule(
        "/_app/immutable/*",
        "/_app/immutable/chunks/vendor.AbCd1234.js",
      ),
    ).toBe(true);
  });
});
