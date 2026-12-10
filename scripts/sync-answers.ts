import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AnswerConfig,
  AnswerConfigInput,
} from "../apps/web/src/lib/content/answers/schema";
import { writeAnswerMetadata } from "./answer-metadata";
import { writeWorkerMetadataIndex } from "./answer-worker-metadata";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_PAGES_DIR = path.resolve(
  __dirname,
  "../apps/web/src/lib/content/answers/pages",
);
export const DEFAULT_INDEX_PATH = path.join(DEFAULT_PAGES_DIR, "index.ts");
export const DEFAULT_METADATA_PATH = path.join(
  DEFAULT_PAGES_DIR,
  "metadata.ts",
);

const EXCLUDED_PAGE_FILES = new Set(["index.ts", "metadata.ts", "related.ts"]);

export interface AnswerExportInfo {
  fileName: string;
  exportName: string;
  slug: string;
}

/**
 * Parses an answer file to extract its export name and slug.
 */
export function parseAnswerExport(
  fileName: string,
  content: string,
): AnswerExportInfo | null {
  const exportMatch = content.match(
    /export\s+const\s+(\w+)\s*(?::\s*AnswerConfigInput)?\s*=/,
  );
  if (!exportMatch) return null;
  const exportName = exportMatch[1];

  const slugMatch = content.match(/slug:\s*["']([^"']+)["']/);
  if (!slugMatch) return null;
  const slug = slugMatch[1];

  return {
    fileName,
    exportName,
    slug,
  };
}

/**
 * Scans the answer pages directory for all answer files.
 */
export function findAnswerFiles(pagesDir: string): string[] {
  if (!fs.existsSync(pagesDir)) return [];
  return fs
    .readdirSync(pagesDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith(".ts") &&
        !EXCLUDED_PAGE_FILES.has(entry.name) &&
        !entry.name.endsWith(".test.ts") &&
        !entry.name.endsWith(".spec.ts"),
    )
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Validates the documented invariants across all parsed answer entries:
 * the file name must match `<slug>.ts`, and slugs/export names must be
 * unique. Throws with a descriptive message on the first violation found.
 */
export function validateAnswerEntries(entries: AnswerExportInfo[]): void {
  const seenSlugs = new Map<string, string>();
  const seenExportNames = new Map<string, string>();

  for (const entry of entries) {
    const slugOwner = seenSlugs.get(entry.slug);
    if (slugOwner) {
      throw new Error(
        `[sync-answers] Duplicate slug "${entry.slug}" found in ${slugOwner} and ${entry.fileName}.`,
      );
    }
    seenSlugs.set(entry.slug, entry.fileName);

    const exportOwner = seenExportNames.get(entry.exportName);
    if (exportOwner) {
      throw new Error(
        `[sync-answers] Duplicate export name "${entry.exportName}" found in ${exportOwner} and ${entry.fileName}.`,
      );
    }
    seenExportNames.set(entry.exportName, entry.fileName);

    const expectedFileName = `${entry.slug}.ts`;
    if (entry.fileName !== expectedFileName) {
      throw new Error(
        `[sync-answers] ${entry.fileName} declares slug "${entry.slug}" but the file name must be "${expectedFileName}".`,
      );
    }
  }
}

/**
 * Validates answer page files without rewriting `pages/index.ts`
 * (pages are auto-discovered at build/runtime via `#answers-pages`).
 */
export function syncAnswers(
  pagesDir = DEFAULT_PAGES_DIR,
  _indexPath = DEFAULT_INDEX_PATH,
): { changed: boolean; count: number } {
  const files = findAnswerFiles(pagesDir);
  const entries: AnswerExportInfo[] = [];

  for (const file of files) {
    const fullPath = path.join(pagesDir, file);
    const content = fs.readFileSync(fullPath, "utf-8");
    const parsed = parseAnswerExport(file, content);
    if (parsed) {
      entries.push(parsed);
    } else {
      throw new Error(
        `[sync-answers] Could not parse answer export from ${file}.`,
      );
    }
  }

  validateAnswerEntries(entries);

  return { changed: false, count: entries.length };
}

/**
 * Syncs per-slug shared answer metadata modules (`pages/metadata/<slug>.ts`).
 */
export async function syncAnswerMetadata(
  indexPath = DEFAULT_INDEX_PATH,
  metadataPath = DEFAULT_METADATA_PATH,
): Promise<{ changed: boolean; count: number }> {
  const { answers } = (await import(indexPath)) as {
    answers: Record<string, AnswerConfig>;
  };
  const pagesDir = path.dirname(indexPath);
  const inputs = await readAnswerInputs(pagesDir, Object.keys(answers));
  return writeAnswerMetadata(answers, metadataPath, inputs);
}

/** Reads the authoring values before schema defaults and symmetry are applied by the index. */
async function readAnswerInputs(
  pagesDir: string,
  slugs: string[],
): Promise<Record<string, AnswerConfigInput>> {
  const files = slugs
    .map((slug) => `${slug}.ts`)
    .filter((fileName) => fs.existsSync(path.join(pagesDir, fileName)));
  const entries = await Promise.all(
    files.map(async (fileName) => {
      const filePath = path.join(pagesDir, fileName);
      const info = parseAnswerExport(
        fileName,
        fs.readFileSync(filePath, "utf8"),
      );
      if (!info) {
        throw new Error(
          `[sync-answers] Could not parse answer export from ${fileName}.`,
        );
      }
      const module = await import(filePath);
      return [info.slug, module[info.exportName] as AnswerConfigInput] as const;
    }),
  );
  return Object.fromEntries(entries);
}

// CLI entry point
if (
  process.argv[1] &&
  (process.argv[1] === fileURLToPath(import.meta.url) ||
    process.argv[1].endsWith("sync-answers.ts"))
) {
  const result = syncAnswers();
  console.log(`✓ Validated ${result.count} answer page(s)`);

  const metaResult = await syncAnswerMetadata();
  if (metaResult.changed) {
    console.log(
      `✓ Synced ${metaResult.count} answer metadata entries under ${path.relative(process.cwd(), path.join(DEFAULT_PAGES_DIR, "metadata"))}`,
    );
  } else {
    console.log(
      `✓ Answer metadata entries up to date (${metaResult.count} answers)`,
    );
  }

  const workerResult = writeWorkerMetadataIndex();
  console.log(
    workerResult.changed
      ? `✓ Regenerated the Pages Function answer index (${workerResult.count} answers)`
      : `✓ Pages Function answer index up to date (${workerResult.count} answers)`,
  );
}
