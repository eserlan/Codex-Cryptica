import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "bun:test";
import { checkConcurrencySource } from "./check-concurrency-patterns.mjs";

const checker = fileURLToPath(
  new URL("./check-concurrency-patterns.mjs", import.meta.url),
);

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const DEFAULT_FILE = "apps/web/src/lib/services/example.ts";
const rules = (source: string, file = DEFAULT_FILE) =>
  checkConcurrencySource(source, file).map((p) => p.rule);

describe("check-concurrency-patterns adversarial bypass & false-positive table", () => {
  const bypassCases: Array<{
    name: string;
    file?: string;
    source: string;
    expectedRule: string;
  }> = [
    {
      name: "1. regex literal with /* does not hide following fail-open guard",
      source: `
        const slashRe = /[/*]/g;
        export function run(k: string, fn: () => Promise<void>) {
          if (!navigator.locks) return fn();
          return navigator.locks.request(k, fn);
        }
      `,
      expectedRule: "locks-fail-open",
    },
    {
      name: "2. regex literal with quote does not confuse string scanning",
      source: `
        const quoteRe = /"/g;
        export function run(k: string, fn: () => Promise<void>) {
          if (!navigator.locks) return fn();
          return navigator.locks.request(k, fn);
        }
      `,
      expectedRule: "locks-fail-open",
    },
    {
      name: "3. URL string containing ui-check-ignore does not silence violation",
      source: `
        const doc = "https://example.test/ui-check-ignore:1";
        export function run(k: string, fn: () => Promise<void>) {
          if (!navigator.locks) return fn();
          return navigator.locks.request(k, fn);
        }
      `,
      expectedRule: "locks-fail-open",
    },
    {
      name: "4. empty-reason block comment followed by another block comment does not ignore",
      source: `
        /* ui-check-ignore: */ const ok = true; /* note */
        if (!navigator.locks) return fn();
      `,
      expectedRule: "locks-fail-open",
    },
    {
      name: "5. multiline navigator.locks ternary",
      source: `
        export function run(k: string, fn: () => Promise<void>) {
          return navigator.locks
            ? navigator.locks.request(k, fn)
            : fn();
        }
      `,
      expectedRule: "locks-fail-open",
    },
    {
      name: "6. reversed navigator.locks ternary",
      source: `
        export function run(k: string, fn: () => Promise<void>) {
          return !navigator.locks ? fn() : navigator.locks.request(k, fn);
        }
      `,
      expectedRule: "locks-fail-open",
    },
    {
      name: "7. multiline and reversed BroadcastChannel ternary",
      source: `
        export function probe() {
          return typeof BroadcastChannel === "undefined"
            ? false
            : Boolean(new BroadcastChannel("x"));
        }
      `,
      expectedRule: "broadcast-channel-fail-open",
    },
    {
      name: "8. compound positive guard fallthrough",
      source: `
        export function run(k: string, disabled: boolean, fn: () => Promise<void>) {
          if (navigator.locks && !disabled) {
            return navigator.locks.request(k, fn);
          }
          return fn();
        }
      `,
      expectedRule: "locks-fail-open",
    },
    {
      name: "9. intermediate if (useDurable) fallthrough reaching unlocked fn()",
      source: `
        export function run(k: string, useDurable: boolean, fn: () => Promise<void>) {
          if (navigator.locks) {
            return navigator.locks.request(k, fn);
          }
          if (useDurable) {
            return withIndexedDbLock(k, () => fn());
          }
          return fn();
        }
      `,
      expectedRule: "locks-fail-open",
    },
    {
      name: "10. positive BroadcastChannel guard fallthrough",
      source: `
        export function probe(openChannel: () => BroadcastChannel | null) {
          const ch = openChannel();
          if (ch) return "held";
          return "free";
        }
      `,
      expectedRule: "broadcast-channel-fail-open",
    },
    {
      name: "11. optional call operation?.()",
      source: `
        export function run(k: string, operation?: () => Promise<void>) {
          if (!navigator.locks) return operation?.();
          return navigator.locks.request(k, () => operation?.());
        }
      `,
      expectedRule: "locks-fail-open",
    },
    {
      name: "12. template literal return `free`",
      source:
        "export function probe() {\n" +
        '  if (typeof BroadcastChannel === "undefined") return `free`;\n' +
        '  return new BroadcastChannel("x") ? "held" : "unknown";\n' +
        "}",
      expectedRule: "broadcast-channel-fail-open",
    },
    {
      name: "13. class-field Map fallback alongside navigator.locks",
      source: `
        class VaultLockService {
          private fallbackLocks = new Map<string, Promise<void>>();
          run(k: string, fn: () => Promise<void>) {
            if (navigator.locks) return navigator.locks.request(k, fn);
            const prev = this.fallbackLocks.get(k) ?? Promise.resolve();
            this.fallbackLocks.set(k, prev.then(fn));
          }
        }
      `,
      expectedRule: "lock-map-fallback",
    },
    {
      name: "14. $-prefixed Map fallback identifier reports declaration and usage lines",
      source: `
        const $fallbackLock = new Map<string, Promise<void>>();
        export function run(k: string, fn: () => Promise<void>) {
          if (navigator.locks) return navigator.locks.request(k, fn);
          const prev = $fallbackLock.get(k) ?? Promise.resolve();
          $fallbackLock.set(k, prev.then(fn));
        }
      `,
      expectedRule: "lock-map-fallback",
    },
  ];

  for (const tc of bypassCases) {
    it(`catches bypass case ${tc.name}`, () => {
      const hits = checkConcurrencySource(tc.source, tc.file ?? DEFAULT_FILE);
      expect(hits.map((h) => h.rule)).toContain(tc.expectedRule);
    });
  }

  it("reports both declaration and .get/.set usage lines for $-prefixed and class-field Maps", () => {
    const dollarSource = [
      "const $fallbackLock = new Map<string, Promise<void>>();",
      "export function run(k: string, fn: () => Promise<void>) {",
      "  if (navigator.locks) return navigator.locks.request(k, fn);",
      "  const prev = $fallbackLock.get(k) ?? Promise.resolve();",
      "  $fallbackLock.set(k, prev.then(fn));",
      "}",
    ].join("\n");
    const dollarHits = checkConcurrencySource(dollarSource, DEFAULT_FILE);
    expect(dollarHits[0]?.lines).toEqual([1, 4, 5]);

    const classSource = [
      "export class LockSvc {",
      "  private fallbackLocks = new Map<string, Promise<void>>();",
      "  run(k: string, fn: () => Promise<void>) {",
      "    if (navigator.locks) return navigator.locks.request(k, fn);",
      "    const prev = this.fallbackLocks.get(k) ?? Promise.resolve();",
      "    this.fallbackLocks.set(k, prev.then(fn));",
      "  }",
      "}",
    ].join("\n");
    const classHits = checkConcurrencySource(classSource, DEFAULT_FILE);
    expect(classHits[0]?.lines).toEqual([2, 5, 6]);
  });

  it("15 & 16. avoids false positives on durable cross-tab lock callback and unrelated api.request().catch()", () => {
    expect(
      rules(`
        export function run(k: string, fn: () => Promise<void>) {
          if (!navigator.locks) {
            return withIndexedDbLock(k, () => fn());
          }
          return navigator.locks.request(k, fn);
        }
      `),
    ).toEqual([]);

    expect(
      rules(`
        export async function run(k: string, fn: () => Promise<void>, api: { request: (x: string) => Promise<void> }) {
          await navigator.locks.request(k, fn);
          await api.request(k).catch(() => fn());
        }
      `),
    ).toEqual([]);
  });

  it("preserves exact line offsets for Svelte <script> blocks and ignores HTML-commented scripts", () => {
    const svelte = [
      "<!-- <script lang='ts'>if (!navigator.locks) return fn();</script> -->",
      '<script module lang="ts">',
      "  export const ok = true;",
      "</script>",
      '<script lang="ts">',
      "  export function run(k: string, fn: () => Promise<void>) {",
      "    if (!navigator.locks) return fn();",
      "    return navigator.locks.request(k, fn);",
      "  }",
      "</script>",
    ].join("\n");
    const hits = checkConcurrencySource(
      svelte,
      "apps/web/src/lib/components/Demo.svelte",
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]?.rule).toBe("locks-fail-open");
    expect(hits[0]?.line).toBe(7);
  });

  it("validates CLI flag ordering, missing/flag-prefixed values, unknown flags, and --head", () => {
    const dir = mkdtempSync(join(tmpdir(), "concurrency-cli-flags-"));
    tempDirs.push(dir);
    execFileSync("git", ["init", "-q"], { cwd: dir });
    execFileSync("git", ["-C", dir, "config", "user.name", "Test"]);
    execFileSync("git", [
      "-C",
      dir,
      "config",
      "user.email",
      "test@example.com",
    ]);
    mkdirSync(join(dir, "apps/web/src/lib"), { recursive: true });
    const file = join(dir, "apps/web/src/lib/lock.ts");
    writeFileSync(file, "export const v = 1;\n");
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["commit", "-qm", "base"], { cwd: dir });
    writeFileSync(
      file,
      "export const run = (k: string, fn: () => Promise<void>) => (!navigator.locks ? fn() : navigator.locks.request(k, fn));\n",
    );
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["commit", "-qm", "bad"], { cwd: dir });

    const run = (args: string[]) =>
      Bun.spawnSync([process.execPath, checker, ...args], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });

    // --files stops consuming at --base
    const reordered = run([
      "--files",
      "apps/web/src/lib/lock.ts",
      "--base",
      "HEAD~1",
      "--head",
      "HEAD",
    ]);
    expect(reordered.exitCode).toBe(1);
    expect(reordered.stdout.toString()).toContain("locks-fail-open");

    // Missing / flag-prefixed / unknown flags all fail with exit 1
    for (const badArgs of [
      ["--base"],
      ["--base", "--files", "apps/web/src/lib/lock.ts"],
      ["--head"],
      ["--head", "--files", "apps/web/src/lib/lock.ts"],
      ["--files"],
      ["--files", "--base", "HEAD"],
      ["--unknown"],
    ]) {
      const res = run(badArgs);
      expect(res.exitCode).toBe(1);
      expect(res.stderr.toString()).toContain("❌");
    }
  });

  it("suppresses lock-map-fallback with a single declaration-line reasoned ignore, not an empty reason", () => {
    const ignored = [
      "const fallbackLocks = new Map<string, Promise<void>>(); // cross-context-fallback-ok: single-tab preview cache",
      "export function run(k: string, fn: () => Promise<void>) {",
      "  if (navigator.locks) return navigator.locks.request(k, fn);",
      "  const prev = fallbackLocks.get(k) ?? Promise.resolve();",
      "  fallbackLocks.set(k, prev.then(fn));",
      "}",
    ].join("\n");
    expect(rules(ignored)).toEqual([]);

    const emptyReason = [
      "const fallbackLocks = new Map<string, Promise<void>>(); // cross-context-fallback-ok:",
      "export function run(k: string, fn: () => Promise<void>) {",
      "  if (navigator.locks) return navigator.locks.request(k, fn);",
      "  const prev = fallbackLocks.get(k) ?? Promise.resolve();",
      "  fallbackLocks.set(k, prev.then(fn));",
      "}",
    ].join("\n");
    expect(rules(emptyReason)).toContain("lock-map-fallback");
  });

  it("catches fail-open else branches even when the then branch does not return", () => {
    expect(
      rules(`
        export async function run(k: string, fn: () => Promise<void>) {
          if (navigator.locks) {
            await navigator.locks.request(k, fn);
          } else {
            await fn();
          }
        }
      `),
    ).toContain("locks-fail-open");

    expect(
      rules(`
        export function probe(openChannel: () => BroadcastChannel | null) {
          const ch = openChannel();
          if (ch) {
            ch.postMessage("who");
          } else {
            return "free";
          }
          return "unknown";
        }
      `),
    ).toContain("broadcast-channel-fail-open");
  });

  it("does not false-positive on unrelated bare navigator checks in files that also use navigator.locks", () => {
    const clipboardAndUserAgent = `
      export function withLock(k: string, fn: () => Promise<void>) {
        if (!navigator.locks) throw new Error("locks-unavailable");
        return navigator.locks.request(k, fn);
      }
      export function hasClipboard() {
        if (typeof navigator === "undefined") return false;
        return Boolean(navigator.clipboard);
      }
      export function isMobileAgent() {
        if (!navigator || !navigator.userAgent) return false;
        return /Mobile/.test(navigator.userAgent);
      }
    `;
    expect(rules(clipboardAndUserAgent)).toEqual([]);
  });

  it("catches unbraced switch case and default clause fallthroughs", () => {
    expect(
      rules(`
        export function dispatch(mode: string, k: string, fn: () => Promise<void>) {
          switch (mode) {
            case "a":
              if (navigator.locks) return navigator.locks.request(k, fn);
              return fn();
            default:
              throw new Error("unknown");
          }
        }
      `),
    ).toContain("locks-fail-open");

    expect(
      rules(`
        export function probe(mode: string, openChannel: () => BroadcastChannel | null) {
          switch (mode) {
            default:
              const ch = openChannel();
              if (ch) return "held";
              return "free";
          }
        }
      `),
    ).toContain("broadcast-channel-fail-open");
  });

  it("catches else-if chains for navigator.locks and BroadcastChannel", () => {
    expect(
      rules(
        `export function run(skip: boolean, k: string, fn: () => Promise<void>) {
          if (skip) return Promise.resolve();
          else if (!navigator.locks) return fn();
          return navigator.locks.request(k, fn);
        }`,
      ),
    ).toContain("locks-fail-open");
    expect(
      rules(
        `export function run(skip: boolean, k: string, fn: () => Promise<void>) {
          if (skip) return Promise.resolve();
          else if (navigator.locks) { return navigator.locks.request(k, fn); }
          else { return fn(); }
        }`,
      ),
    ).toContain("locks-fail-open");
    expect(
      rules(
        `export function probe(skip: boolean, openChannel: () => BroadcastChannel | null) {
          const ch = openChannel();
          if (skip) return "unknown";
          else if (ch) { ch.postMessage("who"); }
          else { return "free"; }
          return "unknown";
        }`,
      ),
    ).toContain("broadcast-channel-fail-open");
  });

  it("catches bare navigator guards when locks appear in thenStatement or ternary branches", () => {
    expect(
      rules(
        `export function run(k: string, fn: () => Promise<void>) {
          if (typeof navigator !== "undefined") { return navigator.locks.request(k, fn); }
          else { return fn(); }
        }`,
      ),
    ).toContain("locks-fail-open");
    expect(
      rules(
        `export function run(k: string, fn: () => Promise<void>) {
          return typeof navigator === "undefined" ? fn() : navigator.locks.request(k, fn);
        }`,
      ),
    ).toContain("locks-fail-open");
  });
});
