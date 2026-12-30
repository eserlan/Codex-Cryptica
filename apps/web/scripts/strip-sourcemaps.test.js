import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  findSourceMappingDirectives,
  stripSourcemaps,
} from "./strip-sourcemaps.mjs";

function withTempBuildDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), "strip-sourcemaps-test-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("findSourceMappingDirectives", () => {
  it("detects line-anchored //# sourceMappingURL= directives", () => {
    const code = [
      "export const x = 1;",
      "//# sourceMappingURL=chunk-abc.js.map",
    ].join("\n");
    expect(findSourceMappingDirectives(code)).toEqual([
      "//# sourceMappingURL=chunk-abc.js.map",
    ]);
  });

  it("ignores sourceMappingURL mentions inside strings or ordinary comments", () => {
    const code = [
      'const msg = "//# sourceMappingURL=fake.js.map";',
      "// note: sourceMappingURL=not-a-directive",
      "/* //# sourceMappingURL=commented.js.map */",
      "export { msg };",
    ].join("\n");
    expect(findSourceMappingDirectives(code)).toEqual([]);
  });
});

describe("stripSourcemaps", () => {
  it("removes nested .js.map and .css.map files while keeping JS, CSS, HTML, and JSON assets", () => {
    withTempBuildDir((buildDir) => {
      const chunksDir = join(buildDir, "_app/immutable/chunks");
      const workersDir = join(buildDir, "_app/immutable/workers/chunks");
      mkdirSync(chunksDir, { recursive: true });
      mkdirSync(workersDir, { recursive: true });

      writeFileSync(join(buildDir, "index.html"), "<html></html>");
      writeFileSync(
        join(buildDir, "_app/route-clusters.json"),
        '{"clusters":[]}',
      );
      writeFileSync(
        join(buildDir, "service-worker.js"),
        "self.addEventListener('fetch', () => {});\n",
      );
      writeFileSync(join(buildDir, "service-worker.js.map"), '{"version":3}');
      writeFileSync(join(chunksDir, "app.js"), "export const a = 1;\n");
      writeFileSync(
        join(chunksDir, "app.js.map"),
        '{"version":3,"sources":[]}',
      );
      writeFileSync(join(chunksDir, "app.css"), "body{color:red}");
      writeFileSync(join(chunksDir, "app.css.map"), '{"version":3}');
      writeFileSync(join(workersDir, "worker.mjs"), "export default 1;\n");
      writeFileSync(join(workersDir, "worker.mjs.map"), '{"version":3}');

      const result = stripSourcemaps({ buildDir });

      expect(result.removedCount).toBe(4);
      expect(result.removedBytes).toBeGreaterThan(0);
      expect(result.checkedJsCount).toBe(3);

      expect(existsSync(join(buildDir, "service-worker.js.map"))).toBe(false);
      expect(existsSync(join(chunksDir, "app.js.map"))).toBe(false);
      expect(existsSync(join(chunksDir, "app.css.map"))).toBe(false);
      expect(existsSync(join(workersDir, "worker.mjs.map"))).toBe(false);

      expect(existsSync(join(buildDir, "index.html"))).toBe(true);
      expect(existsSync(join(buildDir, "_app/route-clusters.json"))).toBe(true);
      expect(existsSync(join(buildDir, "service-worker.js"))).toBe(true);
      expect(existsSync(join(chunksDir, "app.js"))).toBe(true);
      expect(existsSync(join(chunksDir, "app.css"))).toBe(true);
      expect(existsSync(join(workersDir, "worker.mjs"))).toBe(true);
    });
  });

  it("is idempotent when run again with zero remaining .map files", () => {
    withTempBuildDir((buildDir) => {
      writeFileSync(join(buildDir, "app.js"), "export const ok = true;\n");
      writeFileSync(join(buildDir, "app.js.map"), '{"version":3}');

      const first = stripSourcemaps({ buildDir });
      expect(first.removedCount).toBe(1);

      const second = stripSourcemaps({ buildDir });
      expect(second.removedCount).toBe(0);
      expect(second.removedBytes).toBe(0);
      expect(second.checkedJsCount).toBe(1);
    });
  });

  it("fails loudly when buildDir does not exist", () => {
    expect(() =>
      stripSourcemaps({ buildDir: "/nonexistent/build-dir-6508" }),
    ).toThrow(/Build directory not found/);
  });

  it("fails loudly when unlinking a .map file fails", () => {
    withTempBuildDir((buildDir) => {
      writeFileSync(join(buildDir, "app.js"), "export {};\n");
      writeFileSync(join(buildDir, "app.js.map"), '{"version":3}');

      expect(() =>
        stripSourcemaps({
          buildDir,
          unlink: () => {
            throw new Error("EACCES: permission denied");
          },
        }),
      ).toThrow(/EACCES/);
    });
  });

  it("fails loudly if any .map file remains after the delete pass", () => {
    withTempBuildDir((buildDir) => {
      writeFileSync(join(buildDir, "app.js"), "export {};\n");
      writeFileSync(join(buildDir, "app.js.map"), '{"version":3}');

      expect(() =>
        stripSourcemaps({
          buildDir,
          unlink: () => {
            // Simulate a silent no-op unlink leaving the .map file behind.
          },
        }),
      ).toThrow(/Sourcemap file\(s\) still present.*app\.js\.map/);
    });
  });

  it("fails loudly when a .js or .mjs file still contains a //# sourceMappingURL= directive", () => {
    withTempBuildDir((buildDir) => {
      writeFileSync(
        join(buildDir, "service-worker.js"),
        "self.skipWaiting();\n//# sourceMappingURL=service-worker.js.map\n",
      );

      expect(() => stripSourcemaps({ buildDir })).toThrow(
        /Residual sourceMappingURL directive.*service-worker\.js/,
      );
    });
  });
});
