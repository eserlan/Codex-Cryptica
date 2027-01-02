import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import {
  findCoLocatedTests,
  findDirectoryContractTests,
  findHelpCorpusTests,
  getLocalTestEnv,
  getWorkspaceTestInvocation,
  groupTestsByWorkspace,
  isUnitTestFile,
  resolveWorkspaceCommand,
  runWorkspaceGroups,
} from "./test-changed.mjs";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("test-changed", () => {
  test("finds test file directly if given a test file", () => {
    const tests = findCoLocatedTests("scripts/test-changed.test.ts");
    expect(tests).toContain("scripts/test-changed.test.ts");
  });

  test("finds co-located test for a component", () => {
    const tests = findCoLocatedTests(
      "apps/web/src/lib/components/generators/GeneratorConfigForm.svelte",
    );
    expect(tests).toContain(
      "apps/web/src/lib/components/generators/GeneratorConfigForm.test.ts",
    );
  });

  test("finds test in adjacent tests/ directory when file is under src/", () => {
    const tests = findCoLocatedTests("packages/adventure-engine/src/core.ts");
    expect(tests).toContain("packages/adventure-engine/tests/core.test.ts");
  });

  test("groups test files into their respective workspaces", () => {
    const files = [
      "apps/web/src/foo.test.ts",
      "packages/schema/src/bar.test.ts",
      "scripts/baz.test.ts",
    ];
    const groups = groupTestsByWorkspace(files);
    expect(groups.get("apps/web")).toEqual(["apps/web/src/foo.test.ts"]);
    expect(groups.get("packages/schema")).toEqual([
      "packages/schema/src/bar.test.ts",
    ]);
    expect(groups.get("root")).toEqual(["scripts/baz.test.ts"]);
  });

  test("groups nested app tests by their package root", () => {
    const file =
      "apps/workers/oracle-proxy/src/llm/adaptors/gemini-adaptor.test.ts";
    const groups = groupTestsByWorkspace([file]);

    expect(groups.get("apps/workers/oracle-proxy")).toEqual([file]);
  });

  test("excludes Playwright specs from unit-test targets", () => {
    expect(isUnitTestFile("apps/web/tests/bulk-labels.spec.ts")).toBe(false);
    expect(isUnitTestFile("apps/web\\tests\\bulk-labels.spec.ts")).toBe(false);
  });

  test("keeps vitest and bun test files as unit-test targets", () => {
    expect(isUnitTestFile("apps/web/src/lib/foo.test.ts")).toBe(true);
    expect(isUnitTestFile("packages/adventure-engine/tests/core.test.ts")).toBe(
      true,
    );
  });

  test("runs workspace tests through the workspace's declared test script", () => {
    expect(
      getWorkspaceTestInvocation("packages/ai-engine", "@codex/ai-engine", [
        "packages/ai-engine/src/example.test.ts",
      ]),
    ).toEqual({
      cwd: "packages/ai-engine",
      args: [
        "run",
        "--filter",
        "@codex/ai-engine",
        "test",
        "--",
        "src/example.test.ts",
      ],
    });
  });

  test("runs root-level tests with Bun's root test command", () => {
    expect(
      getWorkspaceTestInvocation("root", "", [
        "scripts/sync-help-generators.test.ts",
      ]),
    ).toEqual({
      cwd: ".",
      args: ["test", "scripts/sync-help-generators.test.ts"],
    });
  });

  test("caps vitest workers at half the cores for local runs", () => {
    expect(getLocalTestEnv({}, 4)).toEqual({ VITEST_MAX_WORKERS: "2" });
    expect(getLocalTestEnv({}, 1)).toEqual({ VITEST_MAX_WORKERS: "1" });
  });

  test("leaves CI and explicit worker overrides untouched", () => {
    expect(getLocalTestEnv({ CI: "true" }, 8)).toEqual({});
    expect(getLocalTestEnv({ VITEST_MAX_WORKERS: "6" }, 8)).toEqual({});
  });

  test("runs local workspace groups serially and CI groups in parallel", async () => {
    const groups = new Map([
      ["apps/web", ["apps/web/src/example.test.ts"]],
      ["packages/ai-engine", ["packages/ai-engine/src/example.test.ts"]],
    ]);
    const measureConcurrency = async (parallel: boolean) => {
      let active = 0;
      let maximum = 0;
      const run = async () => {
        active += 1;
        maximum = Math.max(maximum, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
        return true;
      };

      await runWorkspaceGroups(groups, run, parallel);
      return maximum;
    };

    expect(await measureConcurrency(false)).toBe(1);
    expect(await measureConcurrency(true)).toBe(2);
  });

  test("resolves buffered commands for apps/web, packages, mcp-relay, help-engine, and root", () => {
    const webCmd = resolveWorkspaceCommand(
      "apps/web",
      ["apps/web/src/lib/foo.test.ts"],
      "/repo",
    );
    expect(webCmd).toEqual({
      cmd: "bunx",
      args: ["vitest", "run", "src/lib/foo.test.ts"],
      cwd: "/repo/apps/web",
    });

    const relayCmd = resolveWorkspaceCommand(
      "apps/workers/mcp-relay",
      ["apps/workers/mcp-relay/pause-on-vault-switch.contract.test.js"],
      process.cwd(),
    );
    expect(relayCmd).toEqual({
      cmd: "bun",
      args: [
        "run",
        "--filter",
        "@codex/mcp-relay",
        "test",
        "--",
        "pause-on-vault-switch.contract.test.js",
      ],
      cwd: join(process.cwd(), "apps/workers/mcp-relay"),
    });

    const helpCmd = resolveWorkspaceCommand(
      "packages/help-engine",
      ["packages/help-engine/tests/help-corpus.test.ts"],
      process.cwd(),
    );
    expect(helpCmd).toEqual({
      cmd: "bun",
      args: [
        "run",
        "--filter",
        "help-engine",
        "test",
        "--",
        "tests/help-corpus.test.ts",
      ],
      cwd: join(process.cwd(), "packages/help-engine"),
    });

    const rootCmd = resolveWorkspaceCommand(
      "root",
      ["scripts/test-changed.test.ts"],
      "/repo",
    );
    expect(rootCmd).toEqual({
      cmd: "bun",
      args: ["test", "scripts/test-changed.test.ts"],
      cwd: "/repo",
    });
  });

  test("throws when resolving an unknown package workspace without package.json", () => {
    expect(() =>
      resolveWorkspaceCommand(
        "packages/does-not-exist",
        ["packages/does-not-exist/foo.test.ts"],
        "/repo",
      ),
    ).toThrow();
  });

  test("fans out Help content edits to help-engine tests and help-registry.test.ts without affecting unrelated markdown", () => {
    const helpTests = findCoLocatedTests(
      "apps/web/src/lib/content/help/cloud-backup.md",
    );
    expect(helpTests).toContain(
      "packages/help-engine/tests/help-corpus.test.ts",
    );
    expect(helpTests).toContain(
      "packages/help-engine/tests/front-matter.test.ts",
    );
    expect(helpTests).toContain(
      "apps/web/src/lib/content/help-registry.test.ts",
    );

    expect(findHelpCorpusTests("docs/local-pr-checks.md")).toEqual([]);
    expect(findCoLocatedTests("docs/local-pr-checks.md")).toEqual([]);

    // Synthetic root without packages/help-engine/tests does not throw
    const emptyRoot = mkdtempSync(join(tmpdir(), "test-changed-empty-"));
    tempDirs.push(emptyRoot);
    expect(
      findHelpCorpusTests(
        "apps/web/src/lib/content/help/deleted-guide.md",
        emptyRoot,
      ),
    ).toEqual([]);
  });

  test("fans out mcp-relay production edits to co-located contract tests and isolates chat-bridge vs cloud-backup families", () => {
    const relayTests = findCoLocatedTests("apps/workers/mcp-relay/paused.js");
    expect(relayTests).toContain(
      "apps/workers/mcp-relay/pause-on-vault-switch.contract.test.js",
    );
    expect(relayTests).toContain(
      "apps/workers/mcp-relay/grants.contract.test.js",
    );

    // Passing an already-test file returns only itself without fanning out
    expect(
      findCoLocatedTests(
        "apps/workers/mcp-relay/pause-on-vault-switch.contract.test.js",
      ),
    ).toEqual([
      "apps/workers/mcp-relay/pause-on-vault-switch.contract.test.js",
    ]);

    // Same-family isolation in apps/web/src/lib/services/
    const chatBridgeTests = findCoLocatedTests(
      "apps/web/src/lib/services/chat-bridge-background.ts",
    );
    expect(chatBridgeTests).toContain(
      "apps/web/src/lib/services/chat-bridge-background.contract.test.ts",
    );
    expect(chatBridgeTests).toContain(
      "apps/web/src/lib/services/chat-bridge-inactive-source.contract.test.ts",
    );
    expect(chatBridgeTests).not.toContain(
      "apps/web/src/lib/services/cloud-backup-upload.contract.test.ts",
    );

    // Temp fixture for cloud-backup production edit vs chat-bridge contracts
    const root = mkdtempSync(join(tmpdir(), "test-changed-contracts-"));
    tempDirs.push(root);
    const servicesDir = join(root, "apps/web/src/lib/services");
    mkdirSync(servicesDir, { recursive: true });
    writeFileSync(join(servicesDir, "cloud-backup-payload.ts"), "export {};\n");
    writeFileSync(
      join(servicesDir, "cloud-backup-upload.contract.test.ts"),
      "export {};\n",
    );
    writeFileSync(
      join(servicesDir, "chat-bridge-background.contract.test.ts"),
      "export {};\n",
    );

    expect(
      findDirectoryContractTests(
        "apps/web/src/lib/services/cloud-backup-payload.ts",
        root,
      ),
    ).toEqual([
      "apps/web/src/lib/services/cloud-backup-upload.contract.test.ts",
    ]);

    // Deleted file in missing directory does not throw
    expect(
      findCoLocatedTests(
        "apps/web/src/lib/missing/chat-bridge-deleted.ts",
        root,
      ),
    ).toEqual([]);
  });
});
