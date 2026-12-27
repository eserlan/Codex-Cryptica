/**
 * Post-check build script: remove all emitted `*.map` files from `apps/web/build/`
 * and verify that zero `*.map` files and zero `//# sourceMappingURL=` directives
 * remain in the deployable output.
 *
 * Pure helpers are exported for unit testing (`strip-sourcemaps.test.js`);
 * everything below the direct-run guard is a thin CLI wrapper.
 */

import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
} from "fs";
import { dirname, join, relative, resolve } from "path";
import { fileURLToPath } from "url";

const SOURCE_MAP_DIRECTIVE_RE = /^\/\/# sourceMappingURL=[^\r\n]*/gm;

/** Returns any line-anchored `//# sourceMappingURL=` directives in `code`. */
export function findSourceMappingDirectives(code) {
  return code.match(SOURCE_MAP_DIRECTIVE_RE) ?? [];
}

function collectFiles(rootDir, { readdir, stat }) {
  const mapFiles = [];
  const jsFiles = [];
  const stack = [rootDir];

  while (stack.length > 0) {
    const dir = stack.pop();
    const entries = [...readdir(dir)].sort();
    for (const entry of entries) {
      const fullPath = join(dir, entry);
      const info = stat(fullPath);
      if (info.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.endsWith(".map")) {
        mapFiles.push({ path: fullPath, size: info.size });
      } else if (entry.endsWith(".js") || entry.endsWith(".mjs")) {
        jsFiles.push(fullPath);
      }
    }
  }

  return { mapFiles, jsFiles };
}

/**
 * Deletes all `*.map` files under `buildDir`, verifies none remain, and verifies
 * no `.js`/`.mjs` file still contains a `//# sourceMappingURL=` directive.
 */
export function stripSourcemaps({
  buildDir,
  exists = existsSync,
  readdir = readdirSync,
  stat = statSync,
  read = (path) => readFileSync(path, "utf8"),
  unlink = unlinkSync,
}) {
  if (!buildDir || !exists(buildDir) || !stat(buildDir).isDirectory()) {
    throw new Error(`Build directory not found: ${buildDir}`);
  }

  const { mapFiles } = collectFiles(buildDir, { readdir, stat });
  let removedBytes = 0;
  for (const { path, size } of mapFiles) {
    unlink(path);
    removedBytes += size;
  }

  const { mapFiles: remainingMaps, jsFiles } = collectFiles(buildDir, {
    readdir,
    stat,
  });
  if (remainingMaps.length > 0) {
    const sample = remainingMaps
      .slice(0, 5)
      .map((entry) => relative(buildDir, entry.path))
      .join(", ");
    throw new Error(
      `Sourcemap file(s) still present after strip (${remainingMaps.length}): ${sample}`,
    );
  }

  const offenders = [];
  for (const file of jsFiles) {
    const directives = findSourceMappingDirectives(read(file));
    if (directives.length > 0) {
      offenders.push(relative(buildDir, file));
    }
  }
  if (offenders.length > 0) {
    throw new Error(
      `Residual sourceMappingURL directive(s) found in ${offenders.length} file(s): ${offenders.slice(0, 5).join(", ")}`,
    );
  }

  return {
    removedCount: mapFiles.length,
    removedBytes,
    checkedJsCount: jsFiles.length,
  };
}

const __filename = fileURLToPath(import.meta.url);

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  const buildDir = resolve(dirname(__filename), "..", "build");
  try {
    const { removedCount, removedBytes } = stripSourcemaps({ buildDir });
    const mb = (removedBytes / (1024 * 1024)).toFixed(2);
    console.log(
      `strip-sourcemaps: Removed ${removedCount} sourcemap file(s) (${mb} MB) from build/`,
    );
  } catch (err) {
    console.error(
      `strip-sourcemaps: ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exit(1);
  }
}
