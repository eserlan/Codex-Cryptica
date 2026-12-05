import type { AnswerConfig, AnswerSummary } from "./schema";
import { answerSummaries } from "./pages/metadata";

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

/** All answer slugs, for `entries()` prerendering and the sitemap. */
export function getAllAnswerSlugs(
  registry: Record<string, AnswerSummary> = answerSummaries,
): string[] {
  return Object.keys(registry);
}

/**
 * Resolves `relatedAnswers` slugs to their lightweight summaries, silently
 * dropping any that no longer exist.
 */
export function getRelatedAnswerSummaries(
  answer: Pick<AnswerConfig, "relatedAnswers">,
  registry: Record<string, AnswerSummary> = answerSummaries,
): AnswerSummary[] {
  return answer.relatedAnswers
    .map((slug) => registry[slug])
    .filter((related): related is AnswerSummary => Boolean(related));
}

/** The canonical URL path for an answer or answer summary. */
export function answerPath(
  answer: Pick<AnswerSummary, "slug" | "seo">,
): string {
  return answer.seo.canonical ?? `/answers/${answer.slug}`;
}
