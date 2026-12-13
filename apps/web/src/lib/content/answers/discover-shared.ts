import type { AnswerConfigInput, AnswerSummary } from "./schema";

export interface AnswerMetadataModule {
  default?: {
    summary?: AnswerSummary;
    discovery?: AnswerConfigInput["discovery"];
    relatedAnswers?: string[];
  };
}

export interface AnswerMetadataDiscoveryResult {
  summaries: AnswerSummary[];
  authoredRelated: Record<string, string[]>;
}

const EXCLUDED_PAGE_FILES = new Set(["index.ts", "metadata.ts", "related.ts"]);

/** Deterministic ASCII comparator independent of runtime locale. */
export function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** True for answer page files directly under `pages/`. */
export function isDiscoverableAnswerFile(fileName: string): boolean {
  return (
    fileName.endsWith(".ts") &&
    !EXCLUDED_PAGE_FILES.has(fileName) &&
    !fileName.endsWith(".test.ts") &&
    !fileName.endsWith(".spec.ts")
  );
}

/** True for per-slug metadata files directly under `pages/metadata/`. */
export function isDiscoverableMetadataFile(fileName: string): boolean {
  return (
    fileName.endsWith(".ts") &&
    !fileName.endsWith(".test.ts") &&
    !fileName.endsWith(".spec.ts")
  );
}

function isAnswerInputCandidate(value: unknown): value is AnswerConfigInput {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    "slug" in value &&
    typeof (value as { slug?: unknown }).slug === "string",
  );
}

/**
 * Extracts and validates each file's single exported `AnswerConfigInput`,
 * asserting `slug === fileBaseName` and no duplicate slugs, sorted ASCII by slug.
 */
export function extractValidatedAnswerPages(
  entries: Array<{
    fileName: string;
    module: Record<string, AnswerConfigInput | undefined>;
  }>,
): AnswerConfigInput[] {
  const seenSlugs = new Map<string, string>();
  const pages: AnswerConfigInput[] = [];

  for (const { fileName, module } of entries) {
    const fileBaseName = fileName.replace(/\.ts$/, "");
    const candidates = Object.values(module).filter(isAnswerInputCandidate);

    if (candidates.length !== 1) {
      throw new Error(
        `[answers] Expected exactly 1 exported AnswerConfigInput in "${fileName}", found ${candidates.length}.`,
      );
    }

    const page = candidates[0];
    if (page.slug !== fileBaseName) {
      throw new Error(
        `[answers] "${fileName}" declares slug "${page.slug}" but must match file name "${fileBaseName}.ts".`,
      );
    }

    const existingOwner = seenSlugs.get(page.slug);
    if (existingOwner) {
      throw new Error(
        `[answers] Duplicate slug "${page.slug}" found in "${existingOwner}" and "${fileName}".`,
      );
    }

    seenSlugs.set(page.slug, fileName);
    pages.push(page);
  }

  return pages.sort((a, b) => compareAscii(a.slug, b.slug));
}

/**
 * Extracts and validates per-slug answer metadata modules, asserting
 * `summary.slug === fileBaseName` and no duplicate slugs, sorted ASCII by slug.
 */
export function extractValidatedAnswerMetadata(
  entries: Array<{ fileName: string; module: AnswerMetadataModule }>,
): AnswerMetadataDiscoveryResult {
  const seenSlugs = new Map<string, string>();
  const validated: Array<{ summary: AnswerSummary; relatedAnswers: string[] }> =
    [];

  for (const { fileName, module } of entries) {
    const fileBaseName = fileName.replace(/\.ts$/, "");
    const exported = module.default;
    if (
      !exported ||
      typeof exported !== "object" ||
      !exported.summary ||
      typeof exported.summary !== "object" ||
      typeof exported.summary.slug !== "string"
    ) {
      throw new Error(
        `[answers] Expected default export with summary.slug in metadata module "${fileName}".`,
      );
    }

    const { summary } = exported;
    if (summary.slug !== fileBaseName) {
      throw new Error(
        `[answers] Metadata "${fileName}" declares slug "${summary.slug}" but must match file name "${fileBaseName}.ts".`,
      );
    }

    const existingOwner = seenSlugs.get(summary.slug);
    if (existingOwner) {
      throw new Error(
        `[answers] Duplicate metadata slug "${summary.slug}" found in "${existingOwner}" and "${fileName}".`,
      );
    }

    const relatedAnswers = exported.relatedAnswers ?? [];
    if (
      !Array.isArray(relatedAnswers) ||
      !relatedAnswers.every((slug) => typeof slug === "string")
    ) {
      throw new Error(
        `[answers] Metadata "${fileName}" has invalid relatedAnswers array.`,
      );
    }

    seenSlugs.set(summary.slug, fileName);
    validated.push({ summary, relatedAnswers: [...relatedAnswers] });
  }

  validated.sort((a, b) => compareAscii(a.summary.slug, b.summary.slug));

  return {
    summaries: validated.map((entry) => entry.summary),
    authoredRelated: Object.fromEntries(
      validated.map((entry) => [entry.summary.slug, entry.relatedAnswers]),
    ),
  };
}
