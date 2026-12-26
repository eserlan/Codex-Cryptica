import type { AnswerConfig, AnswerSummary } from "./schema";
import { answerSummaries } from "./pages/metadata";
import { answerRelatedSlugs } from "./pages/related";

/**
 * Returns lightweight metadata for a single answer matching the slug, or
 * undefined when no answer owns it.
 */
export function getAnswerSummary(
  slug: string,
  registry: Record<string, AnswerSummary> = answerSummaries,
): AnswerSummary | undefined {
  return registry[slug];
}

/**
 * Every answer's lightweight metadata, in deterministic slug order.
 */
export function getAllAnswerSummaries(
  registry: Record<string, AnswerSummary> = answerSummaries,
): AnswerSummary[] {
  return Object.values(registry);
}

/**
 * Answer summaries eligible for search indexation and sitemaps (excludes `noindex: true`).
 */
export function getIndexableAnswerSummaries(
  registry: Record<string, AnswerSummary> = answerSummaries,
): AnswerSummary[] {
  return getAllAnswerSummaries(registry).filter((answer) => !answer.noindex);
}

/** All answer slugs, for `entries()` prerendering and the sitemap. */
export function getAllAnswerSlugs(
  registry: Record<string, AnswerSummary> = answerSummaries,
): string[] {
  return Object.keys(registry);
}

/**
 * Resolves `relatedAnswers` slugs to their lightweight summaries, applying
 * registry-level symmetry when a slug is present and silently dropping any
 * targets that no longer exist.
 */
export function getRelatedAnswerSummaries(
  answer: Pick<AnswerConfig, "relatedAnswers"> &
    Partial<Pick<AnswerConfig, "slug">>,
  registry: Record<string, AnswerSummary> = answerSummaries,
  relatedSlugsByAnswer: Record<string, string[]> = answerRelatedSlugs,
): AnswerSummary[] {
  const authoredOrPassed = answer.relatedAnswers;
  const symmetric = answer.slug ? relatedSlugsByAnswer[answer.slug] : undefined;
  const slugs = symmetric
    ? [
        ...authoredOrPassed,
        ...symmetric.filter((slug) => !authoredOrPassed.includes(slug)),
      ]
    : authoredOrPassed;

  return slugs
    .map((slug) => registry[slug])
    .filter((related): related is AnswerSummary => Boolean(related));
}

/** The canonical URL path for an answer or answer summary. */
export function answerPath(
  answer: Pick<AnswerSummary, "slug" | "seo">,
): string {
  return answer.seo.canonical ?? `/answers/${answer.slug}`;
}
