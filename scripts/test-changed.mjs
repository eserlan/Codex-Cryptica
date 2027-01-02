#!/usr/bin/env node

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { availableParallelism, setPriority } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import {
  getChangedFiles,
  parseGateCliArgs,
  runBufferedCommand,
} from "./lint-changed.mjs";

const TEST_EXTENSIONS = [".test.ts", ".spec.ts", ".test.js", ".spec.js"];
const HELP_CONTENT_PREFIX = "apps/web/src/lib/content/help/";
const HELP_ENGINE_TESTS_DIR = "packages/help-engine/tests";
const HELP_REGISTRY_TEST = "apps/web/src/lib/content/help-registry.test.ts";
const MCP_RELAY_DIR = "apps/workers/mcp-relay";

export function findHelpCorpusTests(filePath, root = process.cwd()) {
  const normalized = filePath.replace(/\\/g, "/");
  if (!normalized.startsWith(HELP_CONTENT_PREFIX)) return [];

  const tests = [];
  const helpTestsDir = resolve(root, HELP_ENGINE_TESTS_DIR);
  if (existsSync(helpTestsDir)) {
    for (const entry of readdirSync(helpTestsDir).sort()) {
      if (entry.endsWith(".test.ts")) {
        tests.push(`${HELP_ENGINE_TESTS_DIR}/${entry}`);
      }
    }
  }
  if (existsSync(resolve(root, HELP_REGISTRY_TEST))) {
    tests.push(HELP_REGISTRY_TEST);
  }
  return tests;
}

export function findDirectoryContractTests(filePath, root = process.cwd()) {
  const normalized = filePath.replace(/\\/g, "/");
  if (TEST_EXTENSIONS.some((ext) => normalized.endsWith(ext))) return [];

  const dir = dirname(normalized).replace(/\\/g, "/");
  const name = basename(normalized);

  let familyPrefix = null;
  if (dir === MCP_RELAY_DIR && /\.(js|ts|mjs)$/.test(name)) {
    familyPrefix = "";
  } else if (
    /^(apps|packages)\//.test(normalized) &&
    /\.(ts|js|mjs|cjs|svelte)$/.test(name)
  ) {
    const familyMatch = name.match(/^(chat-bridge|cloud-backup)/);
    if (familyMatch) familyPrefix = familyMatch[1];
  }

  if (familyPrefix === null) return [];
  const absDir = resolve(root, dir);
  if (!existsSync(absDir)) return [];

  const tests = [];
  for (const entry of readdirSync(absDir).sort()) {
    if (
      /\.contract\.test\.(ts|js)$/.test(entry) &&
      (familyPrefix === "" || entry.startsWith(familyPrefix))
    ) {
      tests.push(`${dir}/${entry}`);
    }
  }
  return tests;
}

export function findCoLocatedTests(filePath, root = process.cwd()) {
  const tests = [];
  const normalized = filePath.replace(/\\/g, "/");

  // If it's already a test file
  if (TEST_EXTENSIONS.some((ext) => normalized.endsWith(ext))) {
    if (existsSync(resolve(root, normalized))) {
      tests.push(normalized);
    }
    return tests;
  }

  const pushUnique = (candidate) => {
    if (!tests.includes(candidate)) tests.push(candidate);
  };

  // Check possible co-located test extensions
  const withoutExt = normalized.replace(/\.(svelte|ts|js|tsx|jsx)$/, "");
  for (const ext of TEST_EXTENSIONS) {
    const candidate = `${withoutExt}${ext}`;
    if (existsSync(resolve(root, candidate))) {
      pushUnique(candidate);
    }
  }

  // Check tests/ or test/ directory counterparts when file is under src/
  if (normalized.includes("/src/")) {
    for (const testDir of ["/tests/", "/test/"]) {
      const candDir = normalized.replace("/src/", testDir);
      const candWithoutExt = candDir.replace(/\.(svelte|ts|js|tsx|jsx)$/, "");
      for (const ext of TEST_EXTENSIONS) {
        const candidate = `${candWithoutExt}${ext}`;
        if (existsSync(resolve(root, candidate))) {
          pushUnique(candidate);
        }
      }
    }
  }

  // Handle SvelteKit route files like +page.svelte / +layout.svelte
  const parts = normalized.split("/");
  const filename = parts[parts.length - 1];
  const dir = dirname(normalized);

  if (filename === "+page.svelte" || filename === "+page.ts") {
    for (const pattern of [
      "page.route.test.ts",
      "page.test.ts",
      "page.load.test.ts",
      "+page.test.ts",
    ]) {
      const candidate = join(dir, pattern).replace(/\\/g, "/");
      if (existsSync(resolve(root, candidate))) {
        pushUnique(candidate);
      }
    }
  } else if (filename === "+layout.svelte" || filename === "+layout.ts") {
    for (const pattern of [
      "layout.route.test.ts",
      "layout.test.ts",
      "+layout.test.ts",
    ]) {
      const candidate = join(dir, pattern).replace(/\\/g, "/");
      if (existsSync(resolve(root, candidate))) {
        pushUnique(candidate);
      }
    }
  }

  for (const candidate of findHelpCorpusTests(normalized, root)) {
    pushUnique(candidate);
  }
  for (const candidate of findDirectoryContractTests(normalized, root)) {
    pushUnique(candidate);
  }

  return tests;
}

export function groupTestsByWorkspace(testFiles, root = process.cwd()) {
  const groups = new Map();

  for (const file of testFiles) {
    const normalized = file.replace(/\\/g, "/");
    let workspace = "root";

    const parts = normalized.split("/");
    if (parts[0] === "apps" || parts[0] === "packages") {
      for (let length = 2; length < parts.length; length += 1) {
        const candidate = parts.slice(0, length).join("/");
        if (existsSync(resolve(root, candidate, "package.json"))) {
          workspace = candidate;
        }
      }
    }

    if (!groups.has(workspace)) {
      groups.set(workspace, []);
    }
    groups.get(workspace).push(normalized);
  }

  return groups;
}

/**
 * Playwright E2E specs live in apps/web/tests and run in their own CI job.
 * Handing one to vitest fails with "No test files found", so they are not
 * unit-test targets.
 */
export function isUnitTestFile(file) {
  return !file.replace(/\\/g, "/").startsWith("apps/web/tests/");
}

export function getWorkspaceTestInvocation(workspace, packageName, files) {
  if (workspace === "root") {
    return { cwd: ".", args: ["test", ...files] };
  }

  const workspacePath = workspace.replace(/\\/g, "/");
  const relativeFiles = files.map((file) =>
    relative(workspacePath, file).replace(/\\/g, "/"),
  );
  return {
    cwd: workspacePath,
    args: ["run", "--filter", packageName, "test", "--", ...relativeFiles],
  };
}

export function resolveWorkspaceCommand(workspace, files, cwd) {
  if (workspace === "apps/web") {
    const relativeFiles = files.map((file) =>
      relative("apps/web", file).replace(/\\/g, "/"),
    );
    return {
      cmd: "bunx",
      args: ["vitest", "run", ...relativeFiles],
      cwd: resolve(cwd, "apps/web"),
    };
  }

  if (workspace === "root") {
    const invocation = getWorkspaceTestInvocation(workspace, "", files);
    return {
      cmd: "bun",
      args: invocation.args,
      cwd: resolve(cwd, invocation.cwd),
    };
  }

  const manifestPath = resolve(cwd, workspace, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const invocation = getWorkspaceTestInvocation(
    workspace,
    manifest.name,
    files,
  );
  return {
    cmd: "bun",
    args: invocation.args,
    cwd: resolve(cwd, invocation.cwd),
  };
}

async function runWorkspaceTests(workspace, files, cwd) {
  const {
    cmd,
    args,
    cwd: runCwd,
  } = resolveWorkspaceCommand(workspace, files, cwd);
  const result = await runBufferedCommand(workspace, cmd, args, runCwd);
  if (result.output.trim()) {
    console.log(result.output.trimEnd());
  }
  if (result.ok) {
    console.log(`✅ ${workspace} tests passed.`);
    return true;
  }
  console.error(`❌ ${workspace} tests failed.`);
  return false;
}

export async function runWorkspaceGroups(
  workspaceGroups,
  runWorkspace,
  parallel = Boolean(process.env.CI),
) {
  const entries = Array.from(workspaceGroups.entries());
  if (parallel) {
    return Promise.all(
      entries.map(([workspace, files]) => runWorkspace(workspace, files)),
    );
  }

  const results = [];
  for (const [workspace, files] of entries) {
    results.push(await runWorkspace(workspace, files));
  }
  return results;
}

/**
 * Local runs share the machine with an editor and browser, so cap vitest at
 * half the cores and drop the test processes' scheduling priority (children
 * inherit it). CI keeps full parallelism; an explicit VITEST_MAX_WORKERS wins.
 */
export function getLocalTestEnv(
  env = process.env,
  cores = availableParallelism(),
) {
  if (env.CI || env.VITEST_MAX_WORKERS) return {};
  return { VITEST_MAX_WORKERS: String(Math.max(1, Math.floor(cores / 2))) };
}

function throttleLocalRun() {
  Object.assign(process.env, getLocalTestEnv());
  if (process.env.CI) return;
  try {
    setPriority(10);
  } catch {
    // Not permitted on every platform; running at normal priority is fine.
  }
}

export async function runTestChanged({
  base,
  head = "HEAD",
  committedOnly = false,
  cwd = process.cwd(),
} = {}) {
  const changedFiles = getChangedFiles({ base, head, committedOnly, cwd });
  const testFilesSet = new Set();

  for (const file of changedFiles) {
    const found = findCoLocatedTests(file, cwd);
    for (const t of found) {
      testFilesSet.add(t);
    }
  }

  const allTestFiles = Array.from(testFilesSet).filter(isUnitTestFile);

  if (allTestFiles.length === 0) {
    console.log("✨ No test files affected by changed files.");
    return true;
  }

  console.log(`🔍 Found ${allTestFiles.length} affected test file(s):`);
  for (const file of allTestFiles) {
    console.log(`  - ${file}`);
  }

  const workspaceGroups = groupTestsByWorkspace(allTestFiles, cwd);
  for (const [workspace, files] of workspaceGroups.entries()) {
    console.log(
      `\n🧪 Running tests for ${workspace} (${files.length} test file(s))...`,
    );
  }

  const results = await runWorkspaceGroups(
    workspaceGroups,
    (workspace, files) => runWorkspaceTests(workspace, files, cwd),
  );

  return results.every(Boolean);
}

if (import.meta.main) {
  const { committedOnly, base, head } = parseGateCliArgs();

  throttleLocalRun();
  const success = await runTestChanged({ base, head, committedOnly });
  if (!success) {
    process.exit(1);
  }
}
