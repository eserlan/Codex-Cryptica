import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "bun:test";
import {
  checkConcurrencySource,
  isConcurrencyTargetPath,
} from "./check-concurrency-patterns.mjs";

const checker = fileURLToPath(
  new URL("./check-concurrency-patterns.mjs", import.meta.url),
);

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const rules = (source: string, file = "apps/web/src/lib/services/example.ts") =>
  checkConcurrencySource(source, file).map((problem) => problem.rule);

describe("check-concurrency-patterns", () => {
  it("flags module-local Map lock fallbacks alongside navigator.locks", () => {
    expect(
      rules(`
        const fallbackVaultLocks = new Map<string, Promise<void>>();
        export async function withLock(id: string, operation: () => Promise<void>) {
          if (navigator.locks) return navigator.locks.request(id, operation);
          const prev = fallbackVaultLocks.get(id) ?? Promise.resolve();
          fallbackVaultLocks.set(id, prev.then(operation));
        }
      `),
    ).toContain("lock-map-fallback");

    expect(
      rules(
        `
        const inMemoryLockMap = new Map();
        export async function run(id, fn) {
          if (navigator?.locks?.request) return navigator.locks.request(id, fn);
          return inMemoryLockMap.get(id);
        }
      `,
        "apps/workers/mcp-relay/lock.js",
      ),
    ).toContain("lock-map-fallback");
  });

  it("flags navigator.locks unavailability guards, fallthroughs, ternaries, and catches that fail open", () => {
    const failOpenCases = [
      `export function run(k: string, operation: () => Promise<void>) {
        if (!navigator.locks) return operation();
        return navigator.locks.request(k, operation);
      }`,
      `export function run(k: string, fn: () => Promise<void>) {
        if (typeof navigator === "undefined" || !navigator?.locks) {
          return fn();
        }
        return navigator.locks.request(k, fn);
      }`,
      `export function run(locks: LockManager | undefined, k: string, callback: () => Promise<void>) {
        if (!locks || typeof locks.request !== "function") return callback();
        return locks.request(k, callback);
      }`,
      `export function run(k: string, fn: () => Promise<void>) {
        if (navigator.locks) {
          return navigator.locks.request(k, fn);
        }
        return fn();
      }`,
      `export function run(k: string, fn: () => Promise<void>) {
        return navigator.locks ? navigator.locks.request(k, fn) : fn();
      }`,
      `export async function run(k: string, fn: () => Promise<void>) {
        try {
          return await navigator.locks.request(k, fn);
        } catch {
          return fn();
        }
      }`,
      `export function run(k: string, operation: () => Promise<void>) {
        return navigator.locks.request(k, operation).catch(() => operation());
      }`,
      `export function isHeld(k: string) {
        if (!navigator.locks) return false;
        return navigator.locks.request(k, () => true);
      }`,
    ];

    for (const source of failOpenCases) {
      expect(rules(source)).toContain("locks-fail-open");
    }
  });

  it("flags BroadcastChannel guards and catch blocks that assert lock freedom", () => {
    const failOpenCases = [
      `export function probe() {
        if (typeof BroadcastChannel === "undefined") return false;
        const ch = new BroadcastChannel("x");
        return true;
      }`,
      `export function probe() {
        if (typeof BroadcastChannel === "undefined") return "free";
        const ch = new BroadcastChannel("x");
        return "held";
      }`,
      `export function probe(openChannel: () => BroadcastChannel | null) {
        const channel = openChannel();
        if (!channel) return "not-held";
        return "held";
      }`,
      `export function probe(openChannel: () => BroadcastChannel | null) {
        const channel = openChannel();
        if (!channel) return { held: false };
        return { held: true };
      }`,
      `export function probe(openChannel: () => BroadcastChannel) {
        try {
          const channel = openChannel();
          channel.postMessage("who");
          return "held";
        } catch {
          return "free";
        }
      }`,
      `export function probe() {
        return typeof BroadcastChannel === "undefined" ? false : Boolean(new BroadcastChannel("x"));
      }`,
    ];

    for (const source of failOpenCases) {
      expect(rules(source)).toContain("broadcast-channel-fail-open");
    }
  });

  it("ignores comments, safe patterns, durable fallbacks, and notification channels (0 false positives)", () => {
    // Comments mentioning forbidden patterns must not trigger
    expect(
      rules(`
        // if (!navigator.locks) return operation();
        /* const fallbackLocks = new Map<string, Promise<void>>();
           if (typeof BroadcastChannel === "undefined") return "free"; */
        export const ok = true;
      `),
    ).toEqual([]);

    // Unrelated Maps (AbortController, strings)
    expect(
      rules(`
        const controllers = new Map<string, AbortController>();
        export function init() {
          const ch = new BroadcastChannel("events");
          return controllers.size;
        }
      `),
    ).toEqual([]);

    // Durable IndexedDB lock fallback + pre-lock pendingWrites (vault-config.ts shape)
    expect(
      rules(`
        const withBrowserLock = async (name: string, operation: () => Promise<void>) => {
          if (typeof navigator !== "undefined" && navigator.locks) {
            return navigator.locks.request(name, () => operation());
          }
          return withIndexedDbLock(name, operation);
        };
        export function createUpdater() {
          const pendingWrites = new Map<string, Promise<void>>();
          return (id: string) => {
            const prev = pendingWrites.get(id) ?? Promise.resolve();
            pendingWrites.set(id, prev.then(() => withBrowserLock(id, async () => {})));
          };
        }
      `),
    ).toEqual([]);

    // Fail-closed Web Lock (adventure-package-pin-lock.ts shape)
    expect(
      rules(`
        export async function withPinLock<T>(id: string, operation: () => Promise<T>) {
          if (typeof navigator === "undefined" || !navigator.locks) {
            throw new Error("adventure-package-pin-lock-unavailable");
          }
          return navigator.locks.request(id, operation);
        }
      `),
    ).toEqual([]);

    // Fail-closed BroadcastChannel probe (chat-bridge-tab-handoff.ts shape)
    expect(
      rules(`
        export async function probe(openChannel: () => BroadcastChannel | null) {
          let channel: BroadcastChannel | null = null;
          try {
            channel = openChannel();
          } catch {
            return "unknown";
          }
          if (!channel) return "unknown";
          return new Promise((resolve) => {
            const timer = setTimeout(() => resolve("free"), 400);
            try {
              channel!.postMessage("who");
            } catch {
              clearTimeout(timer);
              resolve("unknown");
            }
          });
        }
      `),
    ).toEqual([]);

    // Notification-only BroadcastChannel patterns
    expect(
      rules(`
        export function notify(openChannel: () => BroadcastChannel | null) {
          if (typeof BroadcastChannel === "undefined") return () => undefined;
          let channel: BroadcastChannel | null = null;
          try {
            channel = openChannel();
          } catch {
            return null;
          }
          if (!channel) return;
          try {
            channel.postMessage({ type: "ping" });
          } catch {
            // ignore restricted context
          }
        }
      `),
    ).toEqual([]);
  });

  it("honours cross-context-fallback-ok and ui-check-ignore only with non-empty reasons", () => {
    const flagged = `if (!navigator.locks) return operation();`;

    expect(
      rules(
        `${flagged} // cross-context-fallback-ok: single-tab preview cache`,
      ),
    ).toEqual([]);
    expect(
      rules(
        `// cross-context-fallback-ok: single-tab preview cache\n${flagged}`,
      ),
    ).toEqual([]);
    expect(
      rules(`/* ui-check-ignore: approved single-tab scope */\n${flagged}`),
    ).toEqual([]);

    // Empty reason must NOT silence the finding
    expect(rules(`// cross-context-fallback-ok:\n${flagged}`)).toEqual([
      "locks-fail-open",
    ]);
    expect(rules(`// ui-check-ignore:   \n${flagged}`)).toEqual([
      "locks-fail-open",
    ]);
    expect(
      rules(
        `const s = "cross-context-fallback-ok: not a comment";\n${flagged}`,
      ),
    ).toEqual(["locks-fail-open"]);
  });

  it("filters production vs test/mock paths and runs diff-scoped via CLI", () => {
    expect(isConcurrencyTargetPath("apps/workers/mcp-relay/paused.js")).toBe(
      true,
    );
    expect(
      isConcurrencyTargetPath("apps/web/src/lib/components/Modal.svelte"),
    ).toBe(true);
    expect(isConcurrencyTargetPath("packages/runtime/src/index.ts")).toBe(true);
    expect(
      isConcurrencyTargetPath("apps/web/src/tests/mocks/web-locks.ts"),
    ).toBe(false);
    expect(
      isConcurrencyTargetPath(
        "apps/workers/mcp-relay/pause-on-vault-switch.contract.test.js",
      ),
    ).toBe(false);
    expect(
      isConcurrencyTargetPath("scripts/check-concurrency-patterns.mjs"),
    ).toBe(false);

    const dir = mkdtempSync(join(tmpdir(), "concurrency-check-cli-"));
    tempDirs.push(dir);
    execFileSync("git", ["init", "-q"], { cwd: dir });
    mkdirSync(join(dir, "apps/web/src/lib"), { recursive: true });
    const file = join(dir, "apps/web/src/lib/lock.ts");
    writeFileSync(
      file,
      [
        "const fallbackLocks = new Map<string, Promise<void>>();",
        "export async function withLock(k: string, fn: () => Promise<void>) {",
        "  if (navigator.locks) return navigator.locks.request(k, fn);",
        "  return fallbackLocks.get(k);",
        "}",
        "export const version = 1;",
        "",
      ].join("\n"),
    );
    execFileSync("git", ["add", "apps/web/src/lib/lock.ts"], { cwd: dir });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.com",
        "commit",
        "-qm",
        "base",
      ],
      { cwd: dir },
    );

    // Editing an unrelated line does not flag the pre-existing fallbackLocks
    writeFileSync(
      file,
      [
        "const fallbackLocks = new Map<string, Promise<void>>();",
        "export async function withLock(k: string, fn: () => Promise<void>) {",
        "  if (navigator.locks) return navigator.locks.request(k, fn);",
        "  return fallbackLocks.get(k);",
        "}",
        "export const version = 2;",
        "",
      ].join("\n"),
    );
    const cleanRun = Bun.spawnSync(
      [
        process.execPath,
        checker,
        "--base",
        "HEAD",
        "--files",
        "apps/web/src/lib/lock.ts",
      ],
      { cwd: dir, stdout: "pipe", stderr: "pipe" },
    );
    expect(cleanRun.exitCode).toBe(0);

    // Adding a new unannotated fail-open line fails
    writeFileSync(
      file,
      [
        "export async function withNewLock(k: string, fn: () => Promise<void>) {",
        "  if (!navigator.locks) return fn();",
        "  return navigator.locks.request(k, fn);",
        "}",
        "",
      ].join("\n"),
    );
    const failRun = Bun.spawnSync(
      [
        process.execPath,
        checker,
        "--base",
        "HEAD",
        "--files",
        "apps/web/src/lib/lock.ts",
      ],
      { cwd: dir, stdout: "pipe", stderr: "pipe" },
    );
    expect(failRun.exitCode).toBe(1);
    expect(failRun.stdout.toString()).toContain("locks-fail-open");
  });
});
