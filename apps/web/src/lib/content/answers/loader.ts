import {
  AnswerConfigSchema,
  type AnswerConfig,
  type AnswerConfigInput,
} from "./schema";
import { answerRelatedSlugs } from "./pages/related";

type AnswerModule = Record<string, AnswerConfigInput | undefined>;

/**
 * Lazy per-slug loaders for full answer bodies.
 * Vite emits one small chunk per answer file so `/answers/[slug]` only
 * downloads the requested article instead of all answer bodies up front.
 */
const answerPageLoaders = import.meta.glob<AnswerModule>([
  "./pages/*.ts",
  "!./pages/index.ts",
  "!./pages/metadata.ts",
  "!./pages/related.ts",
  "!./pages/*.test.ts",
  "!./pages/*.spec.ts",
]);

/**
 * Lazily loads and validates the full `AnswerConfig` (including body sections)
 * for a single answer slug, or returns `undefined` if no answer owns the slug.
 */
export async function loadAnswer(
  slug: string,
  loaders: Record<string, () => Promise<AnswerModule>> = answerPageLoaders,
  relatedSlugsByAnswer: Record<string, string[]> = answerRelatedSlugs,
): Promise<AnswerConfig | undefined> {
  const loader = loaders[`./pages/${slug}.ts`];
  if (!loader) {
    return undefined;
  }

  const mod = await loader();
  const candidate = Object.values(mod).find(
    (value): value is AnswerConfigInput =>
      Boolean(
        value &&
        typeof value === "object" &&
        "slug" in value &&
        value.slug === slug,
      ),
  );

  if (!candidate) {
    return undefined;
  }

  const parsed = AnswerConfigSchema.parse(candidate);
  const symmetricRelated = relatedSlugsByAnswer[slug];
  if (!symmetricRelated) {
    return parsed;
  }

  return {
    ...parsed,
    relatedAnswers: symmetricRelated,
  };
}
