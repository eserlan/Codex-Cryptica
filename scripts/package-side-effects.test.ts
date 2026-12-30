import { afterEach, describe, expect, it } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const PACKAGES_DIR = path.join(REPO_ROOT, "packages");
const WEB_MANIFEST_PATH = path.join(REPO_ROOT, "apps/web/package.json");

const EXPECTED_EXPLICIT_SIDE_EFFECTS: Record<string, string[]> = {
  "ai-engine": ["./src/interaction-session.ts"],
  "gdrive-sync": ["./src/gdrive-sync.worker.ts", "./src/gdrive-auth.ts"],
  "graph-engine": ["./src/layout.worker.ts"],
  "stat-sheet-engine": [
    "./src/rules-sources/esser-manifest.ts",
    "./src/rules-sources/bfrd-manifest.ts",
  ],
};

const SOURCE_FILE_RE = /\.(ts|js|mjs|cjs)$/;
const TEST_FILE_RE = /\.(test|spec)\.(ts|js|mjs|cjs)$/;
const IGNORED_DIRS = new Set(["node_modules", "tests", "test", "__tests__"]);

const TOP_LEVEL_SIDE_EFFECT_KINDS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.ExpressionStatement,
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.TryStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.SwitchStatement,
  ts.SyntaxKind.ThrowStatement,
  ts.SyntaxKind.WithStatement,
  ts.SyntaxKind.DebuggerStatement,
  ts.SyntaxKind.LabeledStatement,
]);

function normalizeRelPath(relPath: string): string {
  return relPath.replace(/\\/g, "/").replace(/^\.\//, "");
}

function isNonTestSourceFile(name: string): boolean {
  return (
    SOURCE_FILE_RE.test(name) &&
    !TEST_FILE_RE.test(name) &&
    !name.endsWith(".d.ts")
  );
}

function collectSourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(fullPath));
    } else if (isNonTestSourceFile(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

export interface TopLevelSideEffect {
  file: string;
  kind: string;
  preview: string;
}

function inspectStatement(
  stmt: ts.Statement,
  sourceFile: ts.SourceFile,
  relFile: string,
): TopLevelSideEffect | null {
  if (ts.isImportDeclaration(stmt) && !stmt.importClause) {
    return {
      file: relFile,
      kind: "BareImport",
      preview: stmt.getText(sourceFile).slice(0, 80),
    };
  }
  if (TOP_LEVEL_SIDE_EFFECT_KINDS.has(stmt.kind)) {
    return {
      file: relFile,
      kind: ts.SyntaxKind[stmt.kind],
      preview: stmt.getText(sourceFile).slice(0, 80).replace(/\s+/g, " "),
    };
  }
  if (
    ts.isClassDeclaration(stmt) &&
    stmt.members.some((m) => ts.isClassStaticBlockDeclaration(m))
  ) {
    return {
      file: relFile,
      kind: "ClassStaticBlockDeclaration",
      preview: stmt.name?.text ?? "anonymous class static block",
    };
  }
  return null;
}

/**
 * Inspects a TypeScript/JavaScript source file for top-level statements that
 * execute code on module evaluation rather than merely declaring bindings.
 */
export function findTopLevelSideEffects(
  filePath: string,
  sourceText: string,
  packageDir: string,
): TopLevelSideEffect[] {
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
  );
  const relFile = normalizeRelPath(path.relative(packageDir, filePath));
  const findings: TopLevelSideEffect[] = [];

  for (const stmt of sourceFile.statements) {
    const finding = inspectStatement(stmt, sourceFile, relFile);
    if (finding) findings.push(finding);
  }
  return findings;
}

function resolveDeclaredSideEffects(
  packageDir: string,
  pkgLabel: string,
  entries: string[],
): { declaredFiles: Set<string>; errors: string[] } {
  const declaredFiles = new Set<string>();
  const errors: string[] = [];

  for (const rawEntry of entries) {
    const resolved = path.resolve(packageDir, rawEntry);
    const relFromPkg = path.relative(packageDir, resolved);
    if (relFromPkg.startsWith("..") || path.isAbsolute(relFromPkg)) {
      errors.push(
        `${pkgLabel}: sideEffects entry "${rawEntry}" escapes package directory`,
      );
      continue;
    }
    if (!existsSync(resolved) || !statSync(resolved).isFile()) {
      errors.push(
        `${pkgLabel}: sideEffects entry "${rawEntry}" does not exist on disk`,
      );
      continue;
    }
    declaredFiles.add(normalizeRelPath(relFromPkg));
  }

  return { declaredFiles, errors };
}

export function validatePackageSideEffects(
  packageDir: string,
  manifest: Record<string, unknown>,
): string[] {
  const pkgLabel = path.basename(packageDir);

  if (!Object.prototype.hasOwnProperty.call(manifest, "sideEffects")) {
    return [`${pkgLabel}: missing "sideEffects" field in package.json`];
  }

  const { sideEffects } = manifest;
  const isFalse = sideEffects === false;
  const isStringArray =
    Array.isArray(sideEffects) &&
    sideEffects.length > 0 &&
    sideEffects.every(
      (entry) => typeof entry === "string" && entry.trim() !== "",
    );

  if (!isFalse && !isStringArray) {
    return [
      `${pkgLabel}: "sideEffects" must be false or a non-empty array of file paths (got ${JSON.stringify(sideEffects)})`,
    ];
  }

  const { declaredFiles, errors } = isStringArray
    ? resolveDeclaredSideEffects(packageDir, pkgLabel, sideEffects)
    : { declaredFiles: new Set<string>(), errors: [] as string[] };

  for (const filePath of collectSourceFiles(path.join(packageDir, "src"))) {
    const findings = findTopLevelSideEffects(
      filePath,
      readFileSync(filePath, "utf8"),
      packageDir,
    );
    for (const finding of findings) {
      if (isFalse) {
        errors.push(
          `${pkgLabel}: declares "sideEffects": false but ${finding.file} has top-level ${finding.kind} (${finding.preview})`,
        );
      } else if (!declaredFiles.has(finding.file)) {
        errors.push(
          `${pkgLabel}: ${finding.file} has top-level ${finding.kind} (${finding.preview}) missing from "sideEffects" array`,
        );
      }
    }
  }

  return errors;
}

describe("workspace package sideEffects declarations (#6503)", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempPackage(
    files: Record<string, string>,
    manifest: Record<string, unknown>,
  ): { dir: string; manifest: Record<string, unknown> } {
    const dir = mkdtempSync(path.join(tmpdir(), "codex-side-effects-"));
    tempDirs.push(dir);
    for (const [relPath, content] of Object.entries(files)) {
      const fullPath = path.join(dir, relPath);
      mkdirSync(path.dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, content, "utf8");
    }
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify(manifest, null, 2),
      "utf8",
    );
    return { dir, manifest };
  }

  it("validates every workspace package manifest and explicit side-effect lists", () => {
    const packageNames = readdirSync(PACKAGES_DIR)
      .filter((name) =>
        existsSync(path.join(PACKAGES_DIR, name, "package.json")),
      )
      .sort();

    expect(packageNames.length).toBeGreaterThanOrEqual(41);

    const allErrors: string[] = [];
    for (const pkgName of packageNames) {
      const pkgDir = path.join(PACKAGES_DIR, pkgName);
      const manifest = JSON.parse(
        readFileSync(path.join(pkgDir, "package.json"), "utf8"),
      ) as Record<string, unknown>;

      allErrors.push(...validatePackageSideEffects(pkgDir, manifest));

      const expectedArray = EXPECTED_EXPLICIT_SIDE_EFFECTS[pkgName];
      if (expectedArray) {
        expect(manifest.sideEffects).toEqual(expectedArray);
      } else {
        expect(manifest.sideEffects).toBe(false);
      }
    }

    expect(allErrors).toEqual([]);
  });

  it("keeps apps/web/package.json without sideEffects", () => {
    const webManifest = JSON.parse(
      readFileSync(WEB_MANIFEST_PATH, "utf8"),
    ) as Record<string, unknown>;
    expect(
      Object.prototype.hasOwnProperty.call(webManifest, "sideEffects"),
    ).toBe(false);
  });

  it("rejects a manifest missing the sideEffects field", () => {
    const { dir, manifest } = makeTempPackage(
      { "src/index.ts": "export const answer = 42;\n" },
      { name: "missing-side-effects", private: true },
    );
    const errors = validatePackageSideEffects(dir, manifest);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('missing "sideEffects"');
  });

  it("rejects invalid non-boolean/non-array sideEffects values", () => {
    const { dir, manifest } = makeTempPackage(
      { "src/index.ts": "export const answer = 42;\n" },
      { name: "invalid-side-effects", sideEffects: true },
    );
    const errors = validatePackageSideEffects(dir, manifest);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("must be false or a non-empty array");
  });

  it("rejects sideEffects: false when source files have top-level side effects", () => {
    const { dir, manifest } = makeTempPackage(
      {
        "src/worker.ts": "expose(new Worker());\n",
        "src/plugin.ts": "Cytoscape.use(fcose);\n",
        "src/session.ts": "interactionSessions.registerInvalidation();\n",
        "src/manifest.ts": "RulesSourceManifestSchema.parse(MANIFEST);\n",
        "src/styles.ts": 'import "./app.css";\nexport const ok = true;\n',
      },
      { name: "unsafe-false", sideEffects: false },
    );
    const errors = validatePackageSideEffects(dir, manifest);
    expect(errors).toHaveLength(5);
    expect(errors.some((e) => e.includes("src/worker.ts"))).toBe(true);
    expect(errors.some((e) => e.includes("src/plugin.ts"))).toBe(true);
    expect(errors.some((e) => e.includes("src/session.ts"))).toBe(true);
    expect(errors.some((e) => e.includes("src/manifest.ts"))).toBe(true);
    expect(errors.some((e) => e.includes("src/styles.ts"))).toBe(true);
  });

  it("rejects non-existent or escaping paths in explicit sideEffects arrays", () => {
    const { dir, manifest } = makeTempPackage(
      { "src/index.ts": "export const ok = true;\n" },
      {
        name: "stale-array",
        sideEffects: ["./src/does-not-exist.ts", "../outside.ts"],
      },
    );
    const errors = validatePackageSideEffects(dir, manifest);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain("does not exist on disk");
    expect(errors[1]).toContain("escapes package directory");
  });

  it("rejects an explicit sideEffects array that omits a top-level side-effecting file", () => {
    const { dir, manifest } = makeTempPackage(
      {
        "src/a.ts": "registerA();\n",
        "src/b.ts": "registerB();\n",
      },
      { name: "incomplete-array", sideEffects: ["./src/a.ts"] },
    );
    const errors = validatePackageSideEffects(dir, manifest);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("src/b.ts");
    expect(errors[0]).toContain('missing from "sideEffects" array');
  });

  it("allows sideEffects: false when side-effect APIs live inside exported functions", () => {
    const { dir, manifest } = makeTempPackage(
      {
        "src/index.ts":
          "export function exposeSearchEngine(engine: unknown) { Comlink.expose(engine); }\n",
      },
      { name: "safe-lazy", sideEffects: false },
    );
    expect(validatePackageSideEffects(dir, manifest)).toEqual([]);
  });
});
